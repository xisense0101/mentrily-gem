import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ExamPromptContent } from './ExamPromptContent';

describe('ExamPromptContent', () => {
  it('renders authored markdown-like prompts without exposing formatting markers', () => {
    const html = renderToStaticMarkup(
      <ExamPromptContent prompt={'Explain `idempotency`.\n\n### Example\n- Input: `9 2 7`\n- **Output:** `0 1`'} />,
    );

    expect(html).toContain('<h3');
    expect(html).toContain('<ul');
    expect(html).toContain('<code');
    expect(html).toContain('<strong');
    expect(html).not.toContain('### Example');
    expect(html).not.toContain('`idempotency`');
  });

  it('keeps prompt text escaped instead of accepting authored HTML', () => {
    const html = renderToStaticMarkup(<ExamPromptContent prompt={'<script>alert("x")</script>'} />);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
});
