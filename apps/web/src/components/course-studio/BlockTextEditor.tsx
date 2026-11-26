'use client';

import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { LessonContentDraft } from '@mentrily/contracts';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { toast } from 'sonner';
import { authorizedApiFetch } from '@/lib/supabase/browser';

export interface BlockTextEditorProps {
  html: string;
  onChange: (nextHtml: string) => void;
  lessonTitle?: string;
  courseTitle?: string;
}

export function BlockTextEditor({
  html,
  onChange,
  lessonTitle = '',
  courseTitle = '',
}: BlockTextEditorProps) {
  const lastHtmlRef = useRef(html);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthesizeError, setSynthesizeError] = useState<string | null>(null);

  const editor = useEditor({
    extensions: [StarterKit],
    content: html || '<p></p>',
    immediatelyRender: false,
    editorProps: {
      attributes: {
        'aria-label': 'Lesson text editor',
        class:
          'min-h-[120px] px-3.5 py-3 text-sm leading-relaxed text-foreground outline-none [&_code]:rounded [&_code]:bg-accent-lavender/60 [&_code]:px-1 [&_h2]:mt-2 [&_h2]:mb-1 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-bold [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-5',
      },
    },
    onUpdate: ({ editor: instance }) => {
      const nextHtml = instance.getHTML();
      if (nextHtml !== lastHtmlRef.current) {
        lastHtmlRef.current = nextHtml;
        onChangeRef.current(nextHtml);
      }
    },
    onBlur: ({ editor: instance }) => {
      const nextHtml = instance.getHTML();
      if (nextHtml !== lastHtmlRef.current) {
        lastHtmlRef.current = nextHtml;
        onChangeRef.current(nextHtml);
      }
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (html !== lastHtmlRef.current && editor.getHTML() !== html) {
      lastHtmlRef.current = html;
      editor.commands.setContent(html || '<p></p>', { emitUpdate: false });
    }
  }, [editor, html]);

  const handleSynthesize = async () => {
    if (!editor || synthesizing) return;
    setSynthesizing(true);
    setSynthesizeError(null);

    const plainContext = editor.getText().trim();
    const safeTopic = lessonTitle.trim().slice(0, 240);
    const safeCourse = courseTitle.trim().slice(0, 160);
    const topic = safeTopic.length >= 2 ? safeTopic : 'Interactive Lesson';
    const moduleTitle = safeCourse.length >= 2 ? safeCourse : 'Curriculum Lesson';
    const summaryCandidate = plainContext || safeTopic || 'Hands-on lesson narrative and key takeaways';
    const moduleSummary =
      summaryCandidate.trim().length >= 2
        ? summaryCandidate.trim().slice(0, 600)
        : 'Hands-on lesson narrative and key takeaways';

    try {
      const response = await authorizedApiFetch('/v1/ai/course-lesson', {
        method: 'POST',
        body: JSON.stringify({
          topic,
          category: 'software',
          moduleTitle,
          moduleSummary,
        }),
      });
      if (!response.ok) {
        throw new Error(`AI synthesis returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        engine?: string;
        lesson?: Partial<LessonContentDraft>;
      };
      const synthesizedHtml = typeof data.lesson?.html === 'string' ? data.lesson.html.trim() : '';
      if (!synthesizedHtml) {
        throw new Error('AI service returned an empty lesson draft.');
      }

      lastHtmlRef.current = synthesizedHtml;
      editor.commands.setContent(synthesizedHtml, { emitUpdate: false });
      onChangeRef.current(synthesizedHtml);
      toast.success('Lesson text synthesized.');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'AI lesson synthesis is unavailable right now.';
      setSynthesizeError(message);
      toast.error(message);
    } finally {
      setSynthesizing(false);
    }
  };

  if (!editor) {
    return (
      <div className="min-h-[140px] rounded-xl border border-border bg-background p-3 text-xs text-muted-ink">
        Loading rich text editor…
      </div>
    );
  }

  const buttonClass = (active: boolean) =>
    `min-h-7 rounded-md px-2 text-xs font-bold transition ${
      active
        ? 'bg-primary text-primary-foreground'
        : 'text-muted-ink hover:bg-surface-muted hover:text-foreground'
    }`;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      <div
        role="toolbar"
        aria-label="Text formatting"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-muted/60 px-2 py-1.5"
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            aria-label="Heading 2"
            aria-pressed={editor.isActive('heading', { level: 2 })}
            className={buttonClass(editor.isActive('heading', { level: 2 }))}
          >
            H2
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            aria-label="Bold"
            aria-pressed={editor.isActive('bold')}
            className={buttonClass(editor.isActive('bold'))}
          >
            B
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            aria-label="Italic"
            aria-pressed={editor.isActive('italic')}
            className={buttonClass(editor.isActive('italic'))}
          >
            <span className="italic">I</span>
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            aria-label="Strikethrough"
            aria-pressed={editor.isActive('strike')}
            className={buttonClass(editor.isActive('strike'))}
          >
            <span className="line-through">S</span>
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            aria-label="Bullet list"
            aria-pressed={editor.isActive('bulletList')}
            className={buttonClass(editor.isActive('bulletList'))}
          >
            Bullet List
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            aria-label="Inline code"
            aria-pressed={editor.isActive('code')}
            className={buttonClass(editor.isActive('code'))}
          >
            Code
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleSynthesize()}
          disabled={synthesizing}
          aria-label="Synthesize lesson text with AI"
          className="inline-flex min-h-7 items-center gap-1 rounded-md border border-primary/30 bg-accent-lavender px-2.5 text-xs font-bold text-primary transition hover:bg-accent-lavender/80 disabled:opacity-50"
        >
          <SparkleIcon weight="duotone" className="size-3.5" />
          {synthesizing ? 'Synthesizing…' : 'Synthesize'}
        </button>
      </div>
      {synthesizeError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700"
        >
          <span>{synthesizeError}</span>
          <button
            type="button"
            onClick={() => setSynthesizeError(null)}
            className="text-[11px] font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
