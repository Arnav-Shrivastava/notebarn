// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Backlink, BrokenLink, UnlinkedMention } from '@notebarn/core';
import { AlertTriangle, ChevronRight, FileText, Link as LinkIcon } from 'lucide-react';
import * as React from 'react';
import { usePageDirectory } from '../../lib/entityDirectory';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { linkMentionOnPage } from '../editor/links/linkMention';
import { LocalGraph } from '../graph/LocalGraph';

export const LINKS_CHANGED_EVENT = 'notebarn:links-changed';

interface LinksPanelProps {
  workspaceId: string;
  targetId: string;
  /** Pages also get unlinked mentions and broken-link checks; references only get backlinks. */
  targetType: 'page' | 'reference';
  targetTitle: string;
  onOpenPage: (pageId: string) => void;
  onOpenItem?: (referenceId: string) => void;
  onOpenPdf?: (
    attachmentId: string,
    referenceId: string,
    title: string,
    pageNumber?: number,
    annotationId?: string,
  ) => void;
  /** False on locked pages: mentions cannot be linked from there. */
  editable?: boolean;
  defaultOpen?: boolean;
}

function groupBySource(
  backlinks: Backlink[],
): Array<{ sourceId: string; title: string; items: Backlink[] }> {
  const groups = new Map<string, { sourceId: string; title: string; items: Backlink[] }>();
  for (const link of backlinks) {
    const group = groups.get(link.sourceId) ?? {
      sourceId: link.sourceId,
      title: link.sourceTitle,
      items: [],
    };
    group.items.push(link);
    groups.set(link.sourceId, group);
  }
  return [...groups.values()];
}

const LINK_TYPE_LABEL: Record<string, string> = {
  wikilink: t('linksPanel.link_2'),
  mention: t('linksPanel.mention'),
  citation: t('linksPanel.citation'),
  quote: t('linksPanel.quote'),
};

