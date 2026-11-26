import { describe, expect, it } from 'vitest';
import { sanitizeLessonHtml } from './sanitize-lesson-html';

describe('sanitizeLessonHtml', () => {
  it('preserves safe TipTap semantic formatting and safe https links', () => {
    const input =
      '<h2>Heading</h2><p>Hello <strong>bold</strong> <em>italic</em> <s>strike</s> <code>x=1</code></p><ul><li>Item 1</li></ul><pre><code>print(1)</code></pre><a href="https://mentrily.com/docs" onclick="alert(1)">Docs</a>';
    const output = sanitizeLessonHtml(input);
    expect(output).toContain('<h2>Heading</h2>');
    expect(output).toContain('<strong>bold</strong>');
    expect(output).toContain('<em>italic</em>');
    expect(output).toContain('<s>strike</s>');
    expect(output).toContain('<ul><li>Item 1</li></ul>');
    expect(output).toContain('<pre><code>print(1)</code></pre>');
    expect(output).toContain('<a href="https://mentrily.com/docs" target="_blank" rel="noopener noreferrer">Docs</a>');
    expect(output).not.toContain('onclick');
  });

  it('strips script tags, event handlers, and javascript: links', () => {
    const input =
      '<p onmouseover="evil()">Safe</p><script>alert(1)</script><img src=x onerror="evil()"><a href="javascript:alert(1)">Bad</a><iframe src="https://evil.test"></iframe>';
    const output = sanitizeLessonHtml(input);
    expect(output).toContain('<p>Safe</p>');
    expect(output).not.toContain('<script');
    expect(output).not.toContain('alert(1)');
    expect(output).not.toContain('onmouseover');
    expect(output).not.toContain('onerror');
    expect(output).not.toContain('javascript:');
    expect(output).not.toContain('<iframe');
  });
});
