import 'server-only';

/** Rejects untrusted Host/Forwarded origins and allows HTTPS (plus HTTP localhost in dev). */
export function parseTrustedSiteUrl(configured?: string, nodeEnv = process.env.NODE_ENV): string | null {
  if (!configured) {
    return nodeEnv === 'production' ? null : 'http://localhost:3000';
  }
  try {
    const parsed = new URL(configured);
    if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
      return null;
    }
    const isLocal = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
    if (parsed.protocol !== 'https:' && !isLocal) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}
