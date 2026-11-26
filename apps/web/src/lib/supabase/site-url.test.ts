import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { parseTrustedSiteUrl } from './site-url';

describe('parseTrustedSiteUrl', () => {
  it('accepts https origins and dev localhost while blocking untrusted paths/http', () => {
    expect(parseTrustedSiteUrl('https://app.mentrily.com', 'production')).toBe('https://app.mentrily.com');
    expect(parseTrustedSiteUrl('http://localhost:3000', 'development')).toBe('http://localhost:3000');
    expect(parseTrustedSiteUrl('http://evil.example.com', 'production')).toBeNull();
    expect(parseTrustedSiteUrl('https://user:pass@app.mentrily.com', 'production')).toBeNull();
    expect(parseTrustedSiteUrl(undefined, 'production')).toBeNull();
  });
});
