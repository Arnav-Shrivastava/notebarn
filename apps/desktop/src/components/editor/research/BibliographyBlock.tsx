// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { AlertTriangle } from 'lucide-react';
import * as React from 'react';
import { useCitationSettings, useCitationStyles } from '../../../lib/citationStyle';
import { t } from '../../../lib/i18n';
import { emitTourSignal } from '../../../lib/tour/signals';
import { Runs } from '../../citations/Runs';
import { useEditorHost } from '../EditorHostContext';
import { usePageCitations } from './pageCitations';
import { useResearchIndex } from './researchIndex';

function BibliographyView({ editor }: NodeViewProps) {
  const host = useEditorHost();
  const index = useResearchIndex(editor);
  const { styleId } = useCitationSettings();
  const styles = useCitationStyles();
  const { result, error } = usePageCitations(editor, host.workspaceId);
  const entries = index.citations.length === 0 ? [] : (result?.bibliography ?? []);
  const missing = index.citations.length === 0 ? [] : (result?.missing ?? []);
  const styleTitle = styles.find((s) => s.id === styleId)?.title ?? styleId;
  const listed = entries.length > 0;

  // The first-run tour waits for the list to appear.
  React.useEffect(() => {
    if (listed) emitTourSignal('bibliography-shown');
  }, [listed]);

  return (
    <NodeViewWrapper
      as="section"
      aria-label={t('bibliographyBlock.bibliography')}
      data-testid="bibliography-block"
      data-style={styleId}
      className="bibliography-block my-4 rounded-md border border-border bg-surface/40 p-4 text-sm"
    >
      <div contentEditable={false}>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="m-0 text-base font-semibold">{t('bibliographyBlock.references')}</h2>
          <span className="text-right text-xs text-text-tertiary">{styleTitle}</span>
        </div>
        {error && (
          <p className="text-amber-800 dark:text-amber-300" data-testid="bibliography-error">
            {t('bibliographyBlock.change_the_style_in_settings_under', { error })}
          </p>
        )}
        {index.citations.length === 0 && (
          <p className="text-text-tertiary">
            {t('bibliographyBlock.cite_a_reference_with_and_it')}
          </p>
        )}
        <ol className="m-0 list-none space-y-1.5 p-0">
          {entries.map((entry) => (
            <li
              key={entry.referenceId}
              data-testid="bibliography-entry"
              className={`leading-relaxed ${result?.hangingIndent ? 'pl-6 -indent-6' : ''} ${
                entry.label.length > 0 ? 'flex gap-2' : ''
              }`}
            >
              {entry.label.length > 0 && (
                <span className="shrink-0">
                  <Runs runs={entry.label} />
                </span>
              )}
              <span>
                <Runs runs={entry.runs} />
              </span>
            </li>
          ))}
          {missing.map((id) => (
            <li
              key={id}
              data-testid="bibliography-missing"
              className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t('bibliographyBlock.missing_reference')}{' '}
              {index.citationFallbacks.get(id) || t('bibliographyBlock.unknown_source')}
            </li>
          ))}
        </ol>
      </div>
    </NodeViewWrapper>
  );
}

export const BibliographyBlock = Node.create({
  name: 'bibliographyBlock',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'section[data-type="bibliography-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['section', mergeAttributes(HTMLAttributes, { 'data-type': 'bibliography-block' })];
  },

  renderText() {
    return '[Bibliography]';
  },

  addNodeView() {
    return ReactNodeViewRenderer(BibliographyView);
  },
});
