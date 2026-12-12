// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import { Columns, Plus, Rows, Trash2 } from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';

interface TableControlsProps {
  editor: Editor;
}

export function TableControls({ editor }: TableControlsProps) {
  const [isInTable, setIsInTable] = React.useState(false);
  const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null);

  React.useEffect(() => {
    const update = () => {
      const active = editor.isActive('table');
      setIsInTable(active);

      if (active) {
        try {
          const { from } = editor.state.selection;
          const coords = editor.view.coordsAtPos(from);
          setPos({
            top: coords.top - 36,
            left: coords.left,
          });
        } catch {
          setPos(null);
        }
      } else {
        setPos(null);
      }
    };

    editor.on('selectionUpdate', update);
    editor.on('transaction', update);
    return () => {
      editor.off('selectionUpdate', update);
      editor.off('transaction', update);
    };
  }, [editor]);

  if (!isInTable || !pos) return null;

  return (
    <div
      style={{
        top: `${Math.max(8, pos.top)}px`,
        left: `${Math.max(8, pos.left)}px`,
      }}
      className="fixed z-40 flex items-center gap-1 rounded-md border border-border bg-surface px-1.5 py-1 shadow-lg text-xs"
    >
      <button
        type="button"
        // biome-ignore lint/suspicious/noExplicitAny: table extension commands
        onClick={() => (editor.chain().focus() as any).addColumnAfter().run()}
        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-text-secondary hover:bg-hover hover:text-text-primary"
        title={t('tableControls.add_column_after')}
      >
        <Columns className="h-3 w-3" />
        <Plus className="h-2.5 w-2.5" />
      </button>

      <button
        type="button"
        // biome-ignore lint/suspicious/noExplicitAny: table extension commands
        onClick={() => (editor.chain().focus() as any).addRowAfter().run()}
        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-text-secondary hover:bg-hover hover:text-text-primary"
        title={t('tableControls.add_row_after')}
      >
        <Rows className="h-3 w-3" />
        <Plus className="h-2.5 w-2.5" />
      </button>

      <span className="text-border">|</span>

      <button
        type="button"
        // biome-ignore lint/suspicious/noExplicitAny: table extension commands
        onClick={() => (editor.chain().focus() as any).deleteColumn().run()}
        className="rounded px-1.5 py-0.5 text-text-secondary hover:bg-hover hover:text-danger"
        title={t('tableControls.delete_column')}
      >
        {t('tableControls.del_col')}
      </button>

      <button
        type="button"
        // biome-ignore lint/suspicious/noExplicitAny: table extension commands
        onClick={() => (editor.chain().focus() as any).deleteRow().run()}
        className="rounded px-1.5 py-0.5 text-text-secondary hover:bg-hover hover:text-danger"
        title={t('tableControls.delete_row')}
      >
        {t('tableControls.del_row')}
      </button>

      <button
        type="button"
        // biome-ignore lint/suspicious/noExplicitAny: table extension commands
        onClick={() => (editor.chain().focus() as any).deleteTable().run()}
        className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-danger hover:bg-danger/10"
        title={t('tableControls.delete_table')}
      >
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );
}
