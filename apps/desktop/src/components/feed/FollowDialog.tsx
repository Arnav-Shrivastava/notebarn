// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AuthorChoice,
  Filters,
  Follow,
  FollowKind,
  FollowSchedule,
  TopicChoice,
} from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast,
} from '@notebarn/ui';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { errorMessage } from '../integrity/errorMessage';

/** What a follow starts from. Anything missing is asked for in the dialog. */
export interface FollowStart {
  kind: FollowKind;
  label?: string;
  openalexId?: string;
  /** The library paper a "cites this" follow is about. */
  referenceId?: string;
  words?: string;
}

const TITLE: Record<FollowKind, MessageKey> = {
  author: 'follow.title_author',
  topic: 'follow.title_topic',
  seed: 'follow.title_seed',
  search: 'follow.title_search',
};

const SENT: Record<FollowKind, MessageKey> = {
  author: 'follow.what_sent_author',
  topic: 'follow.what_sent_topic',
  seed: 'follow.what_sent_seed',
  search: 'follow.what_sent_search',
};

const TYPES: { value: string; label: MessageKey }[] = [
  { value: '', label: 'follow.type_any' },
  { value: 'article', label: 'follow.type_article' },
  { value: 'book', label: 'follow.type_book' },
  { value: 'book-chapter', label: 'follow.type_book_chapter' },
  { value: 'dissertation', label: 'follow.type_dissertation' },
  { value: 'preprint', label: 'follow.type_preprint' },
  { value: 'review', label: 'follow.type_review' },
];

const field =
  'h-8 rounded border border-[var(--border)] bg-transparent px-2 text-sm text-[var(--text-primary)]';

/**
 * Makes a follow. It says what each check will send and how often, that no email is sent, and, the
 * first time, offers the switch that lets Notebarn check while it is open.
 */
