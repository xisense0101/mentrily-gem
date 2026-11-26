export function MentoriWhiteboardHeroSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 560 400"
      className={`h-auto w-full ${className}`}
      role="img"
      aria-label="Interactive Mentori-inspired whiteboard, AI curriculum graph, and cyber sandbox scene"
    >
      <defs>
        <linearGradient id="heroCardGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--surface)" />
          <stop offset="100%" stopColor="var(--accent-lavender)" />
        </linearGradient>
        <linearGradient id="heroBeam" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--accent-warm)" stopOpacity="0.18" />
        </linearGradient>
      </defs>

      {/* Soft ambient organic blob (unDraw / Storyset depth layer) */}
      <path
        d="M84,218 C62,126 144,44 274,40 C406,36 502,110 510,204 C518,302 418,364 282,364 C166,364 106,308 84,218 Z"
        fill="var(--accent-peach)"
        opacity="0.72"
      />
      <circle cx="476" cy="86" r="34" fill="var(--accent-lavender)" />
      <circle cx="96" cy="322" r="24" fill="var(--accent-sage)" />

      {/* Main editorial board frame */}
      <rect x="64" y="64" width="396" height="248" rx="22" fill="url(#heroCardGrad)" stroke="var(--border)" strokeWidth="2" />
      <rect x="64" y="64" width="396" height="40" rx="22" fill="var(--surface)" stroke="var(--border)" strokeWidth="1.5" />
      <circle cx="92" cy="84" r="5" fill="var(--accent-warm)" />
      <circle cx="110" cy="84" r="5" fill="var(--primary)" opacity="0.65" />
      <circle cx="128" cy="84" r="5" fill="var(--foreground)" opacity="0.25" />
      <rect x="156" y="77" width="160" height="14" rx="7" fill="var(--surface-muted)" />

      {/* Animated draw-on vector path on whiteboard */}
      <path
        d="M98,176 C154,132 204,224 268,162 C320,112 362,190 416,144"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="3.2"
        strokeLinecap="round"
        className="board-stroke-animate"
        style={{ ['--dash-length' as string]: 460 }}
      />
      <path
        d="M98,214 L232,214"
        stroke="var(--foreground)"
        strokeOpacity="0.22"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M98,232 L192,232"
        stroke="var(--foreground)"
        strokeOpacity="0.14"
        strokeWidth="4"
        strokeLinecap="round"
      />

      {/* Interactive concept nodes */}
      <g className="svg-float-slow">
        <rect x="92" y="132" width="106" height="44" rx="12" fill="var(--surface)" stroke="var(--primary)" strokeWidth="1.8" />
        <circle cx="110" cy="154" r="8" fill="var(--accent-lavender)" />
        <path d="M107,154 L110,157 L115,151" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="126" y="146" width="56" height="6" rx="3" fill="var(--foreground)" opacity="0.78" />
        <rect x="126" y="157" width="38" height="5" rx="2.5" fill="var(--muted-ink)" opacity="0.5" />
      </g>

      <g className="svg-float-delayed">
        <rect x="294" y="176" width="136" height="56" rx="14" fill="var(--surface)" stroke="var(--accent-warm)" strokeWidth="1.8" />
        <rect x="308" y="191" width="74" height="6" rx="3" fill="var(--accent-warm)" />
        <rect x="308" y="204" width="104" height="5" rx="2.5" fill="var(--foreground)" opacity="0.35" />
        <rect x="308" y="214" width="68" height="5" rx="2.5" fill="var(--primary)" opacity="0.45" />
      </g>

      {/* Bottom floating sandbox card (Storyset multi-pane touch) */}
      <g className="svg-float-slow">
        <rect x="216" y="252" width="276" height="106" rx="18" fill="var(--foreground)" />
        <rect x="234" y="270" width="54" height="7" rx="3.5" fill="var(--accent-peach)" />
        <rect x="234" y="287" width="188" height="6" rx="3" fill="var(--accent-lavender)" opacity="0.82" />
        <rect x="234" y="301" width="142" height="6" rx="3" fill="var(--accent-sage)" opacity="0.72" />
        <rect x="234" y="315" width="96" height="6" rx="3" fill="var(--accent-warm)" opacity="0.88" />
        <circle cx="456" cy="304" r="20" fill="var(--primary)" />
        <path d="M451,297 L465,304 L451,311 Z" fill="var(--primary-foreground)" />
      </g>

      {/* Stylized character silhouette studying at desk */}
      <circle cx="122" cy="284" r="19" fill="var(--foreground)" />
      <path d="M90,348 C90,316 154,316 154,348 L154,358 L90,358 Z" fill="var(--primary)" />
      <path d="M148,334 L182,318 L188,332 L152,346 Z" fill="var(--accent-warm)" opacity="0.9" />
    </svg>
  );
}

export function UndrawCurriculumTreeSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 190" className={`h-auto w-full ${className}`} role="img" aria-label="Modular curriculum node graph illustration">
      <rect x="16" y="16" width="328" height="158" rx="20" fill="var(--accent-lavender)" opacity="0.5" />
      <path
        d="M96,95 C132,95 132,52 168,52 M96,95 C132,95 132,138 168,138 M236,52 C264,52 264,95 288,95 M236,138 C264,138 264,95 288,95"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="2.4"
        strokeDasharray="6 4"
      />
      <rect x="34" y="72" width="76" height="46" rx="12" fill="var(--surface)" stroke="var(--primary)" strokeWidth="2" />
      <rect x="46" y="87" width="44" height="6" rx="3" fill="var(--foreground)" />
      <rect x="46" y="99" width="30" height="5" rx="2.5" fill="var(--muted-ink)" opacity="0.6" />

      <rect x="154" y="30" width="90" height="44" rx="12" fill="var(--surface)" stroke="var(--accent-warm)" strokeWidth="2" />
      <rect x="166" y="45" width="54" height="6" rx="3" fill="var(--accent-warm)" />
      <rect x="166" y="57" width="38" height="5" rx="2.5" fill="var(--muted-ink)" opacity="0.55" />

      <rect x="154" y="116" width="90" height="44" rx="12" fill="var(--surface)" stroke="var(--foreground)" strokeOpacity="0.25" strokeWidth="2" />
      <rect x="166" y="131" width="58" height="6" rx="3" fill="var(--foreground)" />
      <rect x="166" y="143" width="42" height="5" rx="2.5" fill="var(--primary)" opacity="0.6" />

      <circle cx="302" cy="95" r="24" fill="var(--primary)" />
      <path d="M293,95 L299,101 L312,88" fill="none" stroke="var(--primary-foreground)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StorysetProctorShieldSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 190" className={`h-auto w-full ${className}`} role="img" aria-label="Proctored browser security and WebSocket telemetry illustration">
      <ellipse cx="180" cy="158" rx="128" ry="14" fill="var(--accent-sage)" />
      <rect x="48" y="34" width="212" height="122" rx="16" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
      <rect x="48" y="34" width="212" height="28" rx="16" fill="var(--accent-peach)" />
      <circle cx="68" cy="48" r="4" fill="var(--accent-warm)" />
      <circle cx="82" cy="48" r="4" fill="var(--primary)" />
      <polyline
        points="68,118 96,118 108,92 124,132 140,86 156,120 184,120"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="board-stroke-animate"
        style={{ ['--dash-length' as string]: 240 }}
      />
      <rect x="70" y="72" width="68" height="7" rx="3.5" fill="var(--foreground)" opacity="0.7" />

      {/* Layered shield badge */}
      <g className="svg-float-slow">
        <path
          d="M276,42 L322,58 V96 C322,126 302,146 276,156 C250,146 230,126 230,96 V58 Z"
          fill="var(--primary)"
        />
        <path
          d="M276,54 L310,66 V95 C310,118 294,134 276,142 C258,134 242,118 242,95 V66 Z"
          fill="var(--accent-lavender)"
          opacity="0.24"
        />
        <path d="M262,96 L272,106 L292,84" fill="none" stroke="var(--primary-foreground)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

