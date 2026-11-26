'use client';

import { useEffect, useRef } from 'react';
import rough from 'roughjs';

interface RoughWhiteboardCanvasProps {
  step: number;
  replaySeed: number;
}

export function RoughWhiteboardCanvas({ step, replaySeed }: RoughWhiteboardCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const rc = rough.svg(svg);
    const ink = '#352343';
    const violet = '#6f33f0';
    const coral = '#c44422';

    const edgeBox = rc.rectangle(26, 56, 152, 108, {
      seed: 11,
      roughness: 1.35,
      bowing: 1.2,
      stroke: coral,
      strokeWidth: 1.8,
      fill: '#fbe8df',
      fillStyle: 'hachure',
      hachureAngle: -41,
      hachureGap: 7,
    });
    svg.appendChild(edgeBox);

    if (step >= 1) {
      svg.appendChild(
        rc.line(182, 110, 236, 110, {
          seed: 12,
          roughness: 1.2,
          stroke: violet,
          strokeWidth: 2.2,
        }),
      );
      svg.appendChild(
        rc.polygon(
          [
            [236, 110],
            [226, 104],
            [226, 116],
          ],
          { seed: 13, stroke: violet, fill: violet, fillStyle: 'solid', roughness: 0.7 },
        ),
      );
    }

    const computeBox = rc.rectangle(242, 46, 168, 128, {
      seed: 21,
      roughness: 1.35,
      bowing: 1.1,
      stroke: violet,
      strokeWidth: 2,
      fill: step >= 2 ? '#efe9ff' : '#faf8f4',
      fillStyle: 'hachure',
      hachureAngle: 52,
      hachureGap: 8,
    });
    svg.appendChild(computeBox);

    if (step >= 2) {
      svg.appendChild(
        rc.line(414, 110, 464, 110, {
          seed: 22,
          roughness: 1.2,
          stroke: violet,
          strokeWidth: 2.2,
        }),
      );
      svg.appendChild(
        rc.polygon(
          [
            [464, 110],
            [454, 104],
            [454, 116],
          ],
          { seed: 23, stroke: violet, fill: violet, fillStyle: 'solid', roughness: 0.7 },
        ),
      );
    }

    const rlsBox = rc.rectangle(470, 56, 146, 108, {
      seed: 31,
      roughness: 1.35,
      bowing: 1.1,
      stroke: ink,
      strokeWidth: 1.8,
      fill: step >= 3 ? '#e4ece0' : '#faf8f4',
      fillStyle: 'hachure',
      hachureAngle: -32,
      hachureGap: 7,
    });
    svg.appendChild(rlsBox);

    // Subtle Mentori hand-drawn annotation arc underneath active step
    const highlightTarget = step === 1 ? [40, 178, 162, 174] : step === 2 ? [252, 188, 396, 184] : [480, 178, 604, 174];
    svg.appendChild(
      rc.curve(
        [
          [highlightTarget[0]!, highlightTarget[1]!],
          [(highlightTarget[0]! + highlightTarget[2]!) / 2, highlightTarget[1]! + 5],
          [highlightTarget[2]!, highlightTarget[3]!],
        ],
        { seed: 41 + replaySeed, stroke: coral, strokeWidth: 2.2, roughness: 1.4 },
      ),
    );
  }, [step, replaySeed]);

  return (
    <div className="relative rounded-2xl border border-border bg-background p-4">
      <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-muted-ink">
        <span>ROUGHJS_SKETCH_BOARD // STEP 0{step}</span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
          <span className="size-1.5 rounded-full bg-primary" /> Live Mentori Board
        </span>
      </div>

      <div className="relative">
        <svg
          ref={svgRef}
          viewBox="0 0 640 220"
          className="h-auto w-full"
          role="img"
          aria-label="Hand-drawn RoughJS interactive architecture whiteboard"
        />

        {/* Crisp typography labels overlaid cleanly on SVG coordinates */}
        <svg viewBox="0 0 640 220" className="pointer-events-none absolute inset-0 h-full w-full">
          <text x="102" y="98" textAnchor="middle" fill="#352343" fontSize="13.5" fontWeight="700">
            Cloudflare Edge
          </text>
          <text x="102" y="120" textAnchor="middle" fill="#5d4d6b" fontSize="11">
            KV · Turnstile · R2
          </text>

          <text x="326" y="96" textAnchor="middle" fill="#352343" fontSize="13.5" fontWeight="700">
            Execution Sandboxes
          </text>
          <text x="326" y="117" textAnchor="middle" fill="#5d4d6b" fontSize="11">
            OnlineCompiler · E2B
          </text>
          <text x="326" y="135" textAnchor="middle" fill="#6f33f0" fontSize="10.5" fontWeight="700">
            Modal GPUs · Pyodide
          </text>

          <text x="543" y="98" textAnchor="middle" fill="#352343" fontSize="13.5" fontWeight="700">
            Supabase + Go WS
          </text>
          <text x="543" y="120" textAnchor="middle" fill="#5d4d6b" fontSize="11">
            RLS · Svix · Kombo
          </text>
        </svg>
      </div>
    </div>
  );
}
