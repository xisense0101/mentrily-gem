'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import posthog from 'posthog-js';
import { Command } from 'cmdk';
import { BookOpenTextIcon } from '@phosphor-icons/react/dist/ssr/BookOpenText';
import { CaretUpDownIcon } from '@phosphor-icons/react/dist/ssr/CaretUpDown';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CompassIcon } from '@phosphor-icons/react/dist/ssr/Compass';
import { CpuIcon } from '@phosphor-icons/react/dist/ssr/Cpu';
import { GraduationCapIcon } from '@phosphor-icons/react/dist/ssr/GraduationCap';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { MicrophoneIcon } from '@phosphor-icons/react/dist/ssr/Microphone';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/ssr/SidebarSimple';
import { SignOutIcon } from '@phosphor-icons/react/dist/ssr/SignOut';
import { UserPlusIcon } from '@phosphor-icons/react/dist/ssr/UserPlus';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { SquaresFourIcon } from '@phosphor-icons/react/dist/ssr/SquaresFour';
import { StorefrontIcon } from '@phosphor-icons/react/dist/ssr/Storefront';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { signOutAction } from '@/app/sign-in/actions';
import { type WorkspaceNavContext } from '@/lib/workspace-context';
import { canAccessWorkspaceArea } from '@/lib/workspace-directory';
import { useInitialSidebarCollapsed } from '@/components/providers';

interface AppShellProps {
  workspace: WorkspaceNavContext;
  workspaces?: WorkspaceNavContext[];
  children: ReactNode;
}

