// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  ExportKind,
  ExportOutcome,
  ManuscriptSection,
  ManuscriptSettings,
  Page,
  PageSize,
} from '@notebarn/core';
import { Button, Checkbox, IconButton } from '@notebarn/ui';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import * as React from 'react';
import { requestChecklist } from '../../lib/checklist';
import { shortLabel } from '../../lib/citationLabel';
import { toCitationSource } from '../../lib/citationSource';
import { setCitationLocale, setCitationStyle, useCitationSettings } from '../../lib/citationStyle';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import {
  exportManuscript,
  mergeSections,
  moveSection,
  newManuscript,
  TEMPLATES,
  type TemplateId,
} from '../../lib/manuscript';
import { CitationStylePicker } from '../citations/CitationStylePicker';
import { errorMessage } from '../integrity/errorMessage';
import { useSectionTexts } from './useSectionTexts';

const FIELD =
  'w-full rounded border border-border bg-[var(--bg-primary)] px-2 py-1 text-xs text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';
const LINK =
  'min-w-0 flex-1 truncate rounded px-1 text-left font-medium hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';
const SECTION = 'space-y-2 border-t border-border pt-3';

const EXPORTS: Array<{
  kind: ExportKind;
  label: 'manuscript.word' | 'manuscript.pdf' | 'manuscript.markdown';
}> = [
  { kind: 'docx', label: 'manuscript.word' },
  { kind: 'pdf', label: 'manuscript.pdf' },
  { kind: 'markdown', label: 'manuscript.markdown' },
];

interface ManuscriptPanelProps {
  page: Page;
  pages: Page[];
  onClose: () => void;
  onShowPage: (pageId: string) => void;
  /** Called after sections were added, so the sidebar shows them. */
  onPagesChanged: () => Promise<void>;
}

/**
 * The manuscript made from a page and its sub-pages: what goes in it and in which order, how long
 * it is, what it cites, and the files it can be written to. Everything stays on this computer.
 */
