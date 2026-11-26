import { type CSSProperties } from 'react';
import editorialCatalog from './undraw-editorial.json';

export type EditorialIllustrationName = keyof typeof editorialCatalog;

export const EDITORIAL_ILLUSTRATIONS = Object.keys(editorialCatalog) as EditorialIllustrationName[];

export function isEditorialIllustrationName(value: unknown): value is EditorialIllustrationName {
  return typeof value === 'string' && Object.hasOwn(editorialCatalog, value);
}

export interface EditorialIllustrationProps {
  name: EditorialIllustrationName;
  /** Matches illustration accent strokes to either Mentori violet (--primary), terracotta (--accent-warm), or ink (--foreground). */
  accent?: 'primary' | 'warm' | 'ink';
  className?: string;
  label?: string;
}

const ACCENT_TOKEN: Record<NonNullable<EditorialIllustrationProps['accent']>, string> = {
  primary: 'var(--primary)',
  warm: 'var(--accent-warm)',
  ink: 'var(--foreground)',
};

/**
 * Renders transparent-background unDraw editorial SVG illustrations recolored directly
 * to Mentori's CSS design tokens (--foreground plum ink, --primary violet / --accent-warm coral,
 * --surface paper, and translucent warm borders) so illustrations blend seamlessly onto any card surface.
 */
export function EditorialIllustration({
  name,
  accent = 'primary',
  className,
  label,
}: EditorialIllustrationProps) {
  const entry = editorialCatalog[name];
  if (!entry) return null;
  const style = {
    '--illo-accent': ACCENT_TOKEN[accent],
    ...(accent === 'primary' ? {} : { '--primary': ACCENT_TOKEN[accent] }),
  } as CSSProperties;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={entry.viewBox}
      style={style}
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: entry.body }}
    />
  );
}