export function AppShell({ workspace, workspaces, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const initialCollapsed = useInitialSidebarCollapsed();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [commandOpen, setCommandOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [viewAsRole, setViewAsRole] = useState<string | null>(null);
  const [workspaceQuery, setWorkspaceQuery] = useState('');
  const switcherRef = useRef<HTMLDivElement>(null);
  const availableWorkspaces = workspaces ?? [workspace];
  const filteredWorkspaces = availableWorkspaces.filter((ws) => {
    const query = workspaceQuery.trim().toLowerCase();
    return !query || `${ws.name} ${ws.slug} ${ws.workspaceType} ${ws.role}`.toLowerCase().includes(query);
  });
  const workspaceInitials = workspace.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'M';

  useEffect(() => {
    setHydrated(true);
    const readCookie = () => {
      const match = document.cookie.match(/(?:^|;\s*)mentrily_view_as=([^;]+)/);
      setViewAsRole(match ? decodeURIComponent(match[1]) : null);
    };
    readCookie();
    const onViewAsChanged = (e: Event) => {
      const detail = (e as CustomEvent<string | null>).detail;
      setViewAsRole(detail ?? null);
    };
    window.addEventListener('mentrily:view-as-changed', onViewAsChanged);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setSwitcherOpen(false);
        setMobileOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('mentrily:view-as-changed', onViewAsChanged);
    };
  }, []);

  useEffect(() => {
    if (!workspace.organizationId) return;
    posthog.group('organization', workspace.organizationId, {
      name: workspace.name,
      slug: workspace.slug,
      workspace_type: workspace.workspaceType,
      role: workspace.role,
    });
  }, [workspace.organizationId, workspace.name, workspace.role, workspace.slug, workspace.workspaceType]);

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.body.setAttribute('data-sidebar-collapsed', next ? 'true' : 'false');
    document.cookie = `mentrily_sidebar=${next ? 'collapsed' : 'expanded'}; path=/; max-age=31536000; SameSite=Lax`;
  };

  const navGroups: Array<{
    title: string;
    items: Array<{ href: string; label: string; icon: typeof SquaresFourIcon }>;
  }> = [
    {
      title: 'Workspace',
      items: [
        { href: '/', label: 'Home & Whiteboard', icon: SquaresFourIcon },
        { href: `/w/${workspace.slug}`, label: 'Workspace Hub', icon: BookOpenTextIcon },
      ],
    },
    {
      title: 'Studio & Exams',
      items: [
        ...(canAccessWorkspaceArea(workspace, 'builder')
          ? [{ href: `/w/${workspace.slug}/builder`, label: 'AI Course Builder', icon: SparkleIcon }]
          : []),
        { href: `/w/${workspace.slug}/exam`, label: 'Proctoring & Code', icon: ShieldCheckIcon },
        { href: `/w/${workspace.slug}/live`, label: 'Video & Webinars', icon: VideoCameraIcon },
        { href: `/w/${workspace.slug}/hiring`, label: 'Hiring & Voice', icon: MicrophoneIcon },
        { href: `/w/${workspace.slug}/labs`, label: 'Cyber & AI Labs', icon: TerminalWindowIcon },
        { href: '/marketplace', label: 'Course Marketplace', icon: StorefrontIcon },
      ],
    },
    ...(canAccessWorkspaceArea(workspace, 'admin')
      ? [
          {
            title: 'Operations',
            items: [
              { href: `/w/${workspace.slug}/admin`, label: 'Admin & Connectors', icon: SlidersHorizontalIcon },
            ],
          },
        ]
      : []),
  ];

  const navItems = navGroups.flatMap((g) => g.items);

  return (
    <div className="app-shell flex min-h-screen overflow-x-clip bg-background text-foreground">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-foreground/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        id="workspace-navigation"
        className={`fixed inset-y-0 left-0 z-40 flex h-screen w-[min(84vw,300px)] shrink-0 flex-col border-r border-border bg-surface px-3 py-4 shadow-xl transition-[width,transform,padding] duration-200 ease-out lg:sticky lg:top-0 lg:z-auto lg:translate-x-0 lg:bg-surface lg:shadow-none ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${
          collapsed ? 'lg:w-[76px] lg:px-2' : 'lg:w-[248px] lg:px-3'
        }`}
      >
        <div
          className={`flex items-center justify-between gap-2 px-3 ${
            collapsed ? 'lg:flex-col lg:items-center lg:gap-2 lg:px-0' : ''
          }`}
        >
          <Link
            href="/"
            className={`flex items-center gap-2.5 ${collapsed ? 'lg:justify-center' : ''}`}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <GraduationCapIcon weight="duotone" className="size-4.5" />
            </span>
            <span className={`font-display text-xl font-bold tracking-tight ${collapsed ? 'lg:hidden' : ''}`}>
              mentrily<span className="text-accent-warm">.</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden size-8 shrink-0 place-items-center rounded-lg text-muted-ink transition hover:bg-surface-muted hover:text-foreground lg:grid"
          >
            <SidebarSimpleIcon weight="duotone" className="size-[18px]" />
          </button>
          <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="grid size-10 place-items-center rounded-lg text-muted-ink hover:bg-surface-muted lg:hidden">
            <SidebarSimpleIcon weight="duotone" className="size-5" />
          </button>
        </div>

        {/* Top Workspace Switcher Card */}
        <div ref={switcherRef} className="relative mt-4">
          {workspace.isPreview && (!collapsed || mobileOpen) && (
            <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-border/70 bg-accent-peach/65 px-3 py-2 text-[11px] font-medium text-foreground">
              <CpuIcon weight="duotone" className="size-4 shrink-0 text-accent-warm" />
              <span className="truncate">Preview mode · sample data</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSwitcherOpen((o) => !o)}
            aria-expanded={switcherOpen}
            aria-label={`Switch workspace (${workspace.name})`}
            title={collapsed ? `${workspace.name} (${workspace.role})` : undefined}
            className={`flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted/65 px-3 py-2.5 text-left text-foreground transition hover:border-primary/40 hover:bg-accent-lavender/40 ${
              collapsed ? 'lg:mx-auto lg:size-11 lg:justify-center lg:rounded-xl lg:p-0' : ''
            }`}
          >
            <div className={collapsed ? 'lg:flex lg:items-center lg:justify-center' : 'min-w-0'}>
              {!collapsed || mobileOpen ? (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className="size-2 shrink-0 rounded-full bg-primary" />
                    <span className="truncate text-xs font-bold text-foreground">{workspace.name}</span>
                  </div>
                  <div className="mt-1 truncate text-[10px] font-bold uppercase tracking-wider text-muted-ink">
                    {workspace.workspaceType} · {workspace.role}
                  </div>
                </>
              ) : (
                <CompassIcon weight="duotone" className="size-5 text-primary" />
              )}
            </div>
            {(!collapsed || mobileOpen) && <CaretUpDownIcon weight="bold" className="size-3.5 shrink-0 text-muted-ink" />}
          </button>

          {switcherOpen && (
            <div
              className={`absolute z-40 w-[min(330px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-[0_24px_70px_oklch(0.268_0.055_308_/_0.18)] ${
                collapsed
                  ? 'top-full left-0 right-0 mt-2 lg:top-0 lg:left-full lg:right-auto lg:mt-0 lg:ml-3 lg:w-64'
                  : 'top-full left-0 right-0 mt-2'
              }`}
            >
              <div className="border-b border-border/70 bg-[linear-gradient(135deg,var(--accent-lavender),var(--surface))] p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.16em] text-primary">Switch space</p>
                    <p className="mt-0.5 text-xs font-semibold text-muted-ink">Move between your learning, hiring, and partner workspaces.</p>
                  </div>
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-xs font-black text-white shadow-sm">{workspaceInitials}</span>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-border/70 bg-surface/80 px-2.5 py-2">
                  <MagnifyingGlassIcon className="size-3.5 shrink-0 text-primary" />
                  <input
                    value={workspaceQuery}
                    onChange={(event) => setWorkspaceQuery(event.target.value)}
                    placeholder="Search spaces"
                    aria-label="Search workspaces"
                    className="min-w-0 flex-1 bg-transparent text-xs font-medium outline-none placeholder:text-muted-ink/70"
                  />
                  <kbd className="rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-[9px] font-bold text-muted-ink">⌘K</kbd>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto p-1.5">
                {filteredWorkspaces.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-muted-ink">No matching workspaces.</p>
                ) : filteredWorkspaces.map((ws) => {
                  const active = ws.slug === workspace.slug;
                  const initials = ws.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'M';
                  const seatPercent = ws.usedSeats === null || ws.maxSeats <= 0 ? 0 : Math.min(100, Math.round((ws.usedSeats / ws.maxSeats) * 100));
                  return (
                    <button
                      key={ws.slug}
                      type="button"
                      onClick={() => {
                        posthog.capture('workspace_switched', { from_workspace: workspace.slug, to_workspace: ws.slug });
                        setSwitcherOpen(false);
                        setWorkspaceQuery('');
                        setMobileOpen(false);
                        router.push(`/w/${ws.slug}`);
                      }}
                      className={`group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition ${active ? 'bg-accent-lavender/75 text-primary' : 'text-foreground hover:bg-surface-muted'}`}
                    >
                      <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-[11px] font-black ${active ? 'bg-primary text-white' : 'bg-surface-muted text-primary'}`}>{initials}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 truncate text-xs font-bold">
                          {ws.name}
                          {active && <CheckCircleIcon weight="fill" className="size-3.5 shrink-0 text-primary" />}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] font-semibold uppercase tracking-wide text-muted-ink">{ws.workspaceType} · {ws.role}</span>
                        {ws.usedSeats !== null && <span className="mt-1 block h-1 overflow-hidden rounded-full bg-border/60"><span className="block h-full rounded-full bg-primary/70" style={{ width: `${seatPercent}%` }} /></span>}
                      </span>
                      {ws.usedSeats !== null && <span className="shrink-0 text-[9px] font-bold text-muted-ink">{ws.usedSeats}/{ws.maxSeats}</span>}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 border-t border-border/70 bg-surface-muted/35 p-2">
                <Link href="/account" onClick={() => { setSwitcherOpen(false); setMobileOpen(false); }} className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2 text-[11px] font-bold text-foreground hover:border-primary/40"><UserPlusIcon className="size-3.5 text-primary" /> Manage spaces</Link>
                {workspace.isPreview && <span className="text-[10px] font-semibold text-muted-ink">Sample data</span>}
              </div>
            </div>
          )}
        </div>

        <nav aria-label="Workspace navigation" className="mt-4 flex flex-1 flex-col gap-3 overflow-y-auto">
          {navGroups.map((group) => (
            <div key={group.title} className="space-y-0.5">
              <div
                className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-ink/75 ${
                  collapsed ? 'lg:hidden' : ''
                }`}
              >
                {group.title}
              </div>
              {group.items.map(({ href, label, icon: Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? label : undefined}
                    className={`flex min-h-[40px] items-center gap-3 rounded-xl px-3 text-[13.5px] transition ${
                      active
                        ? 'bg-accent-lavender font-bold text-primary shadow-sm'
                        : 'font-medium text-muted-ink hover:bg-accent-lavender/55 hover:text-foreground'
                    } ${collapsed ? 'lg:mx-auto lg:size-11 lg:min-h-0 lg:justify-center lg:px-0' : ''}`}
                  >
                    <Icon weight="duotone" className="size-[18px] shrink-0" />
                    <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>{label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="mb-3 flex flex-col gap-2 pt-3 lg:hidden">
          <Link href={workspace.isPreview ? '/sign-in' : '/account'} onClick={() => setMobileOpen(false)} className="flex min-h-[44px] items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">
            {workspace.isPreview ? 'Sign in' : 'Your spaces'}
          </Link>
          {!workspace.isPreview && (
            <form action={signOutAction}>
              <button type="submit" className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground">
                <SignOutIcon weight="duotone" className="size-4" /> Sign out
              </button>
            </form>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-[72px] items-center justify-between gap-3 border-b border-border/80 bg-background/82 px-4 shadow-[0_1px_0_oklch(0.268_0.055_308_/_0.02)] backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} aria-controls="workspace-navigation" aria-expanded={mobileOpen} aria-label="Open navigation" data-ready={hydrated} className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-surface lg:hidden">
              <SidebarSimpleIcon weight="duotone" className="size-5" />
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-sage px-3 py-1 text-[11px] font-bold text-foreground">
              <span className="size-1.5 rounded-full bg-primary" />
              <span className="hidden sm:inline">{workspace.isPreview ? 'Sample workspace · ' : 'Workspace · '}</span>{workspace.name}
            </span>
            {viewAsRole && (
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-900">
                <span>View As: {viewAsRole}</span>
                <button
                  type="button"
                  onClick={() => {
                    document.cookie = 'mentrily_view_as=; path=/; max-age=0';
                    posthog.opt_in_capturing();
                    setViewAsRole(null);
                    window.dispatchEvent(new CustomEvent('mentrily:view-as-changed', { detail: null }));
                  }}
                  className="underline hover:text-amber-700"
                >
                  Exit
                </button>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="inline-flex h-10 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 text-xs font-medium leading-none text-muted-ink transition hover:border-primary/40 hover:text-foreground"
            >
              <span className="inline-flex items-center gap-2">
                <MagnifyingGlassIcon weight="duotone" className="size-4 shrink-0 text-primary" />
                <span className="hidden sm:inline">Search &amp; Switch</span>
              </span>
              <kbd className="hidden h-5 items-center rounded-md border border-border/80 bg-surface-muted px-1.5 font-mono text-[10px] font-bold leading-none text-muted-ink md:inline-flex">
                Ctrl + K
              </kbd>
            </button>
            <Link
              href={workspace.isPreview ? '/sign-in' : '/account'}
              className="hidden h-10 items-center rounded-xl bg-primary px-4 text-xs font-bold leading-none text-primary-foreground shadow-xs transition hover:opacity-95 sm:inline-flex"
            >
              {workspace.isPreview ? 'Sign in' : 'Your spaces'}
            </Link>
            {!workspace.isPreview && (
              <form action={signOutAction} className="hidden sm:block">
                <button
                  type="submit"
                  aria-label="Sign out"
                  title="Sign out"
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground transition hover:bg-surface-muted"
                >
                  <SignOutIcon weight="duotone" className="size-4 text-accent-warm" />
                  <span className="hidden md:inline">Sign out</span>
                </button>
              </form>
            )}
          </div>
        </header>

        <main className="app-content mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>

      {commandOpen && (
        <div
          role="presentation"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-16 backdrop-blur-[2px] sm:pt-24"
          onClick={() => setCommandOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick switch"
            className="w-full max-w-lg rounded-2xl border border-border bg-surface p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Command label="Mentrily Command Palette" className="w-full">
              <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
                <MagnifyingGlassIcon weight="duotone" className="size-4 text-primary" />
                <Command.Input
                  autoFocus
                  placeholder="Jump to workspace, AI builder, Cyber lab, or Admin..."
                  className="w-full bg-transparent text-sm outline-none"
                />
              </div>
              <Command.List className="max-h-72 overflow-y-auto p-1.5 text-sm">
                <Command.Empty className="p-4 text-center text-xs text-muted-ink">No matching route.</Command.Empty>
                {availableWorkspaces.map((ws) => (
                  <Command.Item
                    key={ws.slug}
                    onSelect={() => {
                      setCommandOpen(false);
                      router.push(`/w/${ws.slug}`);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                  >
                    <span className="font-semibold">Switch workspace: {ws.name}</span>
                    <span className="text-muted-ink">{ws.workspaceType}</span>
                  </Command.Item>
                ))}
                {canAccessWorkspaceArea(workspace, 'builder') && (
                  <Command.Item
                    onSelect={() => {
                      setCommandOpen(false);
                      router.push(`/w/${workspace.slug}/builder`);
                    }}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                  >
                    <span className="font-semibold">Open AI Course Builder (TipTap + React Flow)</span>
                    <span className="font-bold text-primary">Studio</span>
                  </Command.Item>
                )}
                <Command.Item
                  onSelect={() => {
                    setCommandOpen(false);
                    router.push(`/w/${workspace.slug}/labs`);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                >
                  <span className="font-semibold">Open Cyber, AI GPU &amp; WASM Lab Launcher</span>
                  <span className="font-bold text-primary">Labs</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    setCommandOpen(false);
                    router.push(`/w/${workspace.slug}/live`);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                >
                  <span className="font-semibold">Open LiveKit HR Interviews &amp; 10k Webinars</span>
                  <span className="font-bold text-accent-warm">Live</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    setCommandOpen(false);
                    router.push(`/w/${workspace.slug}/hiring`);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                >
                  <span className="font-semibold">Open AI Hiring &amp; Voice Rubric Console</span>
                  <span className="font-bold text-primary">Hiring</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    setCommandOpen(false);
                    router.push(`/w/${workspace.slug}/exam`);
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-xs aria-selected:bg-accent-lavender"
                >
                  <span className="font-semibold">Open Proctoring & OnlineCompiler Playground</span>
                  <span className="font-bold text-accent-warm">Exam</span>
                </Command.Item>
              </Command.List>
            </Command>
          </div>
        </div>
      )}
    </div>
  );
}
