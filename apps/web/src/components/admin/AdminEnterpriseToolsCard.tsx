'use client';

import { useState } from 'react';
import posthog from 'posthog-js';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/ssr/DownloadSimple';
import { EyeIcon } from '@phosphor-icons/react/dist/ssr/Eye';
import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { PaperPlaneTiltIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneTilt';
import { setAuditedViewAsAction } from '@/app/w/[slug]/admin/actions';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

const VIEW_AS_ROLES = ['member', 'instructor', 'hr_interviewer', 'proctor', 'partner_admin'] as const;

export function AdminEnterpriseToolsCard({
  organizationId,
  workspaceSlug,
}: {
  organizationId?: string;
  workspaceSlug: string;
}) {
  const effectiveOrgId = organizationId ?? '10000000-0000-4000-8000-000000000001';
  const [selectedRole, setSelectedRole] = useState<string>('member');
  const [activeViewAs, setActiveViewAs] = useState<string | null>(null);
  const [togglingViewAs, setTogglingViewAs] = useState(false);

  const [emittingXapi, setEmittingXapi] = useState(false);
  const [xapiResult, setXapiResult] = useState<string | null>(null);

  const [exportingBi, setExportingBi] = useState(false);
  const [biPreview, setBiPreview] = useState<Record<string, unknown> | null>(null);

  const [notionTitle, setNotionTitle] = useState('Distributed Systems Handbook');
  const [notionPageId, setNotionPageId] = useState('');
  const [importingNotion, setImportingNotion] = useState(false);
  const [notionBlocksSummary, setNotionBlocksSummary] = useState<string | null>(null);
  const [notionBlocksPreview, setNotionBlocksPreview] = useState<Array<{ id: string; type: string }>>([]);

  const handleViewAsToggle = async (nextRole: string | null) => {
    setTogglingViewAs(true);
    try {
      const res = await setAuditedViewAsAction({
        organizationId: effectiveOrgId,
        workspaceSlug,
        viewAsRole: nextRole,
      });
      setActiveViewAs(res.viewAsRole);
      window.dispatchEvent(new CustomEvent('mentrily:view-as-changed', { detail: res.viewAsRole }));
      if (res.viewAsRole) {
        posthog.opt_out_capturing();
      } else {
        posthog.opt_in_capturing();
      }
      toast.success(res.message);
    } finally {
      setTogglingViewAs(false);
    }
  };

  const handleEmitXapi = async () => {
    setEmittingXapi(true);
    setXapiResult(null);
    try {
      const res = await authorizedApiFetch('/v1/integrations/xapi/statement', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: effectiveOrgId,
          actorEmail: 'learner@mentrily.dev',
          actorName: 'Workspace Learner',
          objectId: `https://mentrily.com/w/${workspaceSlug}/courses/sample-unit`,
          objectName: 'Workspace Assessment Unit',
          scoreScaled: 0.92,
          completion: true,
          success: true,
        }),
      });
      const json = (await res.json()) as { mode?: string; statement?: { id?: string } };
      if (!res.ok) throw new Error('xAPI emission failed');
      setXapiResult(`Emitted (${json.mode ?? 'ok'}) · ID ${json.statement?.id?.slice(0, 8) ?? 'ok'}`);
      toast.success('xAPI 1.0.3 statement emitted.');
    } catch {
      toast.info('Start apps/api on :4000 to emit live xAPI statements.');
    } finally {
      setEmittingXapi(false);
    }
  };

  const handleBiExport = async (format: 'json' | 'csv') => {
    setExportingBi(true);
    try {
      const res = await authorizedApiFetch(
        `/v1/integrations/bi/export?organizationId=${encodeURIComponent(effectiveOrgId)}&format=${format}`,
      );
      const json = (await res.json()) as {
        metrics?: Record<string, unknown>;
        csv?: string;
        filename?: string;
      };
      if (!res.ok) throw new Error('BI export failed');
      if (json.metrics) setBiPreview(json.metrics);
      if (format === 'csv' && json.csv) {
        const blob = new Blob([json.csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = json.filename ?? `mentrily-bi-${workspaceSlug}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success('Downloaded multi-tenant BI CSV export.');
      } else {
        toast.success('Loaded BI telemetry snapshot.');
      }
    } catch {
      toast.info('Start apps/api on :4000 to export multi-tenant BI metrics.');
    } finally {
      setExportingBi(false);
    }
  };

  const handleNotionImport = async () => {
    if (!notionTitle.trim()) return;
    setImportingNotion(true);
    setNotionBlocksSummary(null);
    try {
      const res = await authorizedApiFetch('/v1/integrations/notion/import-course', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: effectiveOrgId,
          title: notionTitle.trim(),
          ...(notionPageId.trim() ? { pageId: notionPageId.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        mode?: string;
        blockCount?: number;
        blocks?: Array<{ id: string; type: string }>;
      };
      if (!res.ok) throw new Error('Notion import failed');
      setNotionBlocksSummary(`Imported ${json.blockCount ?? 0} LessonBlocks (${json.mode ?? 'preview'})`);
      setNotionBlocksPreview(Array.isArray(json.blocks) ? json.blocks : []);
      toast.success('Converted Notion page into modular LessonBlocks.');
    } catch {
      toast.info('Start apps/api on :4000 to import Notion pages.');
    } finally {
      setImportingNotion(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {/* Audited View-As / Impersonation + xAPI / BI Export */}
      <section className="glass-card space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Audited View-As &amp; BI / xAPI Export</h2>
            <p className="text-xs text-muted-ink">
              Safely preview role views (logged to audit_records with PostHog opt-out) or export tenant BI/xAPI telemetry.
            </p>
          </div>
          <EyeIcon weight="duotone" className="size-5 shrink-0 text-primary" />
        </div>

        <div className="rounded-xl border border-border bg-surface-muted/60 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="View workspace as role"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold"
            >
              {VIEW_AS_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={togglingViewAs}
              onClick={() => void handleViewAsToggle(selectedRole)}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
            >
              Enter View-As
            </button>
            {activeViewAs && (
              <button
                type="button"
                disabled={togglingViewAs}
                onClick={() => void handleViewAsToggle(null)}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900"
              >
                Exit ({activeViewAs})
              </button>
            )}
          </div>
          {activeViewAs && (
            <p className="text-[11px] font-semibold text-amber-800">
              Active View-As: {activeViewAs} · PostHog analytics capture paused.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={emittingXapi}
            onClick={() => void handleEmitXapi()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted disabled:opacity-50"
          >
            <PaperPlaneTiltIcon weight="duotone" className="size-3.5 text-primary" />
            {emittingXapi ? 'Emitting…' : 'Emit xAPI 1.0.3 Statement'}
          </button>
          <button
            type="button"
            disabled={exportingBi}
            onClick={() => void handleBiExport('csv')}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted disabled:opacity-50"
          >
            <DownloadSimpleIcon weight="bold" className="size-3.5 text-primary" />
            Download BI CSV
          </button>
          <button
            type="button"
            disabled={exportingBi}
            onClick={() => void handleBiExport('json')}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted disabled:opacity-50"
          >
            Preview BI JSON
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await authorizedApiFetch(
                  `/v1/integrations/scorm/manifest?organizationId=${encodeURIComponent(effectiveOrgId)}&workspaceSlug=${encodeURIComponent(workspaceSlug)}`,
                );
                const json = (await res.json()) as { filename?: string; xml?: string };
                if (!res.ok || !json.xml) throw new Error('SCORM manifest failed');
                const blob = new Blob([json.xml], { type: 'application/xml;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = json.filename ?? `imsmanifest-${workspaceSlug}.xml`;
                a.click();
                URL.revokeObjectURL(url);
                toast.success('Downloaded SCORM 1.2 imsmanifest.xml.');
              } catch {
                toast.info('Start apps/api on :4000 to download SCORM 1.2 manifest.');
              }
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
          >
            <DownloadSimpleIcon weight="bold" className="size-3.5 text-primary" />
            SCORM 1.2 XML
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await authorizedApiFetch(
                  `/v1/integrations/oneroster/roster?organizationId=${encodeURIComponent(effectiveOrgId)}`,
                );
                const json = (await res.json()) as Record<string, unknown>;
                if (!res.ok) throw new Error('OneRoster export failed');
                setBiPreview(json);
                toast.success('Loaded OneRoster 1.1 roster.');
              } catch {
                toast.info('Start apps/api on :4000 to export OneRoster 1.1 roster.');
              }
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
          >
            OneRoster 1.1 JSON
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await authorizedApiFetch('/v1/integrations/discord/linked-roles', {
                  method: 'POST',
                  body: JSON.stringify({
                    organizationId: effectiveOrgId,
                    discordUserId: 'demo_member_01',
                    metadata: {
                      courses_completed: 3,
                      exam_passed: 1,
                      proctor_verified: 1,
                      cohort_streak: 7,
                      mentor_badge: 0,
                    },
                  }),
                });
                if (!res.ok) throw new Error('Linked roles failed');
                setXapiResult('Synced 5 Discord Linked Roles metadata keys to outbox');
                toast.success('Discord Linked Roles metadata synced.');
              } catch {
                toast.info('Start apps/api on :4000 to sync Discord Linked Roles.');
              }
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
          >
            Sync Discord Roles
          </button>
        </div>

        {xapiResult && <p className="text-[11px] font-semibold text-emerald-700">{xapiResult}</p>}
        {biPreview && (
          <pre className="max-h-28 overflow-auto rounded-xl bg-surface-muted p-2.5 font-mono text-[11px] text-foreground">
            {JSON.stringify(biPreview, null, 2)}
          </pre>
        )}
      </section>

      {/* Notion -> Course Unit Import */}
      <section className="glass-card space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Notion → Course Unit Import</h2>
            <p className="text-xs text-muted-ink">
              Convert a Notion page into modular text and code LessonBlocks ready for Course Studio.
            </p>
          </div>
          <FileCodeIcon weight="duotone" className="size-5 shrink-0 text-primary" />
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <input
            aria-label="Course unit title"
            value={notionTitle}
            onChange={(e) => setNotionTitle(e.target.value)}
            placeholder="Course unit title"
            className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
          />
          <input
            aria-label="Notion Page ID (optional)"
            value={notionPageId}
            onChange={(e) => setNotionPageId(e.target.value)}
            placeholder="Notion Page ID (optional)"
            className="rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={importingNotion || !notionTitle.trim()}
            onClick={() => void handleNotionImport()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50"
          >
            {importingNotion ? 'Importing…' : 'Import Notion Units'}
          </button>
          {notionBlocksSummary && (
            <span className="text-xs font-semibold text-emerald-700">{notionBlocksSummary}</span>
          )}
        </div>

        {notionBlocksPreview.length > 0 && (
          <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-surface-muted/50 p-3">
            {notionBlocksPreview.map((blk, idx) => (
              <span
                key={blk.id}
                className="rounded-lg border border-border bg-surface px-2.5 py-1 font-mono text-[11px] font-bold text-foreground"
              >
                #{idx + 1} · {blk.type}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