export function UndrawPartnerCampusSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 190" className={`h-auto w-full ${className}`} role="img" aria-label="Multi-tenant partner campus and SaaS ecosystem illustration">
      <circle cx="180" cy="95" r="76" fill="var(--accent-sage)" opacity="0.65" />
      <circle cx="180" cy="95" r="56" fill="none" stroke="var(--primary)" strokeWidth="1.8" strokeDasharray="5 5" />
      <rect x="134" y="64" width="92" height="62" rx="14" fill="var(--surface)" stroke="var(--foreground)" strokeOpacity="0.2" strokeWidth="2" />
      <polygon points="180,44 234,68 126,68" fill="var(--accent-warm)" />
      <rect x="150" y="82" width="12" height="32" rx="3" fill="var(--accent-lavender)" />
      <rect x="174" y="82" width="12" height="32" rx="3" fill="var(--primary)" opacity="0.8" />
      <rect x="198" y="82" width="12" height="32" rx="3" fill="var(--accent-peach)" />

      <g className="svg-float-slow">
        <rect x="28" y="44" width="76" height="38" rx="11" fill="var(--surface)" stroke="var(--primary)" strokeWidth="1.8" />
        <rect x="40" y="57" width="42" height="5" rx="2.5" fill="var(--primary)" />
        <rect x="40" y="66" width="28" height="4" rx="2" fill="var(--muted-ink)" opacity="0.6" />
      </g>
      <g className="svg-float-delayed">
        <rect x="256" y="106" width="78" height="38" rx="11" fill="var(--surface)" stroke="var(--accent-warm)" strokeWidth="1.8" />
        <rect x="268" y="119" width="46" height="5" rx="2.5" fill="var(--accent-warm)" />
        <rect x="268" y="128" width="32" height="4" rx="2" fill="var(--foreground)" opacity="0.45" />
      </g>
    </svg>
  );
}

export function StorysetAuthGuardSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 220" className={`h-auto w-full ${className}`} role="img" aria-label="Scanner-safe workspace authentication illustration">
      <circle cx="160" cy="112" r="88" fill="var(--accent-lavender)" opacity="0.72" />
      <rect x="86" y="52" width="148" height="120" rx="20" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
      <circle cx="160" cy="96" r="22" fill="var(--accent-peach)" />
      <path d="M150,96 C150,90 170,90 170,96 V106 H150 Z" fill="var(--accent-warm)" />
      <path d="M154,90 V84 A6,6 0 0,1 166,84 V90" fill="none" stroke="var(--foreground)" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="114" y="132" width="92" height="8" rx="4" fill="var(--foreground)" opacity="0.75" />
      <rect x="128" y="148" width="64" height="6" rx="3" fill="var(--primary)" opacity="0.55" />
    </svg>
  );
}

export function UndrawWasmIsolateSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 180" className={`h-auto w-full ${className}`} role="img" aria-label="Cross-origin WebContainers WASM isolation diagram">
      <rect x="20" y="24" width="280" height="132" rx="20" fill="var(--accent-peach)" opacity="0.55" stroke="var(--accent-warm)" strokeDasharray="6 4" strokeWidth="2" />
      <rect x="52" y="50" width="216" height="80" rx="14" fill="var(--surface)" stroke="var(--primary)" strokeWidth="2" />
      <text x="160" y="84" textAnchor="middle" fill="var(--foreground)" fontSize="12" fontWeight="700">
        COOP + COEP Boundary
      </text>
      <text x="160" y="106" textAnchor="middle" fill="var(--muted-ink)" fontSize="10.5">
        SharedArrayBuffer · WebContainer WASM
      </text>
    </svg>
  );
}
