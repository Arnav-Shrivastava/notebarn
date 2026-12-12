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
  Input,
} from '@notebarn/ui';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { errorMessage } from './errorMessage';

const REASONS = ['i_checked_it', 'not_in_these_services', 'my_own_source', 'other'] as const;

/**
 * Dismisses one flag in one click, with or without a reason. The flag stays hidden until the
 * reference's compared fields change.
 */
export function DismissDialog({
  open,
  onOpenChange,
  referenceId,
  onDismissed,
  onConfirm,
  help,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  referenceId: string;
  onDismissed: () => void | Promise<void>;
  /** Dismisses something other than a verification flag. */
  onConfirm?: (reasonCode: string, reasonText: string | undefined) => Promise<unknown>;
  /** Replaces the sentence saying when the flag comes back. */
  help?: string;
}) {
  const [reason, setReason] = React.useState<string>('');
  const [text, setText] = React.useState('');
  const [problem, setProblem] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setReason('');
      setText('');
      setProblem(null);
    }
  }, [open]);

  const dismiss = async () => {
    try {
      const note = text.trim() || undefined;
      if (onConfirm) await onConfirm(reason || 'other', note);
      else await ipc.dismissVerification(referenceId, reason || 'other', note);
      onOpenChange(false);
      await onDismissed();
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('verify.dismiss_title')}</DialogTitle>
          <DialogDescription>{help ?? t('verify.dismiss_help')}</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-text-primary">
            {t('verify.dismiss_reason')}
          </legend>
          {[{ id: '', key: 'verify.reason_none' as MessageKey }]
            .concat(REASONS.map((id) => ({ id, key: `verify.reason_${id}` as MessageKey })))
            .map((option) => (
              <label key={option.id} className="flex items-center gap-2 text-xs">
                <input
                  type="radio"
                  name="dismiss-reason"
                  value={option.id}
                  checked={reason === option.id}
                  onChange={() => setReason(option.id)}
                />
                {t(option.key)}
              </label>
            ))}
        </fieldset>
        <label className="block space-y-1 text-xs">
          <span className="font-medium text-text-primary">{t('verify.dismiss_note')}</span>
          <Input
            value={text}
            maxLength={500}
            onChange={(event) => setText(event.target.value)}
            className="h-8 text-xs"
            data-testid="dismiss-note"
          />
        </label>
        {problem ? <p className="text-xs text-danger">{problem}</p> : null}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('verify.cancel')}
          </Button>
          <Button onClick={() => void dismiss()} data-testid="dismiss-confirm">
            {t('verify.dismiss_confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
