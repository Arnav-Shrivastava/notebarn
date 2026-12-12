// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ImportPreview, ImportReport } from '@notebarn/core';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast,
} from '@notebarn/ui';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  UploadCloud,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { listText } from '../../lib/listText';

interface ImportWizardDialogProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  onImportComplete?: () => void;
}

export type ImportFormatType =
  | 'zotero'
  | 'bibtex'
  | 'ris'
  | 'csl-json'
  | 'endnote-xml'
  | 'doi-list';

const FORMAT_OPTIONS: {
  id: ImportFormatType;
  label: string;
  desc: string;
  badge: string;
  isDir?: boolean;
}[] = [
  {
    id: 'zotero',
    label: t('importWizardDialog.zotero_data_directory'),
    desc: t('importWizardDialog.select_your_local_zotero_folder_contains'),
    badge: t('importWizardDialog.directory'),
    isDir: true,
  },
  {
    id: 'bibtex',
    label: t('importWizardDialog.bibtex_biblatex'),
    desc: t('importWizardDialog.standard_academic_citation_format_bib_al'),
    badge: '.bib / Text',
  },
  {
    id: 'ris',
    label: t('importWizardDialog.research_information_systems_ris'),
    desc: t('importWizardDialog.standard_tagged_format_ris_compatible_wi'),
    badge: '.ris / Text',
  },
  {
    id: 'csl-json',
    label: t('importWizardDialog.citation_style_language_csl_json'),
    desc: t('importWizardDialog.structured_json_bibliography_data_json_w'),
    badge: '.json',
  },
  {
    id: 'endnote-xml',
    label: t('importWizardDialog.endnote_xml'),
    desc: t('importWizardDialog.xml_bibliography_export_from_endnote_des'),
    badge: '.xml',
  },
  {
    id: 'doi-list',
    label: t('importWizardDialog.plain_doi_list'),
    desc: t('importWizardDialog.plain_text_or_csv_file_with'),
    badge: 'CSV / TXT',
  },
];

const countsText = (collections: number, tags: number) =>
  listText([
    t('importWizardDialog.collections', { count: collections }),
    t('importWizardDialog.tags', { count: tags }),
  ]);

