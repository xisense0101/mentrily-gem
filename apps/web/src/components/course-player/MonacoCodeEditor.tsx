'use client';

import dynamic from 'next/dynamic';

const DynamicMonacoEditor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      aria-label="Loading code editor"
      className="flex h-full min-h-[220px] w-full items-center justify-center rounded-xl border border-border bg-surface-muted/40 p-6 text-xs font-semibold text-muted-ink"
    >
      Loading code editor…
    </div>
  ),
});

const LANGUAGE_MAP: Record<string, string> = {
  python: 'python',
  javascript: 'javascript',
  js: 'javascript',
  typescript: 'typescript',
  ts: 'typescript',
  go: 'go',
  rust: 'rust',
  java: 'java',
  cpp: 'cpp',
  c: 'c',
  sql_sqlite: 'sql',
  sql_postgres: 'sql',
  sql: 'sql',
  bash: 'shell',
  shell: 'shell',
  html: 'html',
  css: 'css',
  json: 'json',
};

export function resolveMonacoLanguage(language: string): string {
  const normalized = language.trim().toLowerCase();
  return LANGUAGE_MAP[normalized] ?? 'plaintext';
}

export interface MonacoCodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language: string;
  readOnly?: boolean;
  height?: string | number;
  ariaLabel?: string;
  className?: string;
}

export function MonacoCodeEditor({
  value,
  onChange,
  language,
  readOnly = false,
  height = '100%',
  ariaLabel = 'Code editor',
  className = '',
}: MonacoCodeEditorProps) {
  return (
    <div
      aria-label={ariaLabel}
      className={`relative min-h-[200px] w-full overflow-hidden bg-white ${className}`}
    >
      <DynamicMonacoEditor
        height={height}
        language={resolveMonacoLanguage(language)}
        value={value}
        theme="vs"
        onChange={(nextValue) => {
          if (!readOnly && onChange) {
            onChange(nextValue ?? '');
          }
        }}
        options={{
          readOnly,
          minimap: { enabled: false },
          lineNumbers: 'on',
          tabSize: 2,
          insertSpaces: true,
          automaticLayout: true,
          scrollBeyondLastLine: false,
          fontSize: 13,
          lineHeight: 21,
          padding: { top: 12, bottom: 12 },
          renderLineHighlight: readOnly ? 'none' : 'line',
          wordWrap: 'on',
          ariaLabel,
        }}
      />
    </div>
  );
}
