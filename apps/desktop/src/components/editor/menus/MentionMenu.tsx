// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { splitQueryAndLocator } from '@notebarn/citations';
import type { SearchResultItem } from '@notebarn/core';
import { LayoutGrid } from '@notebarn/ui';
import type { Editor } from '@tiptap/core';
import { BookOpen, CalendarDays, FileText, Hash, Quote } from 'lucide-react';
import * as React from 'react';
import { useCanvasDirectory } from '../../../lib/canvasDirectory';
import { shortLabel } from '../../../lib/citationLabel';
import { usePageDirectory } from '../../../lib/entityDirectory';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { loadReference } from '../../../lib/referenceStore';
import { useEditorHost } from '../EditorHostContext';
import { createQuoteAttrs } from '../research/QuoteBlock';
import { getResearchIndex } from '../research/researchIndex';
import { useEditorMenuAria } from './useEditorMenuAria';

export interface MentionMenuItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  run: (editor: Editor, range: { from: number; to: number }) => void | Promise<void>;
}

interface WikiLinkInsert {
  targetId: string;
  targetType: 'page' | 'reference' | 'highlight_card' | 'canvas';
  label: string;
  variant: 'link' | 'mention';
}

function insertWikiLink(
  editor: Editor,
  range: { from: number; to: number },
  attrs: WikiLinkInsert,
): void {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent([
      { type: 'wikilink', attrs },
      { type: 'text', text: ' ' },
    ])
    .run();
}

/**
 * Inserts content where a mention was typed once an asynchronous lookup finishes. If the user kept
 * typing meanwhile, the caret stays after that text instead of jumping back before it.
 */
function insertAtMention(editor: Editor, at: number, content: unknown): void {
  const typedMeanwhile = editor.state.selection.from !== at;
  editor
    .chain()
    .focus()
    .insertContentAt(at, content as Parameters<typeof editor.commands.insertContentAt>[1], {
      updateSelection: !typedMeanwhile,
    })
    .run();
}

function dateOptions(query: string): Array<{ label: string; text: string }> {
  const today = new Date();
  const offsets: Array<[string, number]> = [
    [t('mentionMenu.today'), 0],
    [t('mentionMenu.tomorrow'), 1],
    [t('mentionMenu.yesterday'), -1],
  ];
  return offsets
    .filter(([label]) => !query || label.toLowerCase().startsWith(query))
    .map(([label, days]) => {
      const date = new Date(today);
      date.setDate(today.getDate() + days);
      return { label, text: date.toLocaleDateString(undefined, { dateStyle: 'medium' }) };
    });
}

export type PickerMode = 'mention' | 'wikilink';

interface MentionMenuProps {
  /** `mention` is the @ menu; `wikilink` is the [[ link picker. */
  mode?: PickerMode;
  editor: Editor;
  workspaceId: string;
  query: string;
  range: { from: number; to: number };
  position: { top: number; left: number };
  onClose: () => void;
}

const SEARCH_DEBOUNCE_MS = 120;
const MAX_REFERENCE_RESULTS = 8;

function yearOf(date: string | null): string {
  return date?.match(/\d{4}/)?.[0] ?? '';
}

/** The works whose citation key starts with what was typed, as results of the @ menu. */
async function citationKeyResults(workspaceId: string, typed: string): Promise<SearchResultItem[]> {
  if (!typed || /\s/.test(typed)) return [];
  const matches = await ipc.findByCitationKey(workspaceId, typed).catch(() => []);
  const results = await Promise.all(
    matches.map(async ({ referenceId, citationKey }) => {
      const state = await loadReference(referenceId);
      if (state.status !== 'ready') return null;
      return {
        id: referenceId,
        entityType: 'library',
        title: state.detail.reference.title,
        subtitle: `@${citationKey}`,
        snippet: null,
        pageNumber: null,
        referenceId,
        attachmentId: null,
        annotationId: null,
        score: 0,
        date: state.detail.reference.date,
        tags: [],
        matchedBy: 'words',
      } satisfies SearchResultItem;
    }),
  );
  return results.filter((r) => r !== null);
}

async function insertCitation(
  editor: Editor,
  range: { from: number; to: number },
  referenceId: string,
  locator: string | null,
  workspaceId: string,
): Promise<void> {
  // Remove the typed "@query" now so anything typed while the lookup runs lands after it.
  editor.chain().focus().deleteRange(range).run();
  const state = await loadReference(referenceId);
  if (state.status !== 'ready') return;
  const fallbackLabel = shortLabel(state.source, locator);
  if (!state.detail.reference.citationKey) {
    // A work gets its key the first time it is cited, so it can be found by it afterwards.
    void ipc
      .ensureCitationKeys(workspaceId, [referenceId])
      .then(() => loadReference(referenceId))
      .catch((error) => console.error('Could not give the reference a citation key:', error));
  }
  const pageNumber = locator ? Number.parseInt(locator.replace(/\D*(\d+).*/, '$1'), 10) : null;
  insertAtMention(editor, range.from, [
    {
      type: 'citation',
      attrs: {
        referenceId,
        locator,
        pageNumber,
        annotationId: null,
        attachmentId: null,
        fallbackLabel,
      },
    },
    { type: 'text', text: ' ' },
  ]);
}

