// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ImportPlan, ImportSource } from '@notebarn/core';
import { parseNotionExport, parseObsidianVault } from '@notebarn/core';
import { Button } from '@notebarn/ui';
import * as React from 'react';
import {
  buildWorkspaceExport,
  downloadBytes,
  type ExportFormat,
} from '../../lib/export/exportWorkspace';
import { t } from '../../lib/i18n';
import { type ImportOutcome, type ImportProgress, runImport } from '../../lib/import/runImport';
import { sourceFromFolder, sourceFromZip } from '../../lib/import/sources';
import { listText } from '../../lib/listText';

type Kind = 'notion' | 'obsidian';

type State =
  | { step: 'choose' }
  | { step: 'reading'; kind: Kind }
  | { step: 'preview'; kind: Kind; plan: ImportPlan; source: ImportSource }
  | { step: 'importing'; kind: Kind; progress: ImportProgress }
  | { step: 'done'; kind: Kind; outcome: ImportOutcome }
  | { step: 'failed'; message: string };

const TYPE_LABEL: Record<string, string> = {
  text: 'text',
  number: 'number',
  checkbox: 'checkbox',
  date: 'date',
  url: t('importExportSettings.web_address'),
  email: 'email',
  select: t('importExportSettings.single_choice'),
  multi_select: t('importExportSettings.multiple_choice'),
};
const SHOWN = 15;

interface ImportExportSettingsProps {
  workspaceId?: string;
  /** Opens a page, and lets the app refresh its page list. */
  onOpenPage?: (pageId: string) => void;
}

