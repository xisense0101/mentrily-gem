import { PALETTE_BLOCK_CATALOG, type LessonBlockType, type PaletteBlockCatalogEntry } from '@mentrily/contracts';

export const BLOCK_VISUAL: Record<LessonBlockType, { icon: string; caption: string; toneClass: string }> = {
  text: {
    icon: 'streamline-plump-color:notepad-text-flat',
    caption: 'Write',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  image: {
    icon: 'streamline-plump-color:ai-generate-portrait-image-spark-flat',
    caption: 'Visual',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  video: {
    icon: 'streamline-plump-color:camera-video-flat',
    caption: 'Watch',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  pdf: {
    icon: 'streamline-plump-color:compress-pdf-flat',
    caption: 'Read',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  audio: {
    icon: 'streamline-plump-color:music-note-2-flat',
    caption: 'Listen',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  banner: {
    icon: 'streamline-plump-color:rectangle-flag-flat',
    caption: 'Callout',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  resource: {
    icon: 'streamline-plump-color:book-1-flat',
    caption: 'Download',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  code: {
    icon: 'streamline-plump-color:code-monitor-2-flat',
    caption: 'Practice',
    toneClass: 'bg-[#e8f1ff] text-[#2456b7]',
  },
  web: {
    icon: 'streamline-plump-color:browser-code-1-flat',
    caption: 'Build',
    toneClass: 'bg-[#e8f1ff] text-[#2456b7]',
  },
  embed: {
    icon: 'streamline-plump-color:link-chain-flat',
    caption: 'Embed',
    toneClass: 'bg-[#f0f9ef] text-[#27714d]',
  },
  quiz: {
    icon: 'streamline-plump-color:empty-clipboard-flat',
    caption: 'Check',
    toneClass: 'bg-[#f3e9ff] text-[#5d22bd]',
  },
  open_ended: {
    icon: 'streamline-plump-color:pencil-square-flat',
    caption: 'Reflect',
    toneClass: 'bg-[#f3e9ff] text-[#5d22bd]',
  },
  cyber_lab: {
    icon: 'streamline-plump-color:airport-security-flat',
    caption: 'Secure',
    toneClass: 'bg-[#e8f1ff] text-[#2456b7]',
  },
  ai_lab: {
    icon: 'streamline-plump-color:ai-science-robot-flat',
    caption: 'Explore',
    toneClass: 'bg-[#e8f1ff] text-[#2456b7]',
  },
  notebook: {
    icon: 'streamline-plump-color:book-1-flat',
    caption: 'Compute',
    toneClass: 'bg-[#e8f1ff] text-[#2456b7]',
  },
  whiteboard: {
    icon: 'streamline-plump-color:presentation-flat',
    caption: 'Explain',
    toneClass: 'bg-[#f3e9ff] text-[#5d22bd]',
  },
  upsell: {
    icon: 'streamline-plump-color:announcement-megaphone-flat',
    caption: 'Promote',
    toneClass: 'bg-[#fff0e9] text-[#b44524]',
  },
  referral: {
    icon: 'streamline-plump-color:give-gift-flat',
    caption: 'Share',
    toneClass: 'bg-[#fff0e9] text-[#b44524]',
  },
  live_session: {
    icon: 'streamline-plump-color:camera-video-flat',
    caption: 'Live Stage',
    toneClass: 'bg-[#f3e9ff] text-[#5d22bd]',
  },
};

const ALL_ENTRIES_MAP = new Map<LessonBlockType, PaletteBlockCatalogEntry>(
  [
    ...PALETTE_BLOCK_CATALOG.content,
    ...PALETTE_BLOCK_CATALOG.interactive,
    ...PALETTE_BLOCK_CATALOG.marketing,
  ].map((entry) => [entry.type, entry]),
);

function pickEntries(types: readonly LessonBlockType[]): PaletteBlockCatalogEntry[] {
  return types
    .map((t) => ALL_ENTRIES_MAP.get(t))
    .filter((entry): entry is PaletteBlockCatalogEntry => Boolean(entry));
}

export const STUDIO_PALETTE_GROUPS: ReadonlyArray<{
  readonly title: string;
  readonly entries: readonly PaletteBlockCatalogEntry[];
}> = [
  {
    title: 'Lesson content · left pane',
    entries: pickEntries(['text', 'image', 'video', 'pdf', 'audio', 'banner', 'resource', 'embed']),
  },
  {
    title: 'Response workspace · choose one',
    entries: pickEntries(['quiz', 'open_ended', 'code', 'web', 'notebook', 'cyber_lab', 'ai_lab']),
  },
  {
    title: 'Interactive lesson content',
    entries: pickEntries(['whiteboard']),
  },
  {
    title: 'Marketing Tools',
    entries: pickEntries(['upsell', 'referral']),
  },
];

export function getBlockLabel(type: LessonBlockType): string {
  return ALL_ENTRIES_MAP.get(type)?.label ?? type.replaceAll('_', ' ');
}
