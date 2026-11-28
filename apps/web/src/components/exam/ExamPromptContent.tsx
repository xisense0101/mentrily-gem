import type { ReactNode } from 'react';

function renderInline(text: string): ReactNode[] {
  return text
    .split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, index) => {
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={`${part}-${index}`}
            className="rounded-md border border-border bg-surface-muted px-1.5 py-0.5 font-mono text-[0.88em] font-semibold text-primary"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={`${part}-${index}`} className="font-black text-foreground">{part.slice(2, -2)}</strong>;
      }
      return part;
    });
}

export function ExamPromptContent({ prompt }: { prompt: string }) {
  const lines = prompt.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`list-${blocks.length}`} className="space-y-2 rounded-xl border border-border/70 bg-surface-muted/45 px-4 py-3">
        {listItems.map((item, index) => (
          <li key={`${item}-${index}`} className="flex gap-2.5 leading-relaxed text-foreground/90">
            <span aria-hidden="true" className="mt-[0.65em] size-1.5 shrink-0 rounded-full bg-primary" />
            <span>{renderInline(item)}</span>
          </li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (line.startsWith('- ')) {
      listItems.push(line.slice(2));
      return;
    }

    flushList();
    if (!line) return;

    if (line.startsWith('### ')) {
      blocks.push(
        <h3 key={`h3-${blocks.length}`} className="pt-2 font-display text-sm font-black text-foreground">
          {renderInline(line.slice(4))}
        </h3>,
      );
      return;
    }
    if (line.startsWith('## ')) {
      blocks.push(
        <h2 key={`h2-${blocks.length}`} className="pt-2 font-display text-base font-black text-foreground">
          {renderInline(line.slice(3))}
        </h2>,
      );
      return;
    }

    blocks.push(
      <p key={`p-${blocks.length}`} className="text-pretty leading-[1.75] text-foreground/90">
        {renderInline(line)}
      </p>,
    );
  });
  flushList();

  return <div className="space-y-3.5">{blocks}</div>;
}
