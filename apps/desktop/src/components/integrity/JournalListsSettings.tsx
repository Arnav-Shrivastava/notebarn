// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { DoajDownloadPlan, JournalList } from '@notebarn/core';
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
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { errorMessage } from './errorMessage';

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);

/**
 * Settings, Online lookups, Journal lists: the lists on this computer, the DOAJ download and
 * importing a list of the person's own. Notebarn ships with no list.
 */
export function JournalListsSettings() {
  const [lists, setLists] = React.useState<JournalList[]>([]);
  const [plan, setPlan] = React.useState<DoajDownloadPlan | null>(null);
  const [removing, setRemoving] = React.useState<JournalList | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [name, setName] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [date, setDate] = React.useState('');
  const fileInput = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    try {
      setLists(await ipc.listJournalLists());
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
      await load();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const askToDownload = () =>
    void run(async () => {
      setPlan(await ipc.planDoajDownload());
      return null;
    });

  const download = () => {
    setPlan(null);
    void run(async () => {
      const list = await ipc.downloadDoajList();
      return t('journal_lists.downloaded', { count: list.rowCount, date: list.listDate });
    });
  };

  const importList = () =>
    void run(async () => {
      if (!file) return t('journal_lists.choose_file_first');
      const result = await ipc.importJournalList({
        name,
        sourceUrl: address,
        listDate: date,
        content: await file.text(),
      });
      setFile(null);
      setName('');
      setAddress('');
      setDate('');
      if (fileInput.current) fileInput.current.value = '';
      return t('journal_lists.imported', {
        count: result.list.rowCount,
        skipped: result.skipped,
      });
    });

  return (
    <section
      className="space-y-3"
      aria-labelledby="journal-lists-title"
      data-testid="journal-lists"
    >
      <h4 id="journal-lists-title" className="text-sm font-semibold text-text-primary">
        {t('journal_lists.title')}
      </h4>
      <p className="text-xs text-text-secondary">{t('journal_lists.intro')}</p>

      {lists.length === 0 ? (
        <p className="text-xs text-text-secondary">{t('journal_lists.none')}</p>
      ) : (
        <ul className="space-y-2">
          {lists.map((list) => (
            <li
              key={list.id}
              className="space-y-1 rounded border border-border p-2 text-xs"
              data-testid="journal-list"
              data-kind={list.kind}
            >
              <p className="font-medium text-text-primary">{list.name}</p>
              <p className="break-words text-text-secondary">
                {t(
                  list.kind === 'doaj'
                    ? 'journal_lists.how_downloaded'
                    : 'journal_lists.how_imported',
                  { date: list.addedAt.slice(0, 10) },
                )}{' '}
                {t('journal_lists.source', {
                  address: list.sourceUrl || t('source.no_address'),
                })}
              </p>
              <p className="text-text-secondary">
                {t('journal_lists.dated', { date: list.listDate, count: list.rowCount })}
              </p>
              {list.rowsWithIssn === 0 ? (
                <p className="text-text-secondary">{t('journal_lists.names_only')}</p>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={t('journal_lists.remove_named', { name: list.name })}
                onClick={() => setRemoving(list)}
              >
                {t('journal_lists.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-1">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={askToDownload}
          data-testid="doaj-download"
        >
          {t('journal_lists.download_doaj')}
        </Button>
        <p className="text-xs text-text-secondary">{t('journal_lists.doaj_attribution')}</p>
      </div>

      <fieldset className="space-y-2 rounded border border-border p-2 text-xs">
        <legend className="px-1 font-medium text-text-primary">
          {t('journal_lists.import_title')}
        </legend>
        <p className="text-text-secondary">{t('journal_lists.import_help')}</p>
        <label className="block space-y-1">
          <span className="text-text-primary">{t('journal_lists.file')}</span>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            className="block w-full text-text-secondary"
            data-testid="journal-list-file"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-text-primary">{t('journal_lists.name')}</span>
          <Input
            value={name}
            maxLength={120}
            className="h-8 text-xs"
            data-testid="journal-list-name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-text-primary">{t('journal_lists.address')}</span>
          <Input
            value={address}
            maxLength={500}
            className="h-8 text-xs"
            data-testid="journal-list-address"
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-text-primary">{t('journal_lists.date')}</span>
          <Input
            type="date"
            value={date}
            className="h-8 text-xs"
            data-testid="journal-list-date"
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || !file || !name.trim() || !date}
          onClick={importList}
          data-testid="journal-list-import"
        >
          {t('journal_lists.import')}
        </Button>
      </fieldset>

      {message ? (
        <p className="text-xs text-text-primary" data-testid="journal-lists-message">
          {message}
        </p>
      ) : null}

      <Dialog open={plan !== null} onOpenChange={(open) => !open && setPlan(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('journal_lists.confirm_title')}</DialogTitle>
            <DialogDescription>
              {t('journal_lists.confirm_text', {
                host: plan?.host ?? '',
                fileHost: plan?.fileHost ?? '',
                size: plan?.sizeBytes
                  ? t('journal_lists.size', { size: megabytes(plan.sizeBytes) })
                  : t('journal_lists.size_unknown'),
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPlan(null)}>
              {t('verify.cancel')}
            </Button>
            <Button onClick={download} data-testid="doaj-download-confirm">
              {t('journal_lists.confirm_button')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {t('journal_lists.remove_title', { name: removing?.name ?? '' })}
            </DialogTitle>
            <DialogDescription>{t('journal_lists.remove_text')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {t('verify.cancel')}
            </Button>
            <Button
              data-testid="journal-list-remove-confirm"
              onClick={() => {
                const id = removing?.id;
                setRemoving(null);
                if (!id) return;
                void run(async () => {
                  await ipc.removeJournalList(id);
                  return t('journal_lists.removed');
                });
              }}
            >
              {t('journal_lists.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