export function ManuscriptPanel({
  page,
  pages,
  onClose,
  onShowPage,
  onPagesChanged,
}: ManuscriptPanelProps) {
  const { id: pageId, workspaceId } = page;
  const citation = useCitationSettings();
  const [saved, setSaved] = React.useState<ManuscriptSettings | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [outcome, setOutcome] = React.useState<ExportOutcome | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [template, setTemplate] = React.useState<TemplateId>('article');
  const [labels, setLabels] = React.useState<ReadonlyMap<string, string>>(new Map());
  const heading = React.useRef<HTMLHeadingElement>(null);
  // A moved row is put back into the page by the browser, which drops the focus on its button.
  const moved = React.useRef<string | null>(null);

  React.useEffect(() => heading.current?.focus(), []);
  React.useLayoutEffect(() => {
    if (!moved.current) return;
    document.querySelector<HTMLElement>(`[data-move="${moved.current}"]`)?.focus();
    moved.current = null;
  });

  const initial = React.useRef(page);
  React.useEffect(() => {
    void ipc.getManuscript(workspaceId, pageId).then(
      (found) => setSaved(found ?? newManuscript(initial.current)),
      (error) => setMessage(errorMessage(error)),
    );
  }, [workspaceId, pageId]);

  const manuscript = React.useMemo(
    () => saved && { ...saved, sections: mergeSections(saved.sections, pages, pageId) },
    [saved, pages, pageId],
  );
  const sections = manuscript?.sections ?? [];
  const included = sections.filter((s) => s.include);
  const texts = useSectionTexts(sections.map((s) => s.pageId));

  const words = included.reduce((sum, s) => sum + (texts.get(s.pageId)?.words ?? 0), 0);
  const cited = included.flatMap((s) => texts.get(s.pageId)?.cited ?? []);
  const sources = [...new Set(cited)];
  const sourceKey = sources.join(' ');

  React.useEffect(() => {
    let live = true;
    const ids = sourceKey ? sourceKey.split(' ') : [];
    void Promise.all(
      ids.map(async (id) => {
        try {
          return [id, shortLabel(toCitationSource(await ipc.getItem(id)))] as const;
        } catch {
          return [id, t('manuscript.source_gone')] as const;
        }
      }),
    ).then((entries) => {
      if (live) setLabels(new Map(entries));
    });
    return () => {
      live = false;
    };
  }, [sourceKey]);

  const titleOf = (id: string) => pages.find((p) => p.id === id)?.title || t('page.untitled');

  const change = (patch: Partial<ManuscriptSettings>) => {
    if (!manuscript) return;
    const next = { ...manuscript, ...patch };
    setSaved(next);
    void ipc
      .saveManuscript(workspaceId, pageId, next)
      .catch((error) => setMessage(errorMessage(error)));
  };

  const changeSection = (id: string, patch: Partial<ManuscriptSection>) =>
    change({ sections: sections.map((s) => (s.pageId === id ? { ...s, ...patch } : s)) });

  const addSections = async (wanted: Array<{ title: string; numbered: boolean }>) => {
    setMessage(null);
    try {
      const added: ManuscriptSection[] = [];
      for (const part of wanted) {
        const created = await ipc.createPage({
          workspaceId,
          parentPageId: pageId,
          title: part.title,
          icon: '📄',
          coverUrl: null,
          position: null,
        });
        added.push({ pageId: created.id, include: true, showTitle: true, numbered: part.numbered });
      }
      change({ sections: [...sections, ...added] });
      await onPagesChanged();
    } catch (error) {
      setMessage(errorMessage(error));
    }
  };

  const move = (index: number, step: -1 | 1) => {
    const section = sections[index];
    const next = moveSection(sections, index, step);
    if (!section || next === sections) return;
    moved.current = `${section.pageId}:${step}`;
    change({ sections: next });
  };

  /** Opens the checklist for the page with its sub-pages: the whole manuscript. */
  const checkReferences = async () => {
    try {
      const settings = await ipc.getChecklistPageSettings(workspaceId, pageId);
      await ipc.saveChecklistPageSettings(workspaceId, pageId, {
        ...settings,
        includeSubpages: true,
      });
      requestChecklist(page);
    } catch (error) {
      setMessage(errorMessage(error));
    }
  };

  const exportAs = async (kind: ExportKind) => {
    // The buttons stay focusable while a file is written, so the keyboard keeps its place.
    if (!manuscript || busy || included.length === 0) return;
    setBusy(true);
    setMessage(null);
    setOutcome(null);
    try {
      setOutcome(
        await exportManuscript({ workspaceId, kind, manuscript, citation, pageTitle: titleOf }),
      );
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      className="flex h-full w-96 shrink-0 flex-col overflow-hidden border-l border-border bg-page text-text-primary"
      aria-labelledby="manuscript-title"
      data-testid="manuscript-panel"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 id="manuscript-title" ref={heading} tabIndex={-1} className="text-sm font-semibold">
          {t('manuscript.title')}
        </h2>
        <IconButton
          icon={<X className="h-4 w-4" />}
          aria-label={t('manuscript.close')}
          size="sm"
          variant="ghost"
          onClick={onClose}
        />
      </div>

      <section
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs"
        aria-label={titleOf(pageId)}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard
        tabIndex={0}
      >
        {message ? (
          <p role="alert" data-testid="manuscript-message">
            {message}
          </p>
        ) : null}

        {manuscript ? (
          <>
            <div className="space-y-2">
              <label className="block space-y-1">
                <span>{t('manuscript.document_title')}</span>
                <input
                  className={FIELD}
                  value={manuscript.title}
                  data-testid="manuscript-document-title"
                  onChange={(event) => change({ title: event.target.value })}
                />
              </label>
              <label className="block space-y-1">
                <span>{t('manuscript.authors')}</span>
                <input
                  className={FIELD}
                  value={manuscript.authors}
                  data-testid="manuscript-authors"
                  onChange={(event) => change({ authors: event.target.value })}
                />
              </label>
              <label className="block space-y-1">
                <span>{t('manuscript.affiliation')}</span>
                <input
                  className={FIELD}
                  value={manuscript.affiliation}
                  data-testid="manuscript-affiliation"
                  onChange={(event) => change({ affiliation: event.target.value })}
                />
              </label>
            </div>

            <section className={SECTION} aria-labelledby="manuscript-sections">
              <h3 id="manuscript-sections" className="font-semibold">
                {t('manuscript.sections')}
              </h3>
              <ol className="space-y-2">
                {sections.map((section, index) => {
                  const name = titleOf(section.pageId);
                  return (
                    <li
                      key={section.pageId}
                      className="space-y-1 rounded border border-border p-2"
                      data-testid="manuscript-section"
                    >
                      <div className="flex items-center gap-1">
                        <Checkbox
                          checked={section.include}
                          aria-label={t('manuscript.include', { name })}
                          onCheckedChange={(checked) =>
                            changeSection(section.pageId, { include: checked === true })
                          }
                          className="mx-0"
                        />
                        <button
                          type="button"
                          className={LINK}
                          onClick={() => onShowPage(section.pageId)}
                        >
                          {name}
                        </button>
                        <IconButton
                          icon={<ArrowUp className="h-3.5 w-3.5" />}
                          aria-label={t('manuscript.move_up', { name })}
                          size="sm"
                          variant="ghost"
                          aria-disabled={index === 0}
                          className="aria-disabled:opacity-40"
                          data-move={`${section.pageId}:-1`}
                          onClick={() => move(index, -1)}
                        />
                        <IconButton
                          icon={<ArrowDown className="h-3.5 w-3.5" />}
                          aria-label={t('manuscript.move_down', { name })}
                          size="sm"
                          variant="ghost"
                          aria-disabled={index === sections.length - 1}
                          className="aria-disabled:opacity-40"
                          data-move={`${section.pageId}:1`}
                          onClick={() => move(index, 1)}
                        />
                      </div>
                      <div className="flex flex-wrap gap-3 text-text-secondary">
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={section.showTitle}
                            onChange={(event) =>
                              changeSection(section.pageId, { showTitle: event.target.checked })
                            }
                          />
                          {t('manuscript.show_title')}
                        </label>
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={section.numbered}
                            disabled={!manuscript.numberHeadings}
                            onChange={(event) =>
                              changeSection(section.pageId, { numbered: event.target.checked })
                            }
                          />
                          {t('manuscript.numbered')}
                        </label>
                        <span>
                          {t('manuscript.words', { count: texts.get(section.pageId)?.words ?? 0 })}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid="manuscript-add-section"
                  onClick={() =>
                    void addSections([{ title: t('manuscript.new_section'), numbered: true }])
                  }
                >
                  {t('manuscript.add_section')}
                </Button>
                <select
                  className={`${FIELD} w-auto`}
                  value={template}
                  aria-label={t('manuscript.template')}
                  data-testid="manuscript-template"
                  onChange={(event) => setTemplate(event.target.value as TemplateId)}
                >
                  {Object.entries(TEMPLATES).map(([id, entry]) => (
                    <option key={id} value={id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="manuscript-add-template"
                  onClick={() => void addSections(TEMPLATES[template].sections)}
                >
                  {t('manuscript.add_template')}
                </Button>
              </div>
              <details>
                <summary className="cursor-pointer">{t('manuscript.outline')}</summary>
                <ul className="pt-1" data-testid="manuscript-outline">
                  {included.map((section) => (
                    <li key={section.pageId}>
                      {section.showTitle ? (
                        <span className="font-medium">{titleOf(section.pageId)}</span>
                      ) : null}
                      <ul>
                        {(texts.get(section.pageId)?.headings ?? []).map((entry, index) => (
                          <li
                            // Headings have no id of their own, and the list is only read.
                            // biome-ignore lint/suspicious/noArrayIndexKey: the order is the identity
                            key={index}
                            style={{ paddingLeft: `${entry.level * 0.75}rem` }}
                          >
                            {entry.text}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </details>
            </section>

            <section className={SECTION} aria-labelledby="manuscript-length">
              <h3 id="manuscript-length" className="font-semibold">
                {t('manuscript.length')}
              </h3>
              <p data-testid="manuscript-word-count">{t('manuscript.words', { count: words })}</p>
              <label className="flex items-center gap-2">
                <span>{t('manuscript.word_goal')}</span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  className={`${FIELD} w-24`}
                  value={manuscript.wordGoal ?? ''}
                  data-testid="manuscript-word-goal"
                  onChange={(event) => {
                    const goal = Math.floor(Number(event.target.value));
                    change({ wordGoal: goal > 0 ? goal : null });
                  }}
                />
              </label>
              {manuscript.wordGoal ? (
                <progress
                  className="h-2 w-full"
                  max={manuscript.wordGoal}
                  value={Math.min(words, manuscript.wordGoal)}
                  aria-label={t('manuscript.goal_progress', {
                    count: words,
                    goal: manuscript.wordGoal,
                  })}
                />
              ) : null}
            </section>

            <section className={SECTION} aria-labelledby="manuscript-sources">
              <h3 id="manuscript-sources" className="font-semibold">
                {t('manuscript.sources')}
              </h3>
              <p data-testid="manuscript-citation-count">
                {t('manuscript.citation_count', {
                  citations: cited.length,
                  sources: sources.length,
                })}
              </p>
              {sources.length > 0 ? (
                <details>
                  <summary className="cursor-pointer">{t('manuscript.show_sources')}</summary>
                  <ul className="pt-1" data-testid="manuscript-source-list">
                    {sources.map((id) => (
                      <li key={id}>{labels.get(id)}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                data-testid="manuscript-check-references"
                onClick={() => void checkReferences()}
              >
                {t('manuscript.check_references')}
              </Button>
            </section>

            <section className={SECTION} aria-labelledby="manuscript-format">
              <h3 id="manuscript-format" className="font-semibold">
                {t('manuscript.format')}
              </h3>
              <CitationStylePicker
                name="manuscript"
                styleId={citation.styleId}
                locale={citation.locale}
                onStyle={setCitationStyle}
                onLocale={setCitationLocale}
              />
              <label className="flex items-center gap-2">
                <span>{t('manuscript.page_size')}</span>
                <select
                  className={`${FIELD} w-auto`}
                  value={manuscript.pageSize}
                  data-testid="manuscript-page-size"
                  onChange={(event) => change({ pageSize: event.target.value as PageSize })}
                >
                  <option value="a4">A4</option>
                  <option value="letter">{t('manuscriptPanel.us_letter')}</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={manuscript.numberHeadings}
                  data-testid="manuscript-number-headings"
                  onChange={(event) => change({ numberHeadings: event.target.checked })}
                />
                {t('manuscript.number_headings')}
              </label>
            </section>

            <section className={SECTION} aria-labelledby="manuscript-export">
              <h3 id="manuscript-export" className="font-semibold">
                {t('manuscript.export')}
              </h3>
              <p className="text-text-secondary">{t('manuscript.export_note')}</p>
              <div className="flex flex-wrap gap-2">
                {EXPORTS.map(({ kind, label }) => (
                  <Button
                    key={kind}
                    size="sm"
                    variant="secondary"
                    aria-disabled={busy || included.length === 0}
                    className="aria-disabled:opacity-50"
                    data-testid={`manuscript-export-${kind}`}
                    onClick={() => void exportAs(kind)}
                  >
                    {t(label)}
                  </Button>
                ))}
              </div>
              <div role="status" aria-live="polite" data-testid="manuscript-export-result">
                {busy ? <p>{t('manuscript.exporting')}</p> : null}
                {outcome ? (
                  <div className="space-y-1">
                    <p className="break-all">{t('manuscript.saved', { path: outcome.path })}</p>
                    <p>
                      {t('manuscript.saved_counts', {
                        citations: outcome.citations,
                        references: outcome.references,
                      })}
                    </p>
                    {outcome.warnings.length > 0 ? (
                      <>
                        <p className="font-medium">{t('manuscript.warnings')}</p>
                        <ul className="list-disc pl-4">
                          {outcome.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </section>
          </>
        ) : null}
      </section>
    </aside>
  );
}
