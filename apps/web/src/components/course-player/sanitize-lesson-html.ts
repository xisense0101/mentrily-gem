import { isSafeExternalHttpsUrl } from '@mentrily/contracts';

const ALLOWED_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  's',
  'del',
  'u',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'a',
]);

const VOID_TAGS = new Set(['br', 'hr']);

const DANGEROUS_BLOCK_PATTERN =
  /<\s*(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_SELF_CLOSING_PATTERN =
  /<\s*(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*\/?>/gi;
const COMMENT_PATTERN = /<!--[\s\S]*?-->/g;

function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function extractHref(rawAttrs: string): string | null {
  const match = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(rawAttrs);
  const candidate = (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
  if (!candidate) return null;
  if (!isSafeExternalHttpsUrl(candidate)) return null;
  return candidate;
}

/**
 * Sanitizes author-authored TipTap HTML for safe learner rendering.
 * Preserves semantic formatting tags and safe https:// links while stripping scripts,
 * event handlers, style tags, and unsafe URI schemes.
 */
export function sanitizeLessonHtml(rawHtml: string): string {
  if (!rawHtml) return '';

  const stripped = rawHtml
    .replace(COMMENT_PATTERN, '')
    .replace(DANGEROUS_BLOCK_PATTERN, '')
    .replace(DANGEROUS_SELF_CLOSING_PATTERN, '');

  return stripped.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (full, slash: string, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }

    const isClosing = slash === '/';
    if (isClosing) {
      return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
    }

    if (VOID_TAGS.has(tag)) {
      return `<${tag} />`;
    }

    if (tag === 'a') {
      const safeHref = extractHref(rawAttrs);
      if (!safeHref) {
        return '<a>';
      }
      return `<a href="${escapeAttr(safeHref)}" target="_blank" rel="noopener noreferrer">`;
    }

    return `<${tag}>`;
  });
}
