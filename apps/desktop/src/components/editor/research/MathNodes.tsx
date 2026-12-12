// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { InputRule, mergeAttributes, Node } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Check, Copy } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../../lib/i18n';
import { richText } from '../../../lib/richText';
import { focusAfterNode } from './focusAfter';
import { renderMath, useKatexReady } from './katexRender';
import { parseMathSource, useResearchIndex } from './researchIndex';

// Newly inserted empty math nodes open their editor straight away; nodes loaded from a saved
// document never do.
const AUTO_EDIT_WINDOW_MS = 1500;
let lastMathInsertedAt = 0;

export function markMathInserted(): void {
  lastMathInsertedAt = Date.now();
}

function shouldAutoEdit(latex: string, editable: boolean): boolean {
  return editable && latex === '' && Date.now() - lastMathInsertedAt < AUTO_EDIT_WINDOW_MS;
}

interface MathEditorPopoverProps {
  anchor: HTMLElement;
  latex: string;
  displayMode: boolean;
  numbered?: boolean;
  onChange: (latex: string) => void;
  onToggleNumbered?: (numbered: boolean) => void;
  onClose: () => void;
}

function MathEditorPopover({
  anchor,
  latex,
  displayMode,
  numbered,
  onChange,
  onToggleNumbered,
  onClose,
}: MathEditorPopoverProps) {
  const ready = useKatexReady();
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const areaRef = React.useRef<HTMLTextAreaElement>(null);

  React.useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    setPosition({
      top: Math.min(rect.bottom + 6, window.innerHeight - 300),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 420)),
    });
  }, [anchor]);

  React.useEffect(() => {
    areaRef.current?.focus();
  }, []);

  const { tex } = parseMathSource(latex);
  const preview = ready && tex ? renderMath(tex, displayMode) : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(latex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      areaRef.current?.select();
    }
  };

  if (!position) return null;

  return createPortal(
    <div
      role="dialog"
      aria-label={displayMode ? t('mathNodes.edit_equation') : t('mathNodes.edit_inline_math')}
      data-testid="math-editor"
      style={{ top: position.top, left: position.left }}
      className="fixed z-50 w-[400px] space-y-2 rounded-lg border border-border bg-surface p-3 text-xs shadow-xl"
    >
      <textarea
        ref={areaRef}
        data-testid="math-source"
        value={latex}
        rows={displayMode ? 3 : 2}
        spellCheck={false}
        aria-label={t('mathNodes.latex_source')}
        placeholder={displayMode ? t('mathNodes.e_mc_2_label_eq_energy') : 'x^2 + y^2'}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault();
            onClose();
          }
        }}
        className="w-full resize-none rounded border border-border bg-page px-2 py-1.5 font-mono text-[12px] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
      />
      <div
        data-testid="math-preview"
        aria-live="polite"
        className="min-h-[2.5rem] overflow-x-auto rounded border border-dashed border-border bg-page px-2 py-2"
      >
        {!tex && <span className="text-text-tertiary">{t('mathNodes.preview_appears_here')}</span>}
        {tex && !ready && (
          <span className="text-text-tertiary">{t('mathNodes.loading_renderer')}</span>
        )}
        {preview?.ok && (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: KaTeX output with trust disabled
          <span dangerouslySetInnerHTML={{ __html: preview.html }} />
        )}
        {preview && !preview.ok && (
          <span data-testid="math-error" className="text-danger">
            {preview.error}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="math-copy"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 hover:bg-hover"
        >
          {copied ? (
            <Check className="h-3 w-3" aria-hidden />
          ) : (
            <Copy className="h-3 w-3" aria-hidden />
          )}
          {copied ? t('mathNodes.copied') : t('mathNodes.copy_latex')}
        </button>
        {onToggleNumbered && (
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="math-numbered"
              checked={Boolean(numbered)}
              onChange={(e) => onToggleNumbered(e.target.checked)}
            />
            {t('mathNodes.number_this_equation')}
          </label>
        )}
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded bg-accent px-2.5 py-1 font-medium text-[var(--text-on-accent)] hover:opacity-90"
        >
          {t('mathNodes.done')}
        </button>
      </div>
      {displayMode && (
        <p className="text-text-tertiary">
          {richText(t('mathNodes.add'), {
            code: <code className="font-mono">\label{'{eq:name}'}</code>,
          })}
        </p>
      )}
    </div>,
    document.body,
  );
}

function RenderedMath({ latex, displayMode }: { latex: string; displayMode: boolean }) {
  const ready = useKatexReady();
  const { tex } = parseMathSource(latex);
  if (!tex) return <span className="text-text-tertiary">{t('mathNodes.empty_equation')}</span>;
  if (!ready) return <code className="font-mono text-[0.9em]">{tex}</code>;
  const result = renderMath(tex, displayMode);
  if (!result.ok) {
    return (
      <span
        data-testid="math-render-error"
        title={result.error}
        className="rounded bg-danger/10 px-1 font-mono text-[0.9em] text-danger"
      >
        {tex}
      </span>
    );
  }
  // biome-ignore lint/security/noDangerouslySetInnerHtml: KaTeX output with trust disabled
  return <span dangerouslySetInnerHTML={{ __html: result.html }} />;
}

