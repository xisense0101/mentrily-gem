'use client';

import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

export interface BlockTextEditorProps {
  html: string;
  onChange: (nextHtml: string) => void;
}

export function BlockTextEditor({ html, onChange }: BlockTextEditorProps) {
  const lastHtmlRef = useRef(html);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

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
        className="flex flex-wrap items-center gap-1 border-b border-border bg-surface-muted/60 px-2 py-1.5"
      >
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
      <EditorContent editor={editor} />
    </div>
  );
}
