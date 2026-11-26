'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Background,
  Controls,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { CourseModule, CourseUnit } from '@/lib/courses/repository';
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowsClockwise';
import { CursorClickIcon } from '@phosphor-icons/react/dist/ssr/CursorClick';

type SavedPositions = Record<string, { x: number; y: number }>;

const STORAGE_KEY_PREFIX = 'mentrily_curriculum_flow_positions_';

function summarizeUnitCompact(unit: CourseUnit): string {
  const blocks = unit.draftBlocks ?? unit.blocks;
  const count = blocks.length;
  return `${count} ${count === 1 ? 'block' : 'blocks'} · ${unit.estimatedMinutes}m`;
}

function defaultNodePosition(moduleIndex: number, unitIndex: number | null): { x: number; y: number } {
  const x = 40 + moduleIndex * 310;
  const y = unitIndex === null ? 36 : 168 + unitIndex * 116;
  return { x, y };
}

function buildFlowElements(
  modules: CourseModule[],
  savedPositions: SavedPositions,
): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [];
  const edges: Edge[] = [];

  modules.forEach((mod, mIdx) => {
    const modNodeId = `mod:${mod.id}`;
    nodes.push({
      id: modNodeId,
      position: savedPositions[modNodeId] ?? defaultNodePosition(mIdx, null),
      data: {
        label: (
          <div className="text-left">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-md bg-[#6f33f0] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                Module {mIdx + 1}
              </span>
              <span className="text-[10px] font-bold text-[#6e5f85]">
                {mod.units.length} {mod.units.length === 1 ? 'lesson' : 'lessons'}
              </span>
            </div>
            <p className="mt-1.5 line-clamp-2 text-xs font-extrabold text-[#22192f]">{mod.title}</p>
          </div>
        ),
      },
      style: {
        width: 244,
        borderRadius: 16,
        border: '2px solid #6f33f0',
        background: '#f7f3ff',
        padding: 12,
        boxShadow: '0 8px 20px rgba(111, 51, 240, 0.08)',
      },
    });

    if (mIdx > 0) {
      const prevModId = `mod:${modules[mIdx - 1]!.id}`;
      edges.push({
        id: `edge:${prevModId}->${modNodeId}`,
        source: prevModId,
        target: modNodeId,
        type: 'smoothstep',
        animated: true,
        style: { stroke: '#6f33f0', strokeWidth: 2 },
      });
    }

    mod.units.forEach((unit, uIdx) => {
      const unitNodeId = `unit:${unit.id}`;
      nodes.push({
        id: unitNodeId,
        position: savedPositions[unitNodeId] ?? defaultNodePosition(mIdx, uIdx),
        data: {
          label: (
            <div className="text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-[#6f33f0]">
                  {summarizeUnitCompact(unit)}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${
                    unit.status === 'published'
                      ? 'bg-[#e6f7ee] text-[#176841]'
                      : 'bg-[#fff0e6] text-[#b44524]'
                  }`}
                >
                  {unit.status}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-xs font-bold text-[#22192f]">{unit.title}</p>
              <p className="mt-1 text-[10px] font-semibold text-[#7b6f8f]">Click to edit lesson →</p>
            </div>
          ),
        },
        style: {
          width: 244,
          borderRadius: 14,
          border: '1px solid #dfd7ee',
          background: '#ffffff',
          padding: 10,
          cursor: 'pointer',
          boxShadow: '0 6px 16px rgba(34, 25, 47, 0.05)',
        },
      });

      const sourceId = uIdx === 0 ? modNodeId : `unit:${mod.units[uIdx - 1]!.id}`;
      edges.push({
        id: `edge:${sourceId}->${unitNodeId}`,
        source: sourceId,
        target: unitNodeId,
        type: 'smoothstep',
        style: { stroke: '#b8a9d6', strokeWidth: 1.75 },
      });
    });
  });

  return { nodes, edges };
}

export interface CurriculumFlowMapProps {
  workspaceSlug: string;
  courseId: string;
  modules: CourseModule[];
}

export function CurriculumFlowMap({ workspaceSlug, courseId, modules }: CurriculumFlowMapProps) {
  const router = useRouter();
  const storageKey = `${STORAGE_KEY_PREFIX}${courseId}`;
  const [savedPositions, setSavedPositions] = useState<SavedPositions>({});
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setSavedPositions(parsed as SavedPositions);
        }
      }
    } catch {
      // Ignore malformed stored flow coordinates
    } finally {
      setHydrated(true);
    }
  }, [storageKey]);

  const computed = useMemo(
    () => buildFlowElements(modules, savedPositions),
    [modules, savedPositions],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(computed.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(computed.edges);

  useEffect(() => {
    if (!hydrated) return;
    setNodes(computed.nodes);
    setEdges(computed.edges);
  }, [computed.nodes, computed.edges, hydrated, setNodes, setEdges]);

  const handleNodeDragStop = useCallback(
    (_event: unknown, node: Node) => {
      setSavedPositions((prev) => {
        const next: SavedPositions = {
          ...prev,
          [node.id]: {
            x: Math.round(node.position.x),
            y: Math.round(node.position.y),
          },
        };
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota issues
        }
        return next;
      });
    },
    [storageKey],
  );

  const handleNodeClick = useCallback(
    (_event: unknown, node: Node) => {
      if (node.id.startsWith('unit:')) {
        const unitId = node.id.slice('unit:'.length);
        router.push(`/w/${workspaceSlug}/courses/${courseId}/lessons/${unitId}`);
      }
    },
    [courseId, router, workspaceSlug],
  );

  const handleResetLayout = () => {
    setSavedPositions({});
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
  };

  if (modules.length === 0) {
    return (
      <div className="grid min-h-[360px] place-items-center rounded-2xl border border-dashed border-border bg-surface-muted/35 p-6 text-center text-sm text-muted-ink">
        Add your first module in List View to map out the visual curriculum flow.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <CursorClickIcon weight="duotone" className="size-4 text-primary" />
          Drag nodes to arrange your map (saved per course). Click any lesson to open Lesson Studio.
        </span>
        <button
          type="button"
          onClick={handleResetLayout}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-foreground hover:border-primary"
        >
          <ArrowsClockwiseIcon className="size-3.5" />
          Reset layout
        </button>
      </div>

      <div className="h-[480px] overflow-hidden rounded-2xl border border-border bg-[#faf8fd]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          onNodeClick={handleNodeClick}
          nodesDraggable={true}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} size={1} color="#ded6eb" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}