/** Collapsible backlinks, unlinked mentions and broken links for a page or reference. */
export function LinksPanel({
  workspaceId,
  targetId,
  targetType,
  targetTitle,
  onOpenPage,
  onOpenItem,
  onOpenPdf,
  editable = true,
  defaultOpen = false,
}: LinksPanelProps) {
  const pages = usePageDirectory();
  const [open, setOpen] = React.useState(defaultOpen);
  const [version, setVersion] = React.useState(0);
  const [backlinks, setBacklinks] = React.useState<Backlink[]>([]);
  const [unlinked, setUnlinked] = React.useState<UnlinkedMention[]>([]);
  const [broken, setBroken] = React.useState<BrokenLink[]>([]);
  const [message, setMessage] = React.useState<string | null>(null);
  const [linking, setLinking] = React.useState<string | null>(null);

  React.useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(LINKS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(LINKS_CHANGED_EVENT, refresh);
  }, []);

  // `pages` is a dependency so renamed pages show their new titles right away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pages and version trigger reloads
  React.useEffect(() => {
    let cancelled = false;
    ipc
      .getBacklinks(targetId, targetType)
      .then((rows) => {
        if (!cancelled) setBacklinks(rows);
      })
      .catch((err) => console.error('Failed to load backlinks:', err));
    if (targetType === 'page') {
      ipc
        .listBrokenLinks(workspaceId, targetId)
        .then((rows) => {
          if (!cancelled) setBroken(rows);
        })
        .catch((err) => console.error('Failed to check broken links:', err));
    }
    return () => {
      cancelled = true;
    };
  }, [targetId, targetType, workspaceId, pages, version]);

  // Scanning other pages' text is only worth doing once the section is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pages and version trigger reloads
  React.useEffect(() => {
    if (!open || targetType !== 'page') return;
    let cancelled = false;
    ipc
      .scanUnlinkedMentions(targetId)
      .then((rows) => {
        if (!cancelled) setUnlinked(rows);
      })
      .catch((err) => console.error('Failed to scan for unlinked mentions:', err));
    return () => {
      cancelled = true;
    };
  }, [open, targetId, targetType, pages, version]);

  const groups = React.useMemo(() => groupBySource(backlinks), [backlinks]);

  const link = async (mention: UnlinkedMention) => {
    setLinking(mention.pageId);
    try {
      const done = await linkMentionOnPage(workspaceId, mention.pageId, {
        id: targetId,
        title: targetTitle,
      });
      setMessage(
        done
          ? t('linksPanel.linked_in', { targetTitle, pageTitle: mention.pageTitle })
          : t('linksPanel.the_text_in_changed_nothing_was', { pageTitle: mention.pageTitle }),
      );
      setVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to link mention:', err);
      setMessage(t('linksPanel.could_not_link_the_mention_in', { pageTitle: mention.pageTitle }));
    } finally {
      setLinking(null);
    }
  };

  const panelId = `links-panel-${targetId}`;

  return (
    <section
      aria-label={t('linksPanel.backlinks')}
      data-testid="backlinks-panel"
      className="mt-8 border-t border-border pt-3 text-sm"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        data-testid="backlinks-toggle"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center gap-2 text-left text-xs font-semibold uppercase tracking-wider text-text-tertiary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ChevronRight
          className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden
        />
        <LinkIcon className="h-3.5 w-3.5" aria-hidden />
        <span>{t('linksPanel.backlinks')}</span>
        <span
          data-testid="backlinks-count"
          className="rounded bg-hover px-1.5 py-0.5 font-mono text-[10px] normal-case text-text-secondary"
        >
          {backlinks.length}
        </span>
        {broken.length > 0 && (
          <span
            data-testid="broken-links-count"
            className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] normal-case text-amber-800 dark:text-amber-300"
          >
            <AlertTriangle className="h-3 w-3" aria-hidden />{' '}
            {t('linksPanel.broken', { count: broken.length })}
          </span>
        )}
      </button>

      {open && (
        <div id={panelId} className="mt-3 space-y-4">
          {groups.length === 0 ? (
            <p className="text-xs text-text-tertiary">
              {t('linksPanel.nothing_links_here_yet_type_in')}
            </p>
          ) : (
            <ul className="space-y-3">
              {groups.map((group) => (
                <li key={group.sourceId} data-testid="backlink-group">
                  <button
                    type="button"
                    onClick={() => onOpenPage(group.sourceId)}
                    className="flex items-center gap-1.5 text-xs font-semibold text-text-primary hover:text-accent hover:underline"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden />
                    {group.title || t('linksPanel.untitled')}
                  </button>
                  <ul className="mt-1 space-y-1 border-l border-border pl-3">
                    {group.items.map((item) => (
                      <li
                        key={item.linkId}
                        data-testid="backlink-context"
                        className="text-xs leading-relaxed text-text-secondary"
                      >
                        <span className="mr-1.5 rounded bg-hover px-1 py-0.5 text-[10px] text-text-tertiary">
                          {LINK_TYPE_LABEL[item.linkType] ?? item.linkType}
                        </span>
                        {item.context ?? t('linksPanel.no_surrounding_text')}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}

          {backlinks.length > 0 || targetType === 'page' ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                {t('linksPanel.local_graph')}
              </p>
              <LocalGraph
                workspaceId={workspaceId}
                centerId={targetId}
                onOpenPage={onOpenPage}
                onOpenItem={(id) => onOpenItem?.(id)}
                onOpenPdf={(...args) => onOpenPdf?.(...args)}
              />
            </div>
          ) : null}

          {targetType === 'page' && unlinked.length > 0 && (
            <div data-testid="unlinked-mentions" className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                {t('linksPanel.unlinked_mentions', { count: unlinked.length })}
              </p>
              <ul className="space-y-2">
                {unlinked.map((mention) => (
                  <li
                    key={mention.pageId}
                    data-testid="unlinked-mention"
                    className="flex items-start justify-between gap-3 rounded-md border border-border p-2 text-xs"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-text-primary">
                        {mention.pageTitle || t('linksPanel.untitled')}
                      </span>
                      <span className="block leading-relaxed text-text-secondary">
                        {mention.snippet}
                      </span>
                    </span>
                    <button
                      type="button"
                      data-testid="unlinked-mention-link"
                      disabled={!editable || linking === mention.pageId}
                      onClick={() => void link(mention)}
                      className="shrink-0 rounded border border-border px-2 py-1 font-medium hover:bg-hover disabled:opacity-50"
                    >
                      {linking === mention.pageId ? t('linksPanel.linking') : t('linksPanel.link')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {broken.length > 0 && (
            <div data-testid="broken-links" className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                {t('linksPanel.broken_links_on_this_page', { count: broken.length })}
              </p>
              <ul className="space-y-1.5">
                {broken.map((item) => (
                  <li key={item.linkId} className="text-xs text-text-secondary">
                    “{item.label ?? t('linksPanel.untitled')}
                    {t('linksPanel.was')} {item.reason === 'deleted' ? 'deleted' : 'removed'}.
                    {item.suggestions.length > 0 && (
                      <span>
                        {' '}
                        {t('linksPanel.did_you_mean', {
                          suggestions: item.suggestions.map((s) => `“${s.title}”`).join(', '),
                        })}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {message && (
            <p role="status" data-testid="links-message" className="text-xs text-text-secondary">
              {message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
