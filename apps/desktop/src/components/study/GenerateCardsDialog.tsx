// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { LibraryHighlightItem, StudyFormat } from '@notebarn/core';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { AiPreviewDialog } from '../ai/AiPreviewDialog';
import { aiMessage } from '../ai/aiMessage';
import { notifyStudyChanged } from './studyEvents';

interface GenerateCardsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  deckId: string;
}

type From = 'highlights' | 'pages';

interface Paper {
  id: string;
  title: string;
}

const MAX_HIGHLIGHTS = 40;

/** Why AI is off here, or null. Reads the switches on this computer; sends nothing. */
async function offReason(workspaceId: string): Promise<string | null> {
  try {
    const settings = await ipc.getAiSettings(workspaceId);
    if (!settings.appEnabled) return t('writing.off_app');
    if (!settings.workspace.aiEnabled) return t('writing.off_workspace');
    return null;
  } catch {
    return t('writing.off_unknown');
  }
}

/**
 * Make cards with AI: choose highlights or a paper's pages, flashcards or a quiz, and how many.
 * "Review what will be sent" shows the preview; nothing leaves the computer before it is approved.
 * The cards come back as drafts under "Check before studying".
 */
export function GenerateCardsDialog({
  open,
  onOpenChange,
  workspaceId,
  deckId,
}: GenerateCardsDialogProps) {
  const [off, setOff] = React.useState<string | null | undefined>(undefined);
  const [from, setFrom] = React.useState<From>('highlights');
  const [papers, setPapers] = React.useState<Paper[]>([]);
  const [highlights, setHighlights] = React.useState<LibraryHighlightItem[]>([]);
  const [paperId, setPaperId] = React.useState('');
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [firstPage, setFirstPage] = React.useState('');
  const [lastPage, setLastPage] = React.useState('');
  const [format, setFormat] = React.useState<StudyFormat>('flashcards');
  const [count, setCount] = React.useState('8');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<import('@notebarn/core').Preview | null>(null);
  const ids = React.useId();

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    setError(null);
    setResult(null);
    setPreview(null);
    setPicked(new Set());
    setOff(undefined);
    void (async () => {
      const reason = await offReason(workspaceId);
      if (!active) return;
      setOff(reason);
      try {
        const [items, all] = await Promise.all([
          ipc.listItems(workspaceId),
          ipc.listAllAnnotations(),
        ]);
        if (!active) return;
        setPapers(items.map((i) => ({ id: i.id, title: i.title })));
        setHighlights(
          all.filter(
            (h) =>
              h.workspaceId === workspaceId &&
              h.annotationType === 'highlight' &&
              h.referenceId &&
              h.text?.trim(),
          ),
        );
      } catch (failure) {
        if (active) setError(aiMessage(failure, t('study.load_failed')));
      }
    })();
    return () => {
      active = false;
    };
  }, [open, workspaceId]);

  const withHighlights = papers.filter((p) => highlights.some((h) => h.referenceId === p.id));
  const choices = from === 'highlights' ? withHighlights : papers;
  const chosenPaper = choices.some((p) => p.id === paperId) ? paperId : (choices[0]?.id ?? '');
  const shown = highlights.filter((h) => h.referenceId === chosenPaper);

  const toggle = (id: string, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const selectAll = () =>
    setPicked(new Set(shown.slice(0, MAX_HIGHLIGHTS).map((h) => h.annotationId)));

  const pageNumber = (text: string) => {
    const n = Number.parseInt(text, 10);
    return Number.isFinite(n) && n >= 1 ? n : null;
  };

  const countNumber = Math.min(15, Math.max(1, Number.parseInt(count, 10) || 0));
  const ready =
    off === null &&
    !busy &&
    (from === 'highlights' ? picked.size > 0 : chosenPaper !== '') &&
    Number.parseInt(count, 10) >= 1;

  const finish = (generated: { added: number; dropped: number }) => {
    setPreview(null);
    notifyStudyChanged();
    const done =
      generated.added === 1
        ? t('study.ai_done_one')
        : t('study.ai_done', { count: generated.added });
    setResult(
      generated.dropped > 0
        ? `${done} ${t('study.ai_dropped', { count: generated.dropped })}`
        : done,
    );
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const outcome = await ipc.generateStudyCards(
        workspaceId,
        deckId,
        from === 'highlights'
          ? { type: 'highlights', annotationIds: [...picked].slice(0, MAX_HIGHLIGHTS) }
          : {
              type: 'paper',
              referenceId: chosenPaper,
              firstPage: pageNumber(firstPage),
              lastPage: pageNumber(lastPage),
            },
        format,
        countNumber,
      );
      if (outcome.status === 'needs_consent') setPreview(outcome.preview);
      else finish(outcome.generated);
    } catch (failure) {
      setError(aiMessage(failure, t('study.ai_failed')));
    } finally {
      setBusy(false);
    }
  };

  const approve = async (dontAskAgain: boolean) => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await ipc.confirmStudyGeneration(preview.id, dontAskAgain);
      if (outcome.status === 'done') finish(outcome.generated);
    } catch (failure) {
      setPreview(null);
      setError(aiMessage(failure, t('study.ai_failed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
        <DialogContent className="max-w-xl" data-testid="study-ai-dialog">
          <DialogHeader>
            <DialogTitle>{t('study.ai_title')}</DialogTitle>
            <DialogDescription>{t('study.ai_description')}</DialogDescription>
          </DialogHeader>

          {off ? (
            <div className="rounded-md border border-border p-3 text-xs" data-testid="study-ai-off">
              <p className="font-medium text-text-primary">{t('study.ai_off_title')}</p>
              <p className="mt-1 text-text-secondary">{off}</p>
              <p className="mt-1 text-text-secondary">{t('study.ai_off_hint')}</p>
            </div>
          ) : null}

          {result ? (
            <p role="status" className="text-sm text-text-primary" data-testid="study-ai-result">
              {result}
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <fieldset className="space-y-1">
                <legend className="font-medium text-text-primary">{t('study.ai_from')}</legend>
                <div className="flex gap-4">
                  {(
                    [
                      ['highlights', t('study.ai_from_highlights')],
                      ['pages', t('study.ai_from_pages')],
                    ] as const
                  ).map(([value, label]) => (
                    <label key={value} className="flex items-center gap-1.5 text-text-primary">
                      <input
                        type="radio"
                        name={`${ids}-from`}
                        checked={from === value}
                        onChange={() => {
                          setFrom(value);
                          setPicked(new Set());
                        }}
                        data-testid={`study-ai-from-${value}`}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>

              {choices.length === 0 ? (
                <p className="text-text-secondary" data-testid="study-ai-none">
                  {t('study.ai_no_highlights')}
                </p>
              ) : (
                <div className="space-y-1">
                  <label htmlFor={`${ids}-paper`} className="font-medium text-text-primary">
                    {t('study.ai_paper')}
                  </label>
                  <select
                    id={`${ids}-paper`}
                    value={chosenPaper}
                    onChange={(event) => {
                      setPaperId(event.target.value);
                      setPicked(new Set());
                    }}
                    className="block w-full rounded-md border border-border bg-surface px-2 py-1.5 text-text-primary"
                    data-testid="study-ai-paper"
                  >
                    {choices.map((paper) => (
                      <option key={paper.id} value={paper.id}>
                        {paper.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {from === 'highlights' && shown.length > 0 ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-text-primary">
                      {t('study.ai_highlights')}
                    </span>
                    <span className="flex items-center gap-2 text-text-secondary">
                      {t('study.ai_selected', { count: picked.size })}
                      <Button variant="ghost" size="sm" onClick={selectAll}>
                        {t('study.ai_select_all')}
                      </Button>
                    </span>
                  </div>
                  <ul
                    className="max-h-48 space-y-2 overflow-y-auto rounded-md border border-border p-2"
                    data-testid="study-ai-highlights"
                  >
                    {shown.map((h) => {
                      const boxId = `${ids}-${h.annotationId}`;
                      return (
                        <li key={h.annotationId} className="flex items-start gap-2">
                          <Checkbox
                            id={boxId}
                            checked={picked.has(h.annotationId)}
                            onCheckedChange={(on) => toggle(h.annotationId, on === true)}
                            data-testid="study-ai-highlight"
                          />
                          <label htmlFor={boxId} className="text-text-primary">
                            <span className="text-text-secondary">
                              {t('generateCardsDialog.p', { pageNumber: h.pageNumber })}{' '}
                            </span>
                            {h.text}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {from === 'pages' && choices.length > 0 ? (
                <div className="space-y-1">
                  <div className="flex gap-3">
                    <div className="space-y-1">
                      <label htmlFor={`${ids}-first`} className="font-medium text-text-primary">
                        {t('study.ai_first_page')}
                      </label>
                      <Input
                        id={`${ids}-first`}
                        inputMode="numeric"
                        value={firstPage}
                        onChange={(event) => setFirstPage(event.target.value)}
                        className="w-24"
                        data-testid="study-ai-first"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`${ids}-last`} className="font-medium text-text-primary">
                        {t('study.ai_last_page')}
                      </label>
                      <Input
                        id={`${ids}-last`}
                        inputMode="numeric"
                        value={lastPage}
                        onChange={(event) => setLastPage(event.target.value)}
                        className="w-24"
                        data-testid="study-ai-last"
                      />
                    </div>
                  </div>
                  <p className="text-text-secondary">{t('study.ai_pages_hint')}</p>
                </div>
              ) : null}

              <div className="flex gap-4">
                <div className="space-y-1">
                  <label htmlFor={`${ids}-format`} className="font-medium text-text-primary">
                    {t('study.ai_kind')}
                  </label>
                  <select
                    id={`${ids}-format`}
                    value={format}
                    onChange={(event) => setFormat(event.target.value as StudyFormat)}
                    className="block rounded-md border border-border bg-surface px-2 py-1.5 text-text-primary"
                    data-testid="study-ai-format"
                  >
                    <option value="flashcards">{t('study.ai_flashcards')}</option>
                    <option value="quiz">{t('study.ai_quiz')}</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${ids}-count`} className="font-medium text-text-primary">
                    {t('study.ai_count')}
                  </label>
                  <Input
                    id={`${ids}-count`}
                    inputMode="numeric"
                    value={count}
                    onChange={(event) => setCount(event.target.value)}
                    className="w-20"
                    data-testid="study-ai-count"
                  />
                </div>
              </div>
            </div>
          )}

          {error ? (
            <p role="alert" className="text-xs text-text-primary" data-testid="study-ai-error">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            {result ? (
              <Button
                variant="primary"
                onClick={() => onOpenChange(false)}
                data-testid="study-ai-close"
              >
                {t('study.ai_close')}
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
                  {t('study.cancel')}
                </Button>
                <Button
                  variant="primary"
                  disabled={!ready}
                  onClick={() => void start()}
                  data-testid="study-ai-go"
                >
                  {busy ? t('study.ai_working') : t('study.ai_preview')}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AiPreviewDialog
        preview={preview}
        busy={busy}
        onConfirm={(dontAskAgain) => void approve(dontAskAgain)}
        onCancel={() => setPreview(null)}
      />
    </>
  );
}
