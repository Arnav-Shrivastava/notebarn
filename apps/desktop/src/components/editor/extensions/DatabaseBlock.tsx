// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Database } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { useEditorHost } from '../EditorHostContext';

// Loaded on demand: the database view contains a block editor of its own (for row pages), so
// importing it here directly would make the editor and the database view depend on each other.
const DatabaseView = React.lazy(() =>
  import('../../database/DatabaseView').then((m) => ({ default: m.DatabaseView })),
);

const FRAME = 'my-3 overflow-hidden rounded-[var(--r-md)] border border-[var(--border)]';

function message(error: unknown): string {
  return error instanceof Error ? error.message : t('databaseBlock.something_went_wrong_try_again');
}

function LinkedChooser({
  workspaceId,
  onChoose,
  onRemove,
}: {
  workspaceId: string;
  onChoose: (databaseId: string, viewId: string) => void;
  onRemove: () => void;
}) {
  const [databases, setDatabases] = React.useState<Database[] | null>(null);
  const [selected, setSelected] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    ipc
      .listDatabases(workspaceId)
      .then(setDatabases)
      .catch((e) => setError(message(e)));
  }, [workspaceId]);

  const link = async () => {
    try {
      const view = await ipc.createView({
        databaseId: selected,
        name: t('databaseBlock.linked_view'),
        viewType: 'table',
      });
      onChoose(selected, view.id);
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <div className={`${FRAME} p-4`} data-testid="database-linked-chooser">
      <p className="mb-2 text-[14px] font-medium">
        {t('databaseBlock.show_part_of_a_database_here')}
      </p>
      {databases && databases.length === 0 ? (
        <p className="text-[13px] text-[var(--text-secondary)]">
          {t('databaseBlock.there_are_no_databases_yet_create')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('databaseBlock.database_to_link')}
            className="h-8 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px]"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">{t('databaseBlock.choose_a_database')}</option>
            {(databases ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <Button size="sm" variant="primary" disabled={!selected} onClick={() => void link()}>
            {t('databaseBlock.link_database')}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      <Button size="sm" variant="ghost" className="mt-2" onClick={onRemove}>
        {t('databaseBlock.remove_block')}
      </Button>
    </div>
  );
}

function DatabaseBlockView({ node, updateAttributes, deleteNode }: NodeViewProps) {
  const host = useEditorHost();
  const databaseId = node.attrs.databaseId as string | null;
  const viewId = node.attrs.viewId as string | null;
  const mode = node.attrs.mode as 'inline' | 'linked';
  const [error, setError] = React.useState<string | null>(null);
  const creating = React.useRef(false);

  // An inline database is created the first time its block appears.
  React.useEffect(() => {
    if (databaseId || mode !== 'inline' || creating.current) return;
    creating.current = true;
    ipc
      .createDatabase({ workspaceId: host.workspaceId, name: t('databaseBlock.untitled_database') })
      .then((created) => updateAttributes({ databaseId: created.id }))
      .catch((e) => setError(message(e)));
  }, [databaseId, mode, host.workspaceId, updateAttributes]);

  if (!databaseId) {
    return (
      <NodeViewWrapper data-testid="database-block" contentEditable={false}>
        {mode === 'linked' ? (
          <LinkedChooser
            workspaceId={host.workspaceId}
            onChoose={(id, view) => updateAttributes({ databaseId: id, viewId: view })}
            onRemove={deleteNode}
          />
        ) : (
          <div className={`${FRAME} p-4 text-[13px] text-[var(--text-secondary)]`}>
            {error ?? t('databaseBlock.creating_the_database')}
          </div>
        )}
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper data-testid="database-block" contentEditable={false}>
      <div className={`${FRAME} h-[460px]`}>
        <React.Suspense
          fallback={<p className="p-4 text-[13px]">{t('databaseBlock.loading_database')}</p>}
        >
          <DatabaseView
            databaseId={databaseId}
            workspaceId={host.workspaceId}
            fixedViewId={viewId ?? undefined}
            embedded
            onOpenPdf={host.onOpenPdf}
            onOpenItem={host.onOpenItem}
            onOpenPage={host.onOpenPage}
          />
        </React.Suspense>
      </div>
    </NodeViewWrapper>
  );
}

/**
 * A database inside a page: either a new database owned by the page ("inline") or a filtered,
 * sorted view of an existing database ("linked"). Removing the block never deletes the data.
 */
export const DatabaseBlock = Node.create({
  name: 'databaseBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      databaseId: { default: null },
      viewId: { default: null },
      mode: { default: 'inline' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="database-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'database-block' })];
  },

  renderText() {
    return '[Database]';
  },

  addNodeView() {
    // The block has its own controls, so the editor must leave every event inside it alone.
    return ReactNodeViewRenderer(DatabaseBlockView, { stopEvent: () => true });
  },
});
