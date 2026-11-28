'use client';

import { loader } from '@monaco-editor/react';
import dynamic from 'next/dynamic';
import { useEffect } from 'react';

function MonacoEditorSkeleton() {
  const lines = ['w-40', 'w-64', 'w-52', 'w-72', 'w-32', 'w-56'];

  return (
    <div
      role="status"
      aria-label="Preparing Monaco code editor"
      className="absolute inset-0 overflow-hidden bg-white"
    >
      <div className="flex h-full min-h-[200px] animate-pulse pt-3" aria-hidden="true">
        <div className="w-12 shrink-0 border-r border-[#ececf0] pr-3 text-right font-mono text-xs leading-[21px] text-[#9aa0aa]/45">
          {lines.map((_, index) => <div key={index}>{index + 1}</div>)}
        </div>
        <div className="flex-1 space-y-[9px] px-4 pt-1">
          {lines.map((width, index) => (
            <div
              key={width}
              className={`h-2.5 rounded-full ${width} max-w-[78%] ${index === 1 || index === 4 ? 'bg-primary/9' : 'bg-foreground/[0.07]'}`}
            />
          ))}
        </div>
      </div>
      <span className="sr-only">Preparing the code editor</span>
    </div>
  );
}

const DynamicMonacoEditor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: MonacoEditorSkeleton,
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
  useEffect(() => {
    // Start Monaco's worker/runtime download as soon as the workspace mounts.
    // The editor-shaped fallback keeps the layout stable while it initializes.
    void loader.init();
  }, []);

  return (
    <div
      aria-label={ariaLabel}
      className={`relative h-full min-h-[200px] w-full overflow-hidden bg-white ${className}`}
    >
      <DynamicMonacoEditor
        height={height}
        loading={<MonacoEditorSkeleton />}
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
