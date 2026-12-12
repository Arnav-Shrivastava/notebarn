// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Textarea,
  useToast,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { aiMessage } from '../ai/aiMessage';
import { notifyStudyChanged } from './studyEvents';

interface MakeCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  annotationId: string;
  /** The highlight's words: they are the answer. */
  highlightText: string;
  pageNumber: number;
}

/**
 * "Make a study card": the person writes the question and the highlight is the answer. It works
 * on every plan, offline and with no account: nothing here leaves the computer.
 */
export function MakeCardDialog({
  open,
  onOpenChange,
  workspaceId,
  annotationId,
  highlightText,
  pageNumber,
}: MakeCardDialogProps) {
  const { toast } = useToast();
  const [question, setQuestion] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const fieldId = React.useId();

  React.useEffect(() => {
    if (open) {
      setQuestion('');
      setError(null);
    }
  }, [open]);

  const make = async () => {
    if (!question.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const card = await ipc.makeCardFromHighlight(workspaceId, annotationId, question, null);
      const decks = await ipc.listStudyDecks(workspaceId, new Date().toISOString());
      const deck = decks.find((d) => d.id === card.deckId);
      notifyStudyChanged();
      toast({
        title: t('study.made'),
        description: t('study.made_in', { deck: deck?.name ?? '' }),
      });
      onOpenChange(false);
    } catch (failure) {
      setError(aiMessage(failure, t('study.make_failed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-lg" data-testid="make-card-dialog">
        <DialogHeader>
          <DialogTitle>{t('study.make_title')}</DialogTitle>
          <DialogDescription>{t('study.make_description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor={fieldId} className="text-xs font-medium text-text-primary">
              {t('study.question')}
            </label>
            <Textarea
              id={fieldId}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void make();
                }
              }}
              placeholder={t('study.question_placeholder')}
              maxLength={1000}
              autoFocus
              data-testid="make-card-question"
            />
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-text-primary">
              {t('study.answer_highlight')} · {t('study.page', { page: pageNumber })}
            </p>
            <blockquote
              className="max-h-40 overflow-y-auto rounded-md border border-border bg-hover p-2 text-xs text-text-primary"
              data-testid="make-card-answer"
            >
              {highlightText}
            </blockquote>
          </div>
          {error ? (
            <p role="alert" className="text-xs text-text-primary" data-testid="make-card-error">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            {t('study.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void make()}
            disabled={!question.trim() || busy}
            data-testid="make-card-go"
          >
            {t('study.make_go')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
