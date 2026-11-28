import { describe, expect, it } from 'vitest';
import { evaluateNotebookSubmission } from './NotebookWorkspace';

describe('evaluateNotebookSubmission', () => {
  it('rejects empty stdout even when exitCode is 0', () => {
    const res = evaluateNotebookSubmission({ verdict: 'ACCEPTED', exitCode: 0, stdout: '   \n' });
    expect(res.passed).toBe(false);
    expect(res.reason).toContain('non-empty');
  });

  it('rejects non-zero exitCode or non-accepted verdict', () => {
    const res = evaluateNotebookSubmission({ verdict: 'RUNTIME_ERROR', exitCode: 1, stdout: '42' });
    expect(res.passed).toBe(false);
  });

  it('accepts non-empty output when exitCode is 0 and no explicit expected output is set', () => {
    const res = evaluateNotebookSubmission({ verdict: 'ACCEPTED', exitCode: 0, stdout: '42\n' });
    expect(res).toEqual({ passed: true });
  });

  it('validates against expected output when provided', () => {
    expect(
      evaluateNotebookSubmission({ verdict: 'ACCEPTED', exitCode: 0, stdout: '42\n' }, '42'),
    ).toEqual({ passed: true });

    const mismatch = evaluateNotebookSubmission({ verdict: 'ACCEPTED', exitCode: 0, stdout: '99' }, '42');
    expect(mismatch.passed).toBe(false);
    expect(mismatch.reason).toContain('Expected output "42"');
  });
});