interface HighlightOption {
  annotationId: string;
  referenceId: string | null;
  title: string;
  subtitle: string;
}

async function insertQuote(
  editor: Editor,
  range: { from: number; to: number },
  option: HighlightOption,
  workspaceId: string,
  pageId: string,
): Promise<void> {
  editor.chain().focus().deleteRange(range).run();
  const annotation = await ipc.getAnnotation(option.annotationId).catch(() => null);
  if (!annotation) return;
  const referenceState = option.referenceId ? await loadReference(option.referenceId) : null;
  const attrs = await createQuoteAttrs(workspaceId, pageId, {
    annotationId: annotation.id,
    attachmentId: annotation.attachmentId,
    referenceId: option.referenceId,
    pageNumber: annotation.pageNumber,
    text: annotation.text,
    comment: annotation.comment,
    color: annotation.color,
    citationKey:
      referenceState?.status === 'ready' ? referenceState.detail.reference.citationKey : null,
  });
  insertAtMention(editor, range.from, { type: 'quoteBlock', attrs });
}

export function MentionMenu({
  mode = 'mention',
  editor,
  workspaceId,
  query,
  range,
  position,
  onClose,
}: MentionMenuProps) {
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const host = useEditorHost();
  const [references, setReferences] = React.useState<SearchResultItem[]>([]);
  const [highlights, setHighlights] = React.useState<HighlightOption[]>([]);
  const [cards, setCards] = React.useState<Array<{ id: string; title: string; subtitle: string }>>(
    [],
  );
  const pages = usePageDirectory();
  const [isSearching, setIsSearching] = React.useState(false);

  const { text: searchText, locator } = React.useMemo(() => splitQueryAndLocator(query), [query]);

  React.useEffect(() => {
    let cancelled = false;
    setIsSearching(true);
    const handle = setTimeout(async () => {
      try {
        if (!searchText.trim()) {
          const [recent, allHighlights] = await Promise.all([
            ipc.listItems(workspaceId),
            ipc.listAllAnnotations().catch(() => []),
          ]);
          if (cancelled) return;
          setHighlights(
            allHighlights.slice(0, 3).map((h) => ({
              annotationId: h.annotationId,
              referenceId: h.referenceId,
              title: h.text ?? h.comment ?? t('mentionMenu.highlight'),
              subtitle: [h.referenceTitle, `p. ${h.pageNumber}`].filter(Boolean).join(' · '),
            })),
          );
          setReferences(
            recent
              .slice()
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
              .slice(0, 5)
              .map((item) => ({
                id: item.id,
                entityType: 'library',
                title: item.title,
                subtitle: [item.creatorsSummary, yearOf(item.date)].filter(Boolean).join(' · '),
                snippet: null,
                pageNumber: null,
                referenceId: item.id,
                attachmentId: null,
                annotationId: null,
                score: 0,
                date: item.date,
                tags: item.tags,
                matchedBy: 'words',
              })),
          );
        } else {
          const [res, byKey] = await Promise.all([
            ipc.searchUnified({
              workspaceId,
              rawQuery: searchText,
              scopes: ['library', 'highlight'],
              filters: null,
              limit: MAX_REFERENCE_RESULTS,
              offset: 0,
            }),
            citationKeyResults(workspaceId, searchText.trim()),
          ]);
          if (cancelled) return;
          const keyed = new Set(byKey.map((r) => r.id));
          const byWords = res.results.filter(
            (r) => r.entityType === 'library' && !keyed.has(r.referenceId ?? r.id),
          );
          setReferences([...byKey, ...byWords].slice(0, MAX_REFERENCE_RESULTS));
          setHighlights(
            res.results
              .filter((r) => r.entityType === 'highlight' && r.annotationId)
              .slice(0, 4)
              .map((r) => ({
                annotationId: r.annotationId ?? '',
                referenceId: r.referenceId,
                title: r.title,
                subtitle: r.subtitle ?? '',
              })),
          );
        }
      } catch (err) {
        console.error('Reference search for mention failed:', err);
        if (!cancelled) {
          setReferences([]);
          setHighlights([]);
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [searchText, workspaceId]);

  React.useEffect(() => {
    if (mode !== 'wikilink') {
      setCards([]);
      return;
    }
    let cancelled = false;
    const q = searchText.trim().toLowerCase();
    ipc
      .listCards()
      .then((all) => {
        if (cancelled) return;
        setCards(
          all
            .filter((c) => !q || c.quote.toLowerCase().includes(q))
            .slice(0, 4)
            .map((c) => ({
              id: c.id,
              title: c.quote.slice(0, 80),
              subtitle: t('mentionMenu.highlight_p', { pageNumber: c.pageNumber }),
            })),
        );
      })
      .catch(() => {
        if (!cancelled) setCards([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, searchText]);

  const canvases = useCanvasDirectory();
  const canvasOptions = React.useMemo(() => {
    if (mode !== 'wikilink') return [];
    const q = searchText.trim().toLowerCase();
    return canvases.filter((c) => !q || c.name.toLowerCase().includes(q)).slice(0, 5);
  }, [canvases, searchText, mode]);

  const pageOptions = React.useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return pages
      .filter((p) => p.id !== host.pageId && (!q || p.title.toLowerCase().includes(q)))
      .sort((a, b) => {
        const aStarts = a.title.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.title.toLowerCase().startsWith(q) ? 0 : 1;
        return aStarts - bStarts || a.title.localeCompare(b.title);
      })
      .slice(0, mode === 'wikilink' ? 8 : 4);
  }, [pages, searchText, host.pageId, mode]);

  const items = React.useMemo<MentionMenuItem[]>(() => {
    const out: MentionMenuItem[] = [];
    const q = query.trim().toLowerCase();

    const pageItems = (variant: 'link' | 'mention'): MentionMenuItem[] =>
      pageOptions.map((page) => ({
        id: `page:${page.id}`,
        group: t('mentionMenu.pages'),
        title: page.title || t('mentionMenu.untitled'),
        subtitle: page.icon ?? undefined,
        icon: <FileText className="h-4 w-4" aria-hidden />,
        run: (ed, r) =>
          insertWikiLink(ed, r, {
            targetId: page.id,
            targetType: 'page',
            label: page.title || t('mentionMenu.untitled'),
            variant,
          }),
      }));

    if (mode === 'wikilink') {
      out.push(...pageItems('link'));
      for (const result of references) {
        const referenceId = result.referenceId ?? result.id;
        out.push({
          id: `ref:${referenceId}`,
          group: t('mentionMenu.references'),
          title: result.title,
          subtitle: result.subtitle ?? undefined,
          icon: <BookOpen className="h-4 w-4" aria-hidden />,
          run: (ed, r) =>
            insertWikiLink(ed, r, {
              targetId: referenceId,
              targetType: 'reference',
              label: result.title,
              variant: 'link',
            }),
        });
      }
      for (const card of cards) {
        out.push({
          id: `card:${card.id}`,
          group: t('mentionMenu.highlights'),
          title: card.title,
          subtitle: card.subtitle,
          icon: <Quote className="h-4 w-4" aria-hidden />,
          run: (ed, r) =>
            insertWikiLink(ed, r, {
              targetId: card.id,
              targetType: 'highlight_card',
              label: card.title,
              variant: 'link',
            }),
        });
      }
      for (const canvas of canvasOptions) {
        out.push({
          id: `canvas:${canvas.id}`,
          group: t('mentionMenu.canvases'),
          title: canvas.name,
          subtitle: canvas.icon ?? undefined,
          icon: <LayoutGrid className="h-4 w-4" aria-hidden />,
          run: (ed, r) =>
            insertWikiLink(ed, r, {
              targetId: canvas.id,
              targetType: 'canvas',
              label: canvas.name,
              variant: 'link',
            }),
        });
      }
      return out;
    }

    if (q) {
      const index = getResearchIndex(editor);
      for (const [label, entry] of index.labels) {
        if (!label.toLowerCase().includes(q)) continue;
        out.push({
          id: `label:${label}`,
          group: t('mentionMenu.cross_references'),
          title: label,
          subtitle: `${entry.detail ?? t(`crossRef.kind_${entry.kind}`)} ${entry.number}`,
          icon: <Hash className="h-4 w-4" aria-hidden />,
          run: (ed, r) => {
            ed.chain()
              .focus()
              .deleteRange(r)
              .insertContent([
                { type: 'crossRef', attrs: { label } },
                { type: 'text', text: ' ' },
              ])
              .run();
          },
        });
      }
    }

    for (const result of references) {
      const referenceId = result.referenceId ?? result.id;
      out.push({
        id: `ref:${referenceId}`,
        group: t('mentionMenu.references'),
        title: result.title,
        subtitle: result.subtitle ?? undefined,
        icon: <BookOpen className="h-4 w-4" aria-hidden />,
        run: (ed, r) => insertCitation(ed, r, referenceId, locator, workspaceId),
      });
    }
    for (const option of highlights) {
      out.push({
        id: `hl:${option.annotationId}`,
        group: t('mentionMenu.quote_a_highlight'),
        title: option.title,
        subtitle: option.subtitle,
        icon: <Quote className="h-4 w-4" aria-hidden />,
        run: (ed, r) => insertQuote(ed, r, option, host.workspaceId, host.pageId),
      });
    }
    out.push(...pageItems('mention'));
    for (const date of dateOptions(q)) {
      out.push({
        id: `date:${date.label}`,
        group: t('mentionMenu.dates'),
        title: date.label,
        subtitle: date.text,
        icon: <CalendarDays className="h-4 w-4" aria-hidden />,
        run: (ed, r) => {
          ed.chain().focus().deleteRange(r).insertContent(`${date.text} `).run();
        },
      });
    }
    return out;
  }, [
    mode,
    query,
    references,
    highlights,
    cards,
    pageOptions,
    canvasOptions,
    locator,
    editor,
    workspaceId,
    host.workspaceId,
    host.pageId,
  ]);

  const [prevQuery, setPrevQuery] = React.useState(query);
  if (prevQuery !== query) {
    setPrevQuery(query);
    setSelectedIndex(0);
  }

  const execute = React.useCallback(
    (item: MentionMenuItem) => {
      void item.run(editor, range);
      onClose();
    },
    [editor, range, onClose],
  );

  // The key handler reads the latest list through a ref that is updated before the browser
  // paints. Re-registering the handler in a passive effect left a gap: new results were on screen
  // while the old handler still saw the old (often empty) list, so Enter fell through to the
  // editor and started a new paragraph instead of choosing the reference.
  const latest = React.useRef({ items, selectedIndex, execute, onClose });
  React.useLayoutEffect(() => {
    latest.current = { items, selectedIndex, execute, onClose };
  });

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const { items, selectedIndex, execute, onClose } = latest.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (items.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % items.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        const item = items[selectedIndex];
        if (item) {
          e.preventDefault();
          execute(item);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const menuId = React.useId();
  useEditorMenuAria(editor, menuId, items.length > 0 ? `${menuId}-${selectedIndex}` : undefined);

  const style: React.CSSProperties = {
    top: `${Math.min(position.top + 24, window.innerHeight - 340)}px`,
    left: `${Math.min(position.left, window.innerWidth - 360)}px`,
  };

  let lastGroup = '';

  return (
    <div
      data-testid={mode === 'wikilink' ? 'wikilink-menu' : 'mention-menu'}
      id={menuId}
      // With nothing to choose it is a message, not an empty list of options.
      {...(items.length > 0 && {
        role: 'listbox',
        'aria-label':
          mode === 'wikilink'
            ? t('mentionMenu.link_to_a_page_or_reference')
            : t('mentionMenu.mention_a_reference'),
      })}
      style={style}
      className="fixed z-50 max-h-80 w-[340px] overflow-y-auto rounded-lg border border-border bg-surface p-1.5 text-xs shadow-xl"
    >
      {items.length === 0 && (
        <p className="px-2 py-2 text-text-tertiary">
          {isSearching
            ? t('mentionMenu.searching_your_library')
            : t('mentionMenu.no_matching_references_keep_typing_or')}
        </p>
      )}
      {items.map((item, idx) => {
        const showGroup = item.group !== lastGroup;
        lastGroup = item.group;
        const isSelected = idx === selectedIndex;
        return (
          <React.Fragment key={item.id}>
            {showGroup && (
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-tertiary">
                {item.group}
              </div>
            )}
            <button
              type="button"
              id={`${menuId}-${idx}`}
              role="option"
              tabIndex={-1}
              aria-selected={isSelected}
              data-testid="mention-item"
              onClick={() => execute(item)}
              onMouseMove={(e) => {
                // Only real pointer movement changes the selection; a menu that opens under a
                // resting pointer must not steal the keyboard selection.
                if (e.movementX !== 0 || e.movementY !== 0) setSelectedIndex(idx);
              }}
              className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${
                isSelected ? 'bg-hover text-accent' : 'text-text-primary hover:bg-hover'
              }`}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-surface text-text-secondary">
                {item.icon}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-xs">{item.title}</span>
                {item.subtitle && (
                  <span className="truncate text-[10px] text-text-secondary">{item.subtitle}</span>
                )}
              </span>
            </button>
          </React.Fragment>
        );
      })}
      {mode === 'mention' && locator && (
        <p className="border-t border-border px-2 pt-1.5 text-[10px] text-text-tertiary">
          {t('mentionMenu.will_pin_the_citation_to', { locator })}
        </p>
      )}
    </div>
  );
}
