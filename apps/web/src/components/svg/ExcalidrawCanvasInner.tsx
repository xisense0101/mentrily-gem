'use client';

import '@excalidraw/excalidraw/index.css';
import { Excalidraw } from '@excalidraw/excalidraw';

export default function ExcalidrawCanvasInner() {
  return (
    <div className="h-[360px] w-full overflow-hidden rounded-xl border border-border">
      <Excalidraw theme="light" />
    </div>
  );
}
