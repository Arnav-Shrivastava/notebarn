// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  GUIDE_ARTICLES,
  GUIDE_ONLINE_URL,
  type GuideKey,
  STEP_COUNT,
  searchGuide,
  type TourProgress,
} from '@notebarn/guide-content';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from '@notebarn/ui';
import { BookOpen, Compass, ExternalLink, Keyboard, Play, RotateCcw, Trash2 } from 'lucide-react';
import * as React from 'react';
import { openExternalLink } from '../../lib/externalLinks';
import { t } from '../../lib/i18n';

interface HelpDialogProps {
  open: boolean;
  /** The article being read, or null for the Help home. */
  guide: { article: string; section: string | null } | null;
  progress: TourProgress;
  hasSample: boolean;
  onOpenChange: (open: boolean) => void;
  onGuide: (article: string, section: string | null) => void;
  onHome: () => void;
  onStartTour: () => void;
  onResumeTour: () => void;
  onShortcuts: () => void;
  onRestoreSample: () => void;
  onDeleteSample: () => void;
}

const say = (key: GuideKey) => t(key);

/**
 * Help, in one place and offline: search the guide, read it, learn the shortcuts and take the
 * tour. The guide is part of the app, so none of this needs a network. Only the last button,
 * which a person has to choose, opens the website.
 */
export function HelpDialog({
  open,
  guide,
  progress,
  hasSample,
  onOpenChange,
  onGuide,
  onHome,
  onStartTour,
  onResumeTour,
  onShortcuts,
  onRestoreSample,
  onDeleteSample,
}: HelpDialogProps) {
  const [query, setQuery] = React.useState('');
  const hits = React.useMemo(() => searchGuide(query, say), [query]);
  const searching = query.trim().length > 0;
  const article = guide ? GUIDE_ARTICLES.find((a) => a.id === guide.article) : undefined;

  React.useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  // Scroll to the section the person was sent to.
  React.useEffect(() => {
    if (!open || !guide?.section) return;
    document.getElementById(`guide-${guide.article}-${guide.section}`)?.scrollIntoView({
      block: 'start',
    });
  }, [open, guide]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[85vh] max-w-2xl flex-col gap-4 overflow-hidden"
        data-testid="help-dialog"
      >
        <DialogHeader>
          <DialogTitle>{article ? t('help.guide_title') : t('help.title')}</DialogTitle>
          <DialogDescription>{t('help.description')}</DialogDescription>
        </DialogHeader>

        {article ? (
          <div className="flex min-h-0 flex-1 gap-4">
            <nav
              aria-label={t('help.articles')}
              className="w-44 shrink-0 space-y-1 overflow-y-auto"
            >
              <Button size="sm" variant="ghost" className="w-full justify-start" onClick={onHome}>
                {t('help.back_to_help')}
              </Button>
              <ul className="space-y-0.5">
                {GUIDE_ARTICLES.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      aria-current={a.id === article.id ? 'page' : undefined}
                      className={`w-full rounded px-2 py-1 text-left text-sm hover:bg-hover ${
                        a.id === article.id
                          ? 'bg-[var(--bg-selected)] font-semibold text-text-primary'
                          : 'text-text-secondary'
                      }`}
                      onClick={() => onGuide(a.id, null)}
                    >
                      {say(a.titleKey)}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            <article
              // A long article scrolls, so the keyboard has to be able to reach it.
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs focus
              tabIndex={0}
              aria-labelledby="guide-article-title"
              className="min-w-0 flex-1 space-y-4 overflow-y-auto pr-2"
              data-testid="guide-article"
            >
              <h2 id="guide-article-title" className="text-lg font-semibold text-text-primary">
                {say(article.titleKey)}
              </h2>
              {article.sections.map((section) => (
                <section
                  key={section.id}
                  id={`guide-${article.id}-${section.id}`}
                  className="space-y-1.5"
                >
                  <h3 className="text-sm font-semibold text-text-primary">
                    {say(section.headingKey)}
                  </h3>
                  {section.paragraphKeys.map((key) => (
                    <p key={key} className="text-sm text-text-secondary">
                      {say(key)}
                    </p>
                  ))}
                  {section.stepKeys?.length ? (
                    <ol className="list-decimal space-y-1 pl-5 text-sm text-text-secondary">
                      {section.stepKeys.map((key) => (
                        <li key={key}>{say(key)}</li>
                      ))}
                    </ol>
                  ) : null}
                </section>
              ))}
            </article>
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('help.search_placeholder')}
              aria-label={t('help.search_label')}
              data-testid="help-search"
              autoFocus
            />
            {searching ? (
              <div data-testid="help-results">
                <p className="mb-2 text-xs text-text-secondary" aria-live="polite">
                  {hits.length === 0
                    ? t('help.no_results', { query: query.trim() })
                    : t('help.result_count', { count: hits.length })}
                </p>
                <ul aria-label={t('help.results')} className="space-y-1">
                  {hits.map((hit) => (
                    <li key={`${hit.articleId}/${hit.sectionId}`}>
                      <button
                        type="button"
                        className="w-full rounded-md border border-border p-2 text-left hover:bg-hover"
                        onClick={() => onGuide(hit.articleId, hit.sectionId)}
                      >
                        <span className="block text-sm font-semibold text-text-primary">
                          {hit.articleTitle}: {hit.heading}
                        </span>
                        <span className="block text-xs text-text-secondary">{hit.snippet}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <ul className="space-y-1" data-testid="help-actions">
                {progress.run === 'paused' ? (
                  <HelpAction
                    icon={<Play className="h-4 w-4" aria-hidden="true" />}
                    label={t('help.resume_tour')}
                    note={t('help.resume_tour_note', {
                      current: progress.step + 1,
                      total: STEP_COUNT,
                    })}
                    onClick={onResumeTour}
                  />
                ) : null}
                <HelpAction
                  icon={<Compass className="h-4 w-4" aria-hidden="true" />}
                  label={t('help.take_tour')}
                  note={t('help.take_tour_note')}
                  onClick={onStartTour}
                />
                <HelpAction
                  icon={<Keyboard className="h-4 w-4" aria-hidden="true" />}
                  label={t('help.shortcuts')}
                  onClick={onShortcuts}
                />
                <HelpAction
                  icon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
                  label={t('help.open_guide')}
                  onClick={() => onGuide(GUIDE_ARTICLES[0]?.id ?? 'start', null)}
                />
                <HelpAction
                  icon={<ExternalLink className="h-4 w-4" aria-hidden="true" />}
                  label={t('help.open_online')}
                  note={t('help.open_online_note')}
                  onClick={() => openExternalLink(GUIDE_ONLINE_URL)}
                />
                {hasSample ? (
                  <HelpAction
                    icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                    label={t('help.delete_sample')}
                    onClick={onDeleteSample}
                  />
                ) : (
                  <HelpAction
                    icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                    label={t('help.restore_sample')}
                    onClick={onRestoreSample}
                  />
                )}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function HelpAction({
  icon,
  label,
  note,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  note?: string;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-start gap-3 rounded-md px-3 py-2 text-left hover:bg-hover"
        onClick={onClick}
      >
        <span className="mt-0.5 text-text-secondary">{icon}</span>
        <span>
          <span className="block text-sm font-semibold text-text-primary">{label}</span>
          {note ? <span className="block text-xs text-text-secondary">{note}</span> : null}
        </span>
      </button>
    </li>
  );
}
