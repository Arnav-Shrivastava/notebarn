// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Preview } from '@notebarn/core';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';

interface AiPreviewDialogProps {
  /** The preview to show, or null when there is none. */
  preview: Preview | null;
  busy?: boolean;
  /** The person chose Send; `dontAskAgain` is the checkbox. */
  onConfirm: (dontAskAgain: boolean) => void;
  onCancel: () => void;
}

/**
 * "What will be sent": the last thing the person sees before anything leaves the computer. It
 * shows where the text goes, which model, each source and the person's words. "Show exact text"
 * reveals the full request, which is what is sent byte for byte.
 */
export function AiPreviewDialog({
  preview,
  busy = false,
  onConfirm,
  onCancel,
}: AiPreviewDialogProps) {
  const [showExact, setShowExact] = React.useState(false);
  const [dontAsk, setDontAsk] = React.useState(false);
  const previewId = preview?.id;

  // A new preview starts with the details closed and the box unticked.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the preview changes
  React.useEffect(() => {
    setShowExact(false);
    setDontAsk(false);
  }, [previewId]);

  return (
    <Dialog open={preview !== null} onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="max-w-xl" data-testid="ai-preview">
        {preview ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('ai.preview_title')}</DialogTitle>
              <DialogDescription>{t('ai.preview_description')}</DialogDescription>
            </DialogHeader>

            <dl className="space-y-3 text-xs">
              <div>
                <dt className="font-medium text-text-primary">{t('ai.preview_where')}</dt>
                <dd className="text-text-secondary" data-testid="ai-preview-where">
                  {t('ai.preview_to_own_key')}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-text-primary">{t('ai.preview_model')}</dt>
                <dd className="text-text-secondary">{preview.model}</dd>
              </div>
              <div>
                <dt className="font-medium text-text-primary">{t('ai.preview_sources')}</dt>
                <dd className="text-text-secondary">
                  {preview.sources.length === 0 ? (
                    t('ai.preview_no_sources')
                  ) : (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {preview.sources.map((source) => (
                        <li key={`${source.kind}-${source.title}-${source.detail ?? ''}`}>
                          {source.kind}: {source.title}
                          {source.detail ? `, ${source.detail}` : ''} (
                          {t('ai.preview_characters', { count: source.characters })})
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-text-primary">{t('ai.preview_words')}</dt>
                <dd className="whitespace-pre-wrap text-text-secondary">{preview.words}</dd>
              </div>
            </dl>

            {preview.omittedCount > 0 ? (
              <p className="text-xs text-text-secondary" data-testid="ai-preview-omitted">
                {preview.omittedCount === 1
                  ? t('ai.preview_omitted_one')
                  : t('ai.preview_omitted_many', { count: preview.omittedCount })}
              </p>
            ) : null}

            <p className="text-xs text-text-secondary">
              {t('ai.preview_tokens', { count: preview.estimatedTokens })}
            </p>

            <div>
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={showExact}
                aria-controls="ai-preview-exact"
                onClick={() => setShowExact((open) => !open)}
              >
                {showExact ? t('ai.preview_hide_exact') : t('ai.preview_show_exact')}
              </Button>
              {showExact ? (
                <pre
                  id="ai-preview-exact"
                  role="region"
                  aria-label={t('ai.preview_exact_label')}
                  // A scrollable region must be reachable by keyboard.
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable text region
                  tabIndex={0}
                  className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-sidebar/40 p-2 text-[11px] text-text-primary"
                  data-testid="ai-preview-exact"
                >
                  {preview.exactText}
                </pre>
              ) : null}
            </div>

            <label className="flex items-center gap-2 text-xs text-text-primary">
              <Checkbox
                checked={dontAsk}
                onCheckedChange={(checked) => setDontAsk(checked === true)}
                data-testid="ai-preview-dont-ask"
              />
              {t('ai.preview_dont_ask')}
            </label>

            <DialogFooter>
              <Button variant="secondary" size="sm" onClick={onCancel} disabled={busy}>
                {t('ai.preview_cancel')}
              </Button>
              <Button size="sm" onClick={() => onConfirm(dontAsk)} disabled={busy}>
                {busy ? t('ai.preview_sending') : t('ai.preview_send')}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