export function ImportWizardDialog({
  isOpen,
  onClose,
  workspaceId,
  onImportComplete,
}: ImportWizardDialogProps) {
  const { toast } = useToast();
  const [step, setStep] = React.useState<'select' | 'preview' | 'importing' | 'report'>('select');
  const [selectedFormat, setSelectedFormat] = React.useState<ImportFormatType>('zotero');
  const [sourcePathOrText, setSourcePathOrText] = React.useState('');
  const [inputMode, setInputMode] = React.useState<'path' | 'text'>('path');

  const [isLoadingPreview, setIsLoadingPreview] = React.useState(false);
  const [previewData, setPreviewData] = React.useState<ImportPreview | null>(null);

  const [_isImporting, setIsImporting] = React.useState(false);
  const [importReport, setImportReport] = React.useState<ImportReport | null>(null);

  // Zotero takes its folder's path as it is; every other format reads the file the path names.
  const fromFile = selectedFormat !== 'zotero' && inputMode === 'path';

  const resetState = () => {
    setStep('select');
    setSourcePathOrText('');
    setPreviewData(null);
    setImportReport(null);
    setIsLoadingPreview(false);
    setIsImporting(false);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleChoose = async () => {
    const chosen = await ipc.choosePath(
      selectedFormat === 'zotero' ? 'zoteroFolder' : 'importFile',
    );
    if (chosen) setSourcePathOrText(chosen);
  };

  const handleInspectPreview = async () => {
    const raw = sourcePathOrText.trim();
    if (!raw) {
      toast({
        title: t('importWizardDialog.input_required'),
        description:
          selectedFormat === 'zotero'
            ? t('importWizardDialog.choose_your_zotero_data_folder')
            : t('importWizardDialog.choose_a_file_or_paste_bibliographic'),
        variant: 'danger',
      });
      return;
    }

    setIsLoadingPreview(true);
    try {
      const preview = await ipc.previewImport(selectedFormat, raw, fromFile);
      setPreviewData(preview);
      setStep('preview');
    } catch (err: unknown) {
      toast({
        title: t('importWizardDialog.inspection_failed'),
        description:
          (err as Error).message ||
          t('importWizardDialog.could_not_parse_source_bibliographic_dat'),
        variant: 'danger',
      });
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleExecuteImport = async () => {
    const raw = sourcePathOrText.trim();
    if (!raw) return;

    setIsImporting(true);
    setStep('importing');

    try {
      const report = await ipc.executeImport(workspaceId, selectedFormat, raw, fromFile);
      setImportReport(report);
      setStep('report');
      toast({
        title: t('importWizardDialog.import_completed'),
        description: t('importWizardDialog.successfully_imported_references_duplica', {
          importedItems: report.importedItems,
          skippedItems: report.skippedItems,
        }),
      });
      onImportComplete?.();
    } catch (err: unknown) {
      setStep('preview');
      toast({
        title: t('importWizardDialog.import_error'),
        description:
          (err as Error).message || t('importWizardDialog.an_error_occurred_during_import'),
        variant: 'danger',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="max-w-2xl bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-primary)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <UploadCloud className="h-5 w-5 text-[var(--accent)]" />
            {t('importWizardDialog.import_into_library')}
          </DialogTitle>
        </DialogHeader>

        {/* STEP 1: Select Format & Input */}
        {step === 'select' && (
          <div className="flex flex-col gap-4 py-2">
            <p className="text-xs text-[var(--text-secondary)]">
              {t('importWizardDialog.choose_your_citation_format_notebarn_pre')}
            </p>

            <div className="grid grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
              {FORMAT_OPTIONS.map((opt) => {
                const isSelected = selectedFormat === opt.id;
                return (
                  <button
                    type="button"
                    key={opt.id}
                    aria-pressed={isSelected}
                    onClick={() => {
                      // A file chosen for one format is not offered to another.
                      if (opt.id !== selectedFormat) setSourcePathOrText('');
                      setSelectedFormat(opt.id);
                      if (opt.id === 'zotero') {
                        setInputMode('path');
                      }
                    }}
                    className={`flex flex-col p-2.5 text-left rounded-[var(--r-md)] border cursor-pointer transition-all ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--bg-selected)] ring-1 ring-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--bg-page)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-[var(--text-primary)]">
                        {opt.label}
                      </span>
                      <Badge color="default" className="text-[10px] px-1.5 py-0">
                        {opt.badge}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-[var(--text-tertiary)] line-clamp-2">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Input field */}
            <div className="flex flex-col gap-1.5 pt-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {selectedFormat === 'zotero'
                    ? t('importWizardDialog.zotero_data_folder')
                    : inputMode === 'path'
                      ? t('importWizardDialog.file')
                      : t('importWizardDialog.paste_content')}
                </label>
                {selectedFormat !== 'zotero' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSourcePathOrText('');
                        setInputMode('path');
                      }}
                      className={`text-[11px] px-2 py-0.5 rounded ${
                        inputMode === 'path'
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-tertiary)]'
                      }`}
                    >
                      {t('importWizardDialog.choose_file')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSourcePathOrText('');
                        setInputMode('text');
                      }}
                      className={`text-[11px] px-2 py-0.5 rounded ${
                        inputMode === 'text'
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-tertiary)]'
                      }`}
                    >
                      {t('importWizardDialog.paste_text')}
                    </button>
                  </div>
                )}
              </div>

              {selectedFormat === 'zotero' || inputMode === 'path' ? (
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => void handleChoose()}>
                    {selectedFormat === 'zotero'
                      ? t('importWizardDialog.choose_folder')
                      : t('importWizardDialog.choose_file_2')}
                  </Button>
                  <span
                    data-testid="import-chosen-path"
                    className="min-w-0 flex-1 truncate text-xs text-[var(--text-secondary)]"
                  >
                    {sourcePathOrText || t('importWizardDialog.nothing_chosen_yet')}
                  </span>
                </div>
              ) : (
                <textarea
                  rows={4}
                  value={sourcePathOrText}
                  onChange={(e) => setSourcePathOrText(e.target.value)}
                  placeholder={t('importWizardDialog.paste_your_bibtex_ris_csl_json')}
                  className="rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-page)] p-2 text-xs font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)] resize-none"
                />
              )}
            </div>
          </div>
        )}

        {/* STEP 2: Preview & Validation */}
        {step === 'preview' && previewData && (
          <div className="flex flex-col gap-4 py-2">
            <div className="flex items-center justify-between pb-1 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {t('importWizardDialog.inspection_summary')}
                </span>
                <Badge color="default" className="text-[10px] uppercase">
                  {previewData.format}
                </Badge>
              </div>
              <span className="text-xs text-[var(--text-tertiary)]">
                {t('importWizardDialog.references_found', { totalItems: previewData.totalItems })}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col p-2 bg-[var(--bg-page)] rounded-[var(--r-md)] border border-[var(--border)]">
                <span className="text-[10px] text-[var(--text-tertiary)] uppercase font-medium">
                  {t('importWizardDialog.references')}
                </span>
                <span className="text-base font-semibold text-[var(--text-primary)]">
                  {previewData.totalItems}
                </span>
              </div>
              <div className="flex flex-col p-2 bg-[var(--bg-page)] rounded-[var(--r-md)] border border-[var(--border)]">
                <span className="text-[10px] text-[var(--text-tertiary)] uppercase font-medium">
                  {t('importWizardDialog.authors_creators')}
                </span>
                <span className="text-base font-semibold text-[var(--text-primary)]">
                  {previewData.creatorsCount}
                </span>
              </div>
              <div className="flex flex-col p-2 bg-[var(--bg-page)] rounded-[var(--r-md)] border border-[var(--border)]">
                <span className="text-[10px] text-[var(--text-tertiary)] uppercase font-medium">
                  {t('importWizardDialog.collections_tags')}
                </span>
                <span className="text-base font-semibold text-[var(--text-primary)]">
                  {countsText(previewData.collectionsCount, previewData.tagsCount)}
                </span>
              </div>
            </div>

            {/* Sample Titles Preview */}
            {previewData.sampleTitles.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {t('importWizardDialog.sample_items')}
                </span>
                <div className="flex flex-col gap-1 max-h-28 overflow-y-auto bg-[var(--bg-page)] p-2 rounded-[var(--r-md)] border border-[var(--border)]">
                  {previewData.sampleTitles.map((t, idx) => (
                    <div
                      key={t}
                      className="text-[11px] text-[var(--text-primary)] truncate flex items-center gap-1.5"
                    >
                      <span className="text-[var(--text-tertiary)] text-[9px]">{idx + 1}.</span>
                      <span className="truncate">{t}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Warnings Alert */}
            {previewData.warnings.length > 0 && (
              <div className="flex items-start gap-2 p-2.5 rounded-[var(--r-md)] bg-amber-500/10 border border-amber-500/20 text-[var(--warning)]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="flex flex-col text-[11px]">
                  <span className="font-medium">
                    {t('importWizardDialog.warning_s_during_inspection', {
                      count: previewData.warnings.length,
                    })}
                  </span>
                  <span className="text-[10px] opacity-90">{previewData.warnings[0]}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: Importing In-Progress */}
        {step === 'importing' && (
          <div className="flex flex-col items-center justify-center py-10 gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
            <div className="flex flex-col items-center text-center">
              <span className="text-sm font-medium text-[var(--text-primary)]">
                {t('importWizardDialog.importing_references_into_library')}
              </span>
              <span className="text-xs text-[var(--text-tertiary)]">
                {t('importWizardDialog.batch_processing_transactions_and_preser')}
              </span>
            </div>
          </div>
        )}

        {/* STEP 4: Final Report */}
        {step === 'report' && importReport && (
          <div className="flex flex-col gap-4 py-2">
            <div className="flex items-center gap-2 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-[var(--r-md)] text-[var(--success)]">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <div className="flex flex-col">
                <span className="text-xs font-semibold">
                  {t('importWizardDialog.import_complete')}
                </span>
                <span className="text-[11px] opacity-90">
                  {t('importWizardDialog.completed_in_seconds_with_0_foreign', {
                    value: (Number(importReport.durationMs) / 1000).toFixed(2),
                  })}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center justify-between p-2 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                <span className="text-[var(--text-secondary)]">
                  {t('importWizardDialog.references_added')}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {importReport.importedItems}
                </span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                <span className="text-[var(--text-secondary)]">
                  {t('importWizardDialog.duplicates_skipped')}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {importReport.skippedItems}
                </span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                <span className="text-[var(--text-secondary)]">
                  {t('importWizardDialog.creators_created')}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {importReport.importedCreators}
                </span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                <span className="text-[var(--text-secondary)]">
                  {t('importWizardDialog.collections_tags_2')}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {countsText(importReport.importedCollections, importReport.importedTags)}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-[var(--text-tertiary)] italic">
              {t('importWizardDialog.a_comprehensive_fidelity_report_has_been')}
            </p>
          </div>
        )}

        {/* Footer Actions */}
        <DialogFooter className="flex items-center justify-between sm:justify-between pt-2 border-t border-[var(--border)]">
          {step === 'select' && (
            <>
              <Button variant="ghost" size="sm" onClick={handleClose}>
                {t('importWizardDialog.cancel')}
              </Button>
              <Button
                size="sm"
                onClick={handleInspectPreview}
                disabled={isLoadingPreview || !sourcePathOrText.trim()}
                className="gap-1.5"
              >
                {isLoadingPreview ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" />
                )}
                {t('importWizardDialog.inspect_preview')}
              </Button>
            </>
          )}

          {step === 'preview' && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setStep('select')} className="gap-1">
                <ArrowLeft className="h-3.5 w-3.5" />
                {t('importWizardDialog.back')}
              </Button>
              <Button size="sm" onClick={handleExecuteImport} className="gap-1.5">
                {t('importWizardDialog.start_import')}
              </Button>
            </>
          )}

          {step === 'importing' && (
            <div className="w-full flex justify-end">
              <Button variant="secondary" size="sm" disabled>
                {t('importWizardDialog.processing')}
              </Button>
            </div>
          )}

          {step === 'report' && (
            <div className="w-full flex justify-end">
              <Button size="sm" onClick={handleClose}>
                {t('importWizardDialog.done')}
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
