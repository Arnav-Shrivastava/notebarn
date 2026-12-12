// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import {
  Bold,
  Code,
  Italic,
  Link,
  RemoveFormatting,
  Sparkles,
  Strikethrough,
  Unlink,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { requestReadingHelp } from '../../ai/reading/readingEvents';
import { useEditorHost } from '../EditorHostContext';
import { WritingMenu } from '../writing/WritingMenu';

interface FloatingToolbarProps {
  editor: Editor;
}

export function FloatingToolbar({ editor }: FloatingToolbarProps) {
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);
  const [showLinkInput, setShowLinkInput] = React.useState(false);
  const [linkUrl, setLinkUrl] = React.useState('');
  const host = useEditorHost();

  // Explains the selected words. The panel shows what will be sent before anything is.
  const explain = React.useCallback(() => {
    const { from, to } = editor.state.selection;
    const selection = editor.state.doc.textBetween(from, to, ' ').trim();
    if (!selection || !host.pageId) return;
    requestReadingHelp({
      mode: 'explain',
      source: { kind: 'editor', pageId: host.pageId },
      selection,
      referenceId: null,
      title: t('reading.this_page'),
    });
  }, [editor, host.pageId]);

  // Ctrl+Shift+E (Cmd+Shift+E) explains the selection, for people who do not use the toolbar.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'e') {
        if (editor.state.selection.empty) return;
        event.preventDefault();
        explain();
      }
    };
    const dom = editor.view.dom;
    dom.addEventListener('keydown', onKeyDown);
    return () => dom.removeEventListener('keydown', onKeyDown);
  }, [editor, explain]);

  React.useEffect(() => {
    const update = () => {
      const { state, view } = editor;
      const { selection } = state;

      if (selection.empty || !view.hasFocus()) {
        setPosition(null);
        setShowLinkInput(false);
        return;
      }

      try {
        const fromCoords = view.coordsAtPos(selection.from);
        const toCoords = view.coordsAtPos(selection.to);
        const top = Math.min(fromCoords.top, toCoords.top) - 44;
        const left = (fromCoords.left + toCoords.left) / 2 - 120;

        setPosition({
          top: Math.max(10, top),
          left: Math.max(10, Math.min(window.innerWidth - 260, left)),
        });
      } catch {
        setPosition(null);
      }
    };

    editor.on('selectionUpdate', update);
    editor.on('transaction', update);
    // Coming back from a dialog restores the selection without a transaction.
    editor.on('focus', update);
    // Hide after the editor loses focus, unless the focus came back (from a dialog, say) or went
    // to the toolbar itself.
    const onBlur = () => {
      setTimeout(() => {
        if (editor.isDestroyed) return;
        if (
          editor.view.hasFocus() ||
          document.activeElement?.closest('.notebarn-floating-toolbar')
        ) {
          return;
        }
        setPosition(null);
      }, 150);
    };
    editor.on('blur', onBlur);

    return () => {
      editor.off('selectionUpdate', update);
      editor.off('transaction', update);
      editor.off('focus', update);
      editor.off('blur', onBlur);
    };
  }, [editor]);

  if (!position) return null;

  const isBold = editor.isActive('bold');
  const isItalic = editor.isActive('italic');
  const isStrike = editor.isActive('strike');
  const isCode = editor.isActive('code');
  const isLink = editor.isActive('link');

  const handleApplyLink = () => {
    if (!linkUrl.trim()) {
      editor.chain().focus().unsetLink().run();
    } else {
      editor.chain().focus().setLink({ href: linkUrl.trim(), target: '_blank' }).run();
    }
    setShowLinkInput(false);
    setLinkUrl('');
  };

  return (
    <div
      style={{
        top: `${position.top}px`,
        left: `${position.left}px`,
      }}
      className="notebarn-floating-toolbar fixed z-50 flex items-center gap-0.5 rounded-lg border border-border bg-surface px-1.5 py-1 shadow-xl text-xs backdrop-blur-md"
    >
      {showLinkInput ? (
        <div className="flex items-center gap-1.5 p-0.5">
          <input
            type="url"
            value={linkUrl}
            placeholder={t('floatingToolbar.paste_url')}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyLink();
              } else if (e.key === 'Escape') {
                setShowLinkInput(false);
              }
            }}
            className="w-44 rounded bg-hover px-2 py-1 text-xs text-text-primary placeholder:text-text-tertiary focus:outline-none"
          />
          <button
            type="button"
            onClick={handleApplyLink}
            className="rounded bg-accent px-2 py-1 text-[11px] font-medium text-[var(--text-on-accent)] hover:bg-accent/90"
          >
            {t('floatingToolbar.save')}
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`rounded p-1.5 transition-colors ${
              isBold
                ? 'bg-accent/15 text-accent font-bold'
                : 'text-text-secondary hover:bg-hover hover:text-text-primary'
            }`}
            title={t('floatingToolbar.bold_ctrl_b')}
            aria-label={t('floatingToolbar.bold')}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`rounded p-1.5 transition-colors ${
              isItalic
                ? 'bg-accent/15 text-accent font-bold'
                : 'text-text-secondary hover:bg-hover hover:text-text-primary'
            }`}
            title={t('floatingToolbar.italic_ctrl_i')}
            aria-label={t('floatingToolbar.italic')}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`rounded p-1.5 transition-colors ${
              isStrike
                ? 'bg-accent/15 text-accent font-bold'
                : 'text-text-secondary hover:bg-hover hover:text-text-primary'
            }`}
            title={t('floatingToolbar.strikethrough')}
            aria-label={t('floatingToolbar.strikethrough')}
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={`rounded p-1.5 transition-colors ${
              isCode
                ? 'bg-accent/15 text-accent font-bold'
                : 'text-text-secondary hover:bg-hover hover:text-text-primary'
            }`}
            title={t('floatingToolbar.code_ctrl_e')}
            aria-label={t('floatingToolbar.code')}
          >
            <Code className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-border" />

          {isLink ? (
            <button
              type="button"
              onClick={() => editor.chain().focus().unsetLink().run()}
              className="rounded p-1.5 text-accent hover:bg-hover hover:text-danger"
              title={t('floatingToolbar.remove_link')}
              aria-label={t('floatingToolbar.remove_link')}
            >
              <Unlink className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const previousUrl = editor.getAttributes('link').href || '';
                setLinkUrl(previousUrl);
                setShowLinkInput(true);
              }}
              className="rounded p-1.5 text-text-secondary hover:bg-hover hover:text-text-primary"
              title={t('floatingToolbar.add_link_ctrl_k')}
              aria-label={t('floatingToolbar.add_link')}
            >
              <Link className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            // Keep the selection and the editor's focus while the button is pressed.
            onMouseDown={(event) => event.preventDefault()}
            onClick={explain}
            className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-text-secondary hover:bg-hover hover:text-text-primary"
            title={t('reading.explain_hint')}
            aria-label={t('reading.explain_menu')}
            aria-keyshortcuts="Control+Shift+E Meta+Shift+E"
            data-testid="editor-explain"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('reading.explain_button')}</span>
          </button>

          <WritingMenu />

          <button
            type="button"
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
            className="rounded p-1.5 text-text-secondary hover:bg-hover hover:text-text-primary"
            title={t('floatingToolbar.clear_formatting')}
            aria-label={t('floatingToolbar.clear_formatting')}
          >
            <RemoveFormatting className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
}
