'use client';

import '@excalidraw/excalidraw/index.css';
import { useEffect, useMemo, useRef } from 'react';
import { Excalidraw } from '@excalidraw/excalidraw';

export interface ExcalidrawCanvasInnerProps {
  initialScene?: Record<string, unknown>;
  onSceneChange?: (scene: Record<string, unknown>) => void;
  viewModeEnabled?: boolean;
  heightClassName?: string;
}

export default function ExcalidrawCanvasInner({
  initialScene,
  onSceneChange,
  viewModeEnabled = false,
  heightClassName = 'h-[360px]',
}: ExcalidrawCanvasInnerProps) {
  const initialData = useMemo(() => {
    if (!initialScene || !Array.isArray(initialScene.elements)) return undefined;
    const rawAppState =
      initialScene.appState && typeof initialScene.appState === 'object' && !Array.isArray(initialScene.appState)
        ? (initialScene.appState as Record<string, unknown>)
        : {};
    return {
      elements: initialScene.elements as never,
      appState: {
        viewBackgroundColor:
          typeof rawAppState.viewBackgroundColor === 'string' ? rawAppState.viewBackgroundColor : '#ffffff',
      } as never,
    };
  }, [initialScene]);

  const lastSerializedRef = useRef<string>(
    initialScene && Array.isArray(initialScene.elements) ? JSON.stringify(initialScene.elements) : '[]',
  );
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <div className={`${heightClassName} w-full overflow-hidden rounded-xl border border-border bg-white`}>
      <Excalidraw
        theme="light"
        viewModeEnabled={viewModeEnabled}
        initialData={initialData}
        onChange={(elements, appState) => {
          if (!onSceneChange || viewModeEnabled) return;
          const activeElements = elements.filter((el) => !el.isDeleted);
          const serialized = JSON.stringify(activeElements);
          if (serialized === lastSerializedRef.current) return;
          lastSerializedRef.current = serialized;

          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
          }
          timerRef.current = window.setTimeout(() => {
            onSceneChange({
              elements: JSON.parse(serialized) as unknown[],
              appState: {
                viewBackgroundColor: appState.viewBackgroundColor,
              },
            });
          }, 300);
        }}
      />
    </div>
  );
}
