// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import { Archive, HardDrive, Sparkles } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { UnsignedBuildNote } from '../UnsignedBuildNote';

interface WelcomeDialogProps {
  isOpen: boolean;
  onChooseSample: () => Promise<void>;
  onChooseEmpty: () => Promise<void>;
  /** Called first when the person ticked "Check for new versions". */
  onAllowUpdateChecks: () => Promise<void>;
}

const FACTS = [
  { icon: HardDrive, title: 'welcome.local_title', body: 'welcome.local_body' },
  { icon: Archive, title: 'welcome.backups_title', body: 'welcome.backups_body' },
  { icon: Sparkles, title: 'welcome.ai_title', body: 'welcome.ai_body' },
] as const;

/**
 * Shown once, on a brand-new workspace: where the work is kept, how it is backed up and that AI is
 * a choice, then a library of samples or an empty one.
 */
export function WelcomeDialog({
  isOpen,
  onChooseSample,
  onChooseEmpty,
  onAllowUpdateChecks,
}: WelcomeDialogProps) {
  // Off until ticked.
  const [checkUpdates, setCheckUpdates] = React.useState(false);
  const [busy, setBusy] = React.useState<'sample' | 'empty' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const run = async (kind: 'sample' | 'empty', action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      if (checkUpdates) await onAllowUpdateChecks();
      await action();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('welcome.failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={isOpen}>
      <DialogContent
        className="max-h-[85vh] max-w-md overflow-y-auto"
        data-testid="welcome-dialog"
        hideClose
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t('welcome.title')}</DialogTitle>
          <DialogDescription>{t('welcome.intro')}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-3">
          {FACTS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
              <div>
                <h3 className="text-sm font-semibold text-text-primary">{t(title)}</h3>
                <p className="text-sm text-text-secondary">{t(body)}</p>
              </div>
            </li>
          ))}
        </ul>
        <UnsignedBuildNote />
        <label className="flex cursor-pointer gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1 shrink-0"
            checked={checkUpdates}
            disabled={busy !== null}
            onChange={(e) => setCheckUpdates(e.target.checked)}
          />
          <span>
            <span className="font-semibold text-text-primary">{t('welcome.updates_label')}</span>
            <span className="block text-text-secondary">{t('welcome.updates_help')}</span>
          </span>
        </label>
        <p className="text-sm text-text-primary">{t('welcome.sample_question')}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="ghost"
            disabled={busy !== null}
            onClick={() => void run('empty', onChooseEmpty)}
          >
            {busy === 'empty' ? t('welcome.setting_up') : t('welcome.start_empty')}
          </Button>
          <Button
            variant="primary"
            disabled={busy !== null}
            onClick={() => void run('sample', onChooseSample)}
          >
            {busy === 'sample' ? t('welcome.adding_samples') : t('welcome.try_samples')}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