/** Import from Notion or Obsidian, and export the workspace. */
export function ImportExportSettings({ workspaceId, onOpenPage }: ImportExportSettingsProps) {
  const [state, setState] = React.useState<State>({ step: 'choose' });
  const [exporting, setExporting] = React.useState<ExportFormat | null>(null);
  const [exportMessage, setExportMessage] = React.useState<string | null>(null);

  const read = async (kind: Kind, open: () => Promise<ImportSource>) => {
    setState({ step: 'reading', kind });
    try {
      const source = await open();
      const plan =
        kind === 'notion' ? await parseNotionExport(source) : await parseObsidianVault(source);
      if (plan.pages.length === 0 && plan.databases.length === 0) {
        setState({
          step: 'failed',
          message:
            kind === 'notion'
              ? t('importExportSettings.no_pages_were_found_in_that')
              : t('importExportSettings.no_notes_were_found_in_that'),
        });
        return;
      }
      setState({ step: 'preview', kind, plan, source });
    } catch (e) {
      setState({
        step: 'failed',
        message:
          e instanceof Error ? e.message : t('importExportSettings.that_could_not_be_read_nothing'),
      });
    }
  };

  const start = async (kind: Kind, plan: ImportPlan, source: ImportSource) => {
    if (!workspaceId) return;
    setState({
      step: 'importing',
      kind,
      progress: { done: 0, total: 1, label: t('importExportSettings.starting') },
    });
    try {
      const outcome = await runImport(plan, source, workspaceId, (progress) =>
        setState({ step: 'importing', kind, progress }),
      );
      setState({ step: 'done', kind, outcome });
    } catch (e) {
      setState({
        step: 'failed',
        message:
          e instanceof Error
            ? e.message
            : t('importExportSettings.the_import_failed_and_was_taken'),
      });
    }
  };

  const runExport = async (format: ExportFormat) => {
    if (!workspaceId) return;
    setExporting(format);
    setExportMessage(null);
    try {
      const built = await buildWorkspaceExport(workspaceId, format);
      downloadBytes(built.bytes, built.summary.filename, built.mime);
      setExportMessage(
        t('workspace.exported', {
          file: built.summary.filename,
          pages: t('count.pages', { count: built.summary.pages }),
          databases: t('count.databases', { count: built.summary.databases }),
          files: t('count.files', { count: built.summary.assets }),
        }),
      );
    } catch (e) {
      setExportMessage(
        e instanceof Error && e.message
          ? e.message
          : t('importExportSettings.the_export_failed_nothing_was_changed'),
      );
    } finally {
      setExporting(null);
    }
  };

  const reset = () => setState({ step: 'choose' });

  return (
    <div className="space-y-6" data-testid="import-export-settings">
      <div>
        <h4 className="text-sm font-semibold text-text-primary">
          {t('importExportSettings.import')}
        </h4>
        <p className="text-xs text-text-tertiary">
          {t('importExportSettings.bring_in_notes_from_notion_or')}
        </p>
      </div>

      {state.step === 'choose' || state.step === 'reading' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block cursor-pointer rounded-md border border-border p-3 text-xs hover:bg-hover focus-within:ring-2 focus-within:ring-[var(--focus-ring)]">
            <span className="block text-sm font-medium text-text-primary">
              {t('importExportSettings.import_from_notion')}
            </span>
            <span className="mb-2 block text-text-secondary">
              {t('importExportSettings.choose_the_zip_from_notions_export')}
            </span>
            <input
              type="file"
              accept=".zip,application/zip"
              data-testid="import-notion-file"
              disabled={state.step === 'reading'}
              aria-label={t('importExportSettings.import_from_notion_choose_a_zip')}
              className="block w-full text-xs"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void read('notion', () => sourceFromZip(file));
                e.target.value = '';
              }}
            />
          </label>
          <label className="block cursor-pointer rounded-md border border-border p-3 text-xs hover:bg-hover focus-within:ring-2 focus-within:ring-[var(--focus-ring)]">
            <span className="block text-sm font-medium text-text-primary">
              {t('importExportSettings.import_obsidian_vault')}
            </span>
            <span className="mb-2 block text-text-secondary">
              {t('importExportSettings.choose_the_top_folder_of_your')}
            </span>
            <input
              type="file"
              // @ts-expect-error webkitdirectory is a widely supported non-standard attribute
              webkitdirectory=""
              multiple
              data-testid="import-obsidian-folder"
              disabled={state.step === 'reading'}
              aria-label={t('importExportSettings.import_obsidian_vault_choose_a_folder')}
              className="block w-full text-xs"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length > 0) void read('obsidian', async () => sourceFromFolder(files));
                e.target.value = '';
              }}
            />
          </label>
        </div>
      ) : null}

      {state.step === 'reading' ? (
        <p role="status" className="text-xs text-text-secondary">
          {t('importExportSettings.reading_the')} {state.kind === 'notion' ? 'export' : 'vault'}…
        </p>
      ) : null}

      {state.step === 'preview' ? (
        <section
          aria-label={t('importExportSettings.import_preview')}
          data-testid="import-preview"
          className="space-y-3 rounded-md border border-border bg-sidebar/30 p-4 text-xs"
        >
          <h5 className="text-sm font-semibold text-text-primary">
            {t('importExportSettings.ready_to_import_from')}{' '}
            {state.kind === 'notion' ? 'Notion' : 'Obsidian'}
          </h5>
          <ul className="space-y-1 text-text-secondary" data-testid="import-counts">
            <li>
              {listText([
                t('count.pages', {
                  count: state.plan.pages.filter((p) => p.kind === 'page').length,
                }),
                ...(state.plan.pages.some((p) => p.kind === 'folder')
                  ? [
                      t('count.folders', {
                        count: state.plan.pages.filter((p) => p.kind === 'folder').length,
                      }),
                    ]
                  : []),
              ])}
            </li>
            <li>
              {t('workspace.databases_with', {
                databases: t('count.databases', { count: state.plan.databases.length }),
                rows: t('count.rows', {
                  count: state.plan.databases.reduce((n, d) => n + d.rows.length, 0),
                  n: state.plan.databases.reduce((n, d) => n + d.rows.length, 0),
                }),
              })}
            </li>
            <li>{t('count.attachments', { count: state.plan.attachments.length })}</li>
          </ul>

          {state.plan.databases.length > 0 ? (
            <div>
              <p className="mb-1 font-medium text-text-primary">
                {t('importExportSettings.properties_found')}
              </p>
              {state.plan.databases.map((db) => (
                <div key={db.key} className="mb-2" data-testid="import-database">
                  <p className="text-text-primary">{db.title}</p>
                  <p className="text-text-secondary">
                    {db.columns
                      .map(
                        (c, i) =>
                          `${c.name} (${i === 0 ? 'title' : (TYPE_LABEL[c.type] ?? c.type)})`,
                      )
                      .join(', ')}
                  </p>
                </div>
              ))}
              <p className="text-text-tertiary">
                {t('importExportSettings.notion_does_not_export_column_types')}
              </p>
            </div>
          ) : null}

          {state.plan.unmapped.length > 0 ? (
            <div data-testid="import-unmapped">
              <p className="mb-1 font-medium text-text-primary">
                {t('importExportSettings.not_imported_as_they_were')}
              </p>
              <ul className="list-disc pl-5 text-text-secondary">
                {state.plan.unmapped.slice(0, SHOWN).map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
              {state.plan.unmapped.length > SHOWN ? (
                <p className="text-text-tertiary">
                  {t('importExportSettings.and_more', {
                    value: state.plan.unmapped.length - SHOWN,
                  })}
                </p>
              ) : null}
            </div>
          ) : null}

          {state.plan.warnings.length > 0 ? (
            <div data-testid="import-warnings">
              <p className="mb-1 font-medium text-text-primary">
                {t('importExportSettings.warnings')}
              </p>
              <ul className="list-disc pl-5 text-text-secondary">
                {state.plan.warnings.slice(0, SHOWN).map((w) => (
                  <li key={`${w.path ?? ''}${w.message}`}>{w.message}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="text-text-tertiary">{t('importExportSettings.images_up_to_5_mb_are')}</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void start(state.kind, state.plan, state.source)}>
              {t('importExportSettings.import')}
            </Button>
            <Button size="sm" variant="ghost" onClick={reset}>
              {t('importExportSettings.cancel')}
            </Button>
          </div>
        </section>
      ) : null}

      {state.step === 'importing' ? (
        <div className="space-y-2" data-testid="import-progress">
          <progress
            className="h-2 w-full"
            aria-label={t('importExportSettings.import_progress')}
            value={state.progress.done}
            max={Math.max(state.progress.total, 1)}
          />
          <p role="status" className="text-xs text-text-secondary">
            {t('importExportSettings.importing_of', {
              done: state.progress.done,
              total: state.progress.total,
              label: state.progress.label,
            })}
          </p>
        </div>
      ) : null}

      {state.step === 'done' ? (
        <section
          aria-label={t('importExportSettings.import_result')}
          data-testid="import-result"
          className="space-y-2 rounded-md border border-border bg-sidebar/30 p-4 text-xs"
        >
          <h5 className="text-sm font-semibold text-text-primary">
            {t('importExportSettings.import_finished')}
          </h5>
          <p className="text-text-secondary">
            {t('workspace.imported', {
              pages: t('count.pages', { count: state.outcome.pages }),
              databases: t('count.databases', { count: state.outcome.databases }),
              rows: t('count.rows', { count: state.outcome.rows, n: state.outcome.rows }),
              files: t('count.files', { count: state.outcome.attachmentsCopied }),
              seconds: (state.outcome.milliseconds / 1000).toFixed(1),
              source: state.kind === 'notion' ? 'Notion' : 'Obsidian',
            })}
          </p>
          {state.outcome.unresolved.length > 0 ? (
            <div data-testid="import-unresolved">
              <p className="font-medium text-text-primary">
                {t('workspace.unresolved', { count: state.outcome.unresolved.length })}
              </p>
              <ul className="list-disc pl-5 text-text-secondary">
                {state.outcome.unresolved.slice(0, SHOWN).map((u) => (
                  <li key={`${u.page}${u.kind}${u.target}`}>
                    {t('importExportSettings.in', { target: u.target, page: u.page })}
                  </li>
                ))}
              </ul>
              {state.outcome.unresolved.length > SHOWN ? (
                <p className="text-text-tertiary">
                  {t('importExportSettings.and_more', {
                    value: state.outcome.unresolved.length - SHOWN,
                  })}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-text-secondary" data-testid="import-all-links">
              {t('importExportSettings.every_link_and_file_was_matched')}
            </p>
          )}
          {state.outcome.warnings.length > 0 ? (
            <ul className="list-disc pl-5 text-text-secondary">
              {state.outcome.warnings.slice(0, SHOWN).map((w) => (
                <li key={`${w.path ?? ''}${w.message}`}>{w.message}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex gap-2">
            {onOpenPage ? (
              <Button size="sm" onClick={() => onOpenPage(state.outcome.containerPageId)}>
                {t('importExportSettings.open_the_imported_pages')}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={reset}>
              {t('importExportSettings.import_something_else')}
            </Button>
          </div>
        </section>
      ) : null}

      {state.step === 'failed' ? (
        <div role="alert" className="space-y-2 text-xs" data-testid="import-failed">
          <p className="text-[var(--danger)]">{state.message}</p>
          <Button size="sm" variant="secondary" onClick={reset}>
            {t('importExportSettings.try_again')}
          </Button>
        </div>
      ) : null}

      <div>
        <h4 className="text-sm font-semibold text-text-primary">
          {t('importExportSettings.export')}
        </h4>
        <p className="text-xs text-text-tertiary">
          {t('importExportSettings.save_all_your_pages_as_a')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={!workspaceId || exporting !== null}
          onClick={() => void runExport('markdown')}
        >
          {exporting === 'markdown'
            ? t('importExportSettings.exporting')
            : t('importExportSettings.export_workspace_as_markdown')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!workspaceId || exporting !== null}
          onClick={() => void runExport('html')}
        >
          {exporting === 'html'
            ? t('importExportSettings.exporting')
            : t('importExportSettings.export_workspace_as_html')}
        </Button>
      </div>
      {exportMessage ? (
        <p role="status" className="text-xs text-text-secondary" data-testid="export-message">
          {exportMessage}
        </p>
      ) : null}
    </div>
  );
}
