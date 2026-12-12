// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type DocNode, extractLinks, linkSignature } from '@notebarn/core';
import { Extension } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import { useEditor } from '@tiptap/react';
import * as React from 'react';
import { redo, undo, ySyncPlugin, ySyncPluginKey, yUndoPlugin } from 'y-prosemirror';
import * as Y from 'yjs';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { pageDocumentStore } from '../../lib/yjsDocumentStore';
import { createStarterKit } from './nodeExtensions';
import { useYjsDocument } from './useYjsDocument';

interface UseBlockEditorOptions {
  pageId: string;
  workspaceId: string;
  isLocked?: boolean;
  onReady?: () => void;
  additionalExtensions?: unknown[];
}

export function useBlockEditor({
  pageId,
  workspaceId,
  isLocked = false,
  onReady,
  additionalExtensions = [],
}: UseBlockEditorOptions) {
  // Synchronous Y.Doc creation so ySyncPlugin is always present during editor schema initialization
  const [yDoc] = React.useState(() => new Y.Doc());
  const editorRef = React.useRef<ReturnType<typeof useEditor> | null>(null);
  const lastLinkSignature = React.useRef<string | null>(null);

  // Re-index this page's links when they change. Skipped when nothing relevant changed, so
  // ordinary typing never reaches the database for link bookkeeping.
  const syncLinks = React.useCallback(() => {
    const current = editorRef.current;
    if (!current || current.isDestroyed) return;
    const links = extractLinks(current.getJSON() as DocNode);
    const signature = linkSignature(links);
    if (signature === lastLinkSignature.current) return;
    lastLinkSignature.current = signature;
    ipc.syncPageLinks({ workspaceId, pageId, links }).catch((err) => {
      lastLinkSignature.current = null;
      console.error('Failed to index page links:', err);
    });
  }, [workspaceId, pageId]);

  const store = React.useMemo(() => pageDocumentStore(workspaceId, pageId), [workspaceId, pageId]);
  const { isLoaded } = useYjsDocument({
    store,
    yDoc,
    getPlainText: () => editorRef.current?.getText() ?? '',
    onLoaded: onReady,
    onSaved: syncLinks,
    onUnload: syncLinks,
  });

  // Construct Yjs Tiptap Extension with y-prosemirror
  const extensions = React.useMemo(() => {
    const fragment = yDoc.getXmlFragment('prosemirror');

    // One undo history per page, kept for the life of the page's document. It records the
    // editor's own edits, identified by the sync plugin's origin. y-prosemirror's own manager
    // does not survive here for two reasons: it is destroyed whenever the editor's plugin views
    // are rebuilt (Tiptap does this when an editor is unmounted and mounted again, as React's
    // development mode does), and it skips transactions flagged `addToHistory: false`. So the
    // manager is made here, ignores that flag, and cannot be destroyed from outside.
    const undoManager = new Y.UndoManager(fragment, {
      trackedOrigins: new Set([ySyncPluginKey]),
      captureTransaction: () => true,
    });
    undoManager.destroy = () => undefined;

    const YjsBinding = Extension.create({
      name: 'yjs-binding',
      addKeyboardShortcuts() {
        return {
          'Mod-z': () => undo(this.editor.state),
          'Mod-y': () => redo(this.editor.state),
          'Shift-Mod-z': () => redo(this.editor.state),
        };
      },
      addProseMirrorPlugins() {
        return [ySyncPlugin(fragment), yUndoPlugin({ undoManager })];
      },
    });

    return [
      createStarterKit(),
      Placeholder.configure({
        placeholder: ({ node }) => {
          if (node.type.name === 'heading') {
            return t('useBlockEditor.heading', { level: node.attrs.level });
          }
          if (node.type.name === 'paragraph') {
            return t('useBlockEditor.type_for_commands');
          }
          return '';
        },
      }),
      YjsBinding,
      // biome-ignore lint/suspicious/noExplicitAny: extensions array for Tiptap
      ...(additionalExtensions as any[]),
    ];
  }, [yDoc, additionalExtensions]);

  const editor = useEditor(
    {
      extensions,
      editable: !isLocked,
      editorProps: {
        attributes: {
          class: 'focus:outline-none min-h-[300px]',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': t('useBlockEditor.page_content'),
        },
      },
    },
    [pageId],
  );

  React.useEffect(() => {
    if (editor && !editor.isDestroyed && editor.isEditable !== !isLocked) {
      editor.setEditable(!isLocked);
    }
  }, [editor, isLocked]);

  React.useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Index links once a page opens so pages written before the index existed are picked up.
  React.useEffect(() => {
    if (editor && isLoaded) syncLinks();
  }, [editor, isLoaded, syncLinks]);

  return {
    editor,
    isLoaded,
    yDoc,
    undo: () => {
      if (editor) undo(editor.state);
    },
    redo: () => {
      if (editor) redo(editor.state);
    },
  };
}