function MathInlineView({ node, editor, updateAttributes, deleteNode, getPos }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '');
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [editing, setEditing] = React.useState(() => shouldAutoEdit(latex, editor.isEditable));

  const close = () => {
    setEditing(false);
    if (!String(node.attrs.latex ?? '').trim()) {
      deleteNode();
      return;
    }
    focusAfterNode(editor, getPos(), node.nodeSize);
  };

  return (
    <NodeViewWrapper as="span" className="math-inline">
      <span
        ref={setAnchor}
        role="button"
        tabIndex={0}
        data-testid="math-inline"
        aria-label={t('mathNodes.math_press_enter_to_edit', { latex })}
        onClick={() => editor.isEditable && setEditing(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && editor.isEditable) {
            e.preventDefault();
            setEditing(true);
          }
        }}
        className="cursor-pointer rounded px-0.5 hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <RenderedMath latex={latex} displayMode={false} />
      </span>
      {editing && anchor && (
        <MathEditorPopover
          anchor={anchor}
          latex={latex}
          displayMode={false}
          onChange={(value) => updateAttributes({ latex: value })}
          onClose={close}
        />
      )}
    </NodeViewWrapper>
  );
}

function MathBlockView({ node, editor, updateAttributes, deleteNode, getPos }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '');
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const index = useResearchIndex(editor);
  const [editing, setEditing] = React.useState(() => shouldAutoEdit(latex, editor.isEditable));
  const pos = getPos();
  const number = pos === undefined ? undefined : index.numbersByPos.get(pos);

  const close = () => {
    setEditing(false);
    if (!String(node.attrs.latex ?? '').trim()) {
      deleteNode();
      return;
    }
    focusAfterNode(editor, pos, node.nodeSize);
  };

  return (
    <NodeViewWrapper
      data-testid="math-block"
      className="math-block my-3 flex items-center justify-center gap-4"
    >
      <div
        ref={setAnchor}
        role="button"
        tabIndex={0}
        aria-label={t('mathNodes.equation_press_enter_to_edit', { latex })}
        onClick={() => editor.isEditable && setEditing(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && editor.isEditable) {
            e.preventDefault();
            setEditing(true);
          }
        }}
        className="min-w-0 flex-1 cursor-pointer overflow-x-auto rounded py-1 text-center hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <RenderedMath latex={latex} displayMode />
      </div>
      {number !== undefined && (
        <span data-testid="equation-number" className="shrink-0 text-text-secondary">
          ({number})
        </span>
      )}
      {editing && anchor && (
        <MathEditorPopover
          anchor={anchor}
          latex={latex}
          displayMode
          numbered={Boolean(node.attrs.numbered)}
          onChange={(value) => updateAttributes({ latex: value })}
          onToggleNumbered={(value) => updateAttributes({ numbered: value })}
          onClose={close}
        />
      )}
    </NodeViewWrapper>
  );
}

const INLINE_MATH_PATTERN = /(?:^|[\s(])\$([^\s$](?:[^$\n]*[^\s$])?)\$$/;
const DISPLAY_MATH_PATTERN = /^\$\$([^$\n]+)\$\$$/;
const EMPTY_DISPLAY_PATTERN = /^\$\$\s$/;

export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-latex') ?? '',
        renderHTML: (attrs) => ({ 'data-latex': attrs.latex }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="math-inline"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-type': 'math-inline' }),
      `$${node.attrs.latex}$`,
    ];
  },

  renderText({ node }) {
    return `$${node.attrs.latex}$`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathInlineView, { as: 'span' });
  },

  addInputRules() {
    const type = this.type;
    return [
      new InputRule({
        find: INLINE_MATH_PATTERN,
        handler: ({ state, range, match }) => {
          const latex = match[1] ?? '';
          const lead = match[0].length - (latex.length + 2);
          const start = range.from + lead;
          state.tr.replaceWith(start, range.to, type.create({ latex }));
        },
      }),
    ];
  },
});

export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-latex') ?? '',
        renderHTML: (attrs) => ({ 'data-latex': attrs.latex }),
      },
      numbered: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-numbered') === 'true',
        renderHTML: (attrs) => (attrs.numbered ? { 'data-numbered': 'true' } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'math-block' }),
      `$$${node.attrs.latex}$$`,
    ];
  },

  renderText({ node }) {
    return `$$${node.attrs.latex}$$`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockView);
  },

  addInputRules() {
    const type = this.type;
    const replaceParagraph = (state: EditorState, from: number, latex: string) => {
      const $from = state.doc.resolve(from);
      if ($from.parent.type.name !== 'paragraph' || $from.depth < 1) return false;
      state.tr.replaceWith($from.before(), $from.after(), type.create({ latex }));
      if (latex === '') markMathInserted();
      return true;
    };

    return [
      new InputRule({
        find: DISPLAY_MATH_PATTERN,
        handler: ({ state, range, match }) => {
          const $to = state.doc.resolve(range.to);
          if ($to.parentOffset !== $to.parent.content.size) return null;
          replaceParagraph(state, range.from, (match[1] ?? '').trim());
          return undefined;
        },
      }),
      new InputRule({
        find: EMPTY_DISPLAY_PATTERN,
        handler: ({ state, range }) => {
          const $to = state.doc.resolve(range.to);
          if ($to.parentOffset !== $to.parent.content.size) return null;
          replaceParagraph(state, range.from, '');
          return undefined;
        },
      }),
    ];
  },
});