export function FollowDialog({
  open,
  onOpenChange,
  workspaceId,
  start,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  start: FollowStart | null;
  onCreated?: (follow: Follow) => void;
}) {
  const { toast } = useToast();
  const kind: FollowKind = start?.kind ?? 'author';
  const [label, setLabel] = React.useState('');
  const [openalexId, setOpenalexId] = React.useState<string | undefined>();
  const [name, setName] = React.useState('');
  const [authors, setAuthors] = React.useState<AuthorChoice[] | null>(null);
  const [topicWords, setTopicWords] = React.useState('');
  const [topics, setTopics] = React.useState<TopicChoice[] | null>(null);
  const [words, setWords] = React.useState('');
  const [yearFrom, setYearFrom] = React.useState('');
  const [yearTo, setYearTo] = React.useState('');
  const [workType, setWorkType] = React.useState('');
  const [schedule, setSchedule] = React.useState<FollowSchedule | null>(null);
  const [turnOn, setTurnOn] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open || !start) return;
    setLabel(start.label ?? '');
    setOpenalexId(start.openalexId);
    setName(start.kind === 'author' && !start.openalexId ? (start.label ?? '') : '');
    setAuthors(null);
    setTopicWords('');
    setTopics(null);
    setWords(start.words ?? '');
    setYearFrom('');
    setYearTo('');
    setWorkType('');
    setTurnOn(false);
    setProblem(null);
    setBusy(false);
    let live = true;
    void ipc.followScheduleGet().then((s) => {
      if (live) setSchedule(s);
    });
    return () => {
      live = false;
    };
  }, [open, start]);

  const findAuthors = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setAuthors(await ipc.followSearchAuthors(name));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const findTopics = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setTopics(await ipc.followSearchTopics(topicWords));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const ready =
    label.trim().length > 0 &&
    (kind === 'search' ? words.trim().length > 0 : kind === 'seed' || Boolean(openalexId));

  const create = async () => {
    if (!start) return;
    setBusy(true);
    setProblem(null);
    try {
      const filters: Filters = {};
      if (kind === 'search') {
        if (yearFrom) filters.yearFrom = Number(yearFrom);
        if (yearTo) filters.yearTo = Number(yearTo);
        if (workType) filters.workType = workType;
      }
      let id = openalexId;
      if (kind === 'seed' && start.referenceId)
        id = await ipc.followResolvePaper(start.referenceId);
      const follow = await ipc.followCreate({
        workspaceId,
        kind,
        label: label.trim(),
        openalexId: kind === 'search' ? undefined : id,
        queryText: kind === 'search' ? words.trim() : undefined,
        filters,
      });
      // The one-time offer is answered either way, so it is not made again.
      if (schedule && !schedule.offered) await ipc.followScheduleSet(turnOn);
      toast({
        title: t('follow.created', { label: follow.label }),
        description: t('follow.created_hint'),
      });
      onCreated?.(follow);
      onOpenChange(false);
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="follow-dialog">
        <DialogHeader>
          <DialogTitle>{t(TITLE[kind])}</DialogTitle>
          <DialogDescription data-testid="follow-what-sent">{t(SENT[kind])}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 text-sm">
          {kind === 'author' && !start?.openalexId && (
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                {t('follow.author_name')}
                <input
                  className={field}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  data-testid="follow-author-name"
                />
              </label>
              <p className="text-xs text-[var(--text-secondary)]">{t('follow.find_author_cost')}</p>
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || !name.trim()}
                  onClick={() => void findAuthors()}
                  data-testid="follow-find-author"
                >
                  {t('follow.find_author')}
                </Button>
              </div>
              {authors && (
                <fieldset className="flex flex-col gap-1">
                  <legend className="text-xs font-medium">{t('follow.pick_author')}</legend>
                  {authors.map((a) => (
                    <label
                      key={a.id}
                      className="flex items-start gap-2 rounded border border-[var(--border)] p-2"
                    >
                      <input
                        type="radio"
                        name="follow-author"
                        checked={openalexId === a.id}
                        onChange={() => {
                          setOpenalexId(a.id);
                          setLabel(a.name);
                        }}
                        data-testid="follow-author-choice"
                      />
                      <span className="flex flex-col text-xs">
                        <span className="font-medium">{a.name}</span>
                        <span className="text-[var(--text-secondary)]">
                          {a.institution
                            ? t('follow.author_facts', {
                                institution: a.institution,
                                works: a.worksCount,
                                cited: a.citedByCount.toLocaleString(),
                              })
                            : t('follow.author_facts_none', {
                                works: a.worksCount,
                                cited: a.citedByCount.toLocaleString(),
                              })}
                        </span>
                        {a.orcid && (
                          <span className="text-[var(--text-secondary)]">
                            {t('follow.orcid', { orcid: a.orcid })}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          )}

          {kind === 'topic' && (
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                {t('follow.topic_words')}
                <input
                  className={field}
                  value={topicWords}
                  onChange={(e) => setTopicWords(e.target.value)}
                  data-testid="follow-topic-words"
                />
              </label>
              <p className="text-xs text-[var(--text-secondary)]">{t('follow.find_topic_cost')}</p>
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || !topicWords.trim()}
                  onClick={() => void findTopics()}
                  data-testid="follow-find-topic"
                >
                  {t('follow.find_topic')}
                </Button>
              </div>
              {topics && (
                <fieldset className="flex flex-col gap-1">
                  <legend className="text-xs font-medium">{t('follow.pick_topic')}</legend>
                  {topics.map((topic) => (
                    <label
                      key={topic.id}
                      className="flex items-start gap-2 rounded border border-[var(--border)] p-2"
                    >
                      <input
                        type="radio"
                        name="follow-topic"
                        checked={openalexId === topic.id}
                        onChange={() => {
                          setOpenalexId(topic.id);
                          setLabel(topic.name);
                        }}
                        data-testid="follow-topic-choice"
                      />
                      <span className="flex flex-col text-xs">
                        <span className="font-medium">{topic.name}</span>
                        <span className="text-[var(--text-secondary)]">
                          {t('follow.topic_facts', {
                            field: topic.field ?? '',
                            works: topic.worksCount.toLocaleString(),
                          })}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          )}

          {kind === 'seed' && (
            <p className="text-xs text-[var(--text-secondary)]">{t('follow.resolving')}</p>
          )}

          {kind === 'search' && (
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                {t('follow.search_words')}
                <input
                  className={field}
                  value={words}
                  onChange={(e) => {
                    setWords(e.target.value);
                    if (!label || label === words) setLabel(e.target.value);
                  }}
                  data-testid="follow-search-words"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <label className="flex flex-col gap-1">
                  {t('follow.year_from')}
                  <input
                    className={`${field} w-24`}
                    inputMode="numeric"
                    value={yearFrom}
                    onChange={(e) => setYearFrom(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  {t('follow.year_to')}
                  <input
                    className={`${field} w-24`}
                    inputMode="numeric"
                    value={yearTo}
                    onChange={(e) => setYearTo(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  {t('follow.work_type')}
                  <select
                    className={field}
                    value={workType}
                    onChange={(e) => setWorkType(e.target.value)}
                  >
                    {TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {t(type.label)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}

          <label className="flex flex-col gap-1">
            {t('follow.label')}
            <input
              className={field}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              data-testid="follow-label"
            />
          </label>

          <p className="text-xs text-[var(--text-secondary)]" data-testid="follow-how-often">
            {t('follow.how_often')}
          </p>
          <p className="text-xs text-[var(--text-secondary)]" data-testid="follow-no-email">
            {t('follow.no_email')}
          </p>

          {schedule && !schedule.offered && (
            <div className="rounded border border-[var(--border)] p-2" data-testid="follow-offer">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={turnOn}
                  onChange={(e) => setTurnOn(e.target.checked)}
                  data-testid="follow-offer-switch"
                />
                <span className="flex flex-col text-xs">
                  <span className="font-medium">{t('follow.offer_yes')}</span>
                  <span className="text-[var(--text-secondary)]">{t('follow.offer_body')}</span>
                </span>
              </label>
            </div>
          )}

          {problem && (
            <p role="alert" className="rounded border border-[var(--border-strong)] p-2 text-xs">
              {problem}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('follow.cancel')}
          </Button>
          <Button
            disabled={!ready || busy}
            onClick={() => void create()}
            data-testid="follow-create"
          >
            {t('follow.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
