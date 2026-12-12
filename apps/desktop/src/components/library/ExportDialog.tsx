// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { LibraryExportSummary } from '@notebarn/core';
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
import { AlertTriangle, Archive, Check, CheckCircle2, Copy, Download, Loader2 } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  selectedItemIds?: string[];
  totalItemCount: number;
  currentCollectionId?: string | null;
  currentCollectionName?: string | null;
}

export type ExportFormatType = 'bibtex' | 'ris' | 'csl-json' | 'markdown' | 'csv';
export type ExportScopeType = 'all' | 'selected' | 'collection';
export type CitekeyPatternType = 'authorYYYYtitleword' | 'authorYYYY' | 'authorTitleYYYY';

const FORMAT_OPTIONS: {
  id: ExportFormatType;
  label: string;
  extension: string;
  mimeType: string;
  desc: string;
  supportsCitekey?: boolean;
}[] = [
  {
    id: 'bibtex',
    label: 'BibTeX',
    extension: '.bib',
    mimeType: 'application/x-bibtex',
    desc: t('exportDialog.standard_bibtex_bibliography_format_with'),
    supportsCitekey: true,
  },
  {
    id: 'ris',
    label: 'RIS',
    extension: '.ris',
    mimeType: 'application/x-research-info-systems',
    desc: t('exportDialog.research_information_systems_format_zote'),
  },
  {
    id: 'csl-json',
    label: 'CSL-JSON',
    extension: '.json',
    mimeType: 'application/json',
    desc: t('exportDialog.citation_style_language_json_format'),
  },
  {
    id: 'markdown',
    label: t('exportDialog.markdown_notes'),
    extension: '.md',
    mimeType: 'text/markdown',
    desc: t('exportDialog.individual_markdown_notes_per_item_with'),
    supportsCitekey: true,
  },
  {
    id: 'csv',
    label: t('exportDialog.csv_spreadsheet'),
    extension: '.csv',
    mimeType: 'text/csv',
    desc: t('exportDialog.tabular_overview_for_spreadsheets_and_da'),
  },
];

export function ExportDialog({
  isOpen,
  onClose,
  workspaceId,
  selectedItemIds = [],
  totalItemCount,
  currentCollectionId,
  currentCollectionName,
}: ExportDialogProps) {
  const { toast } = useToast();

  const [activeTab, setActiveTab] = React.useState<'export' | 'backup'>('export');

  // Export State
  const [selectedFormat, setSelectedFormat] = React.useState<ExportFormatType>('bibtex');
  const [exportScope, setExportScope] = React.useState<ExportScopeType>(
    selectedItemIds.length > 0 ? 'selected' : 'all',
  );
  const [citekeyPattern, setCitekeyPattern] =
    React.useState<CitekeyPatternType>('authorYYYYtitleword');
  const [isExporting, setIsExporting] = React.useState(false);
  const [exportPreview, setExportPreview] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  // Whole library
  const [importPath, setImportPath] = React.useState('');
  const [isBackingUp, setIsBackingUp] = React.useState(false);
  const [isImporting, setIsImporting] = React.useState(false);
  const [exported, setExported] = React.useState<LibraryExportSummary | null>(null);
  const [confirmImport, setConfirmImport] = React.useState(false);

  React.useEffect(() => {
    if (selectedItemIds.length > 0 && exportScope === 'all') {
      setExportScope('selected');
    }
  }, [selectedItemIds, exportScope]);

  // Generate content string
  const fetchExportContent = async (): Promise<string> => {
    const itemIds = exportScope === 'selected' ? selectedItemIds : undefined;
    const collectionId =
      exportScope === 'collection' ? currentCollectionId || undefined : undefined;
    return await ipc.exportLibrary(workspaceId, selectedFormat, itemIds, collectionId);
  };

  const handleCopyClipboard = async () => {
    try {
      setIsExporting(true);
      const content = await fetchExportContent();
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({
        title: t('exportDialog.copied_to_clipboard'),
        description: t('exportDialog.exported_content_copied_to_clipboard', {
          selectedFormat: selectedFormat.toUpperCase(),
        }),
      });
    } catch (err: unknown) {
      toast({
        title: t('exportDialog.export_failed'),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadFile = async () => {
    try {
      setIsExporting(true);
      const content = await fetchExportContent();
      const currentOpt = FORMAT_OPTIONS.find((f) => f.id === selectedFormat);
      const extension = currentOpt?.extension || '.txt';
      const mimeType = currentOpt?.mimeType || 'text/plain';
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `notebarn-export-${selectedFormat}-${dateStr}${extension}`;

      const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast({
        title: t('exportDialog.export_successful'),
        description: t('exportDialog.saved', { filename }),
      });
      onClose();
    } catch (err: unknown) {
      toast({
        title: t('exportDialog.export_failed'),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handlePreview = async () => {
    try {
      setIsExporting(true);
      const content = await fetchExportContent();
      // Show first 1500 chars if preview
      setExportPreview(
        content.length > 2000
          ? t('exportDialog.truncated', { value: content.slice(0, 2000) })
          : content,
      );
    } catch (err: unknown) {
      toast({
        title: t('exportDialog.preview_failed'),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportLibrary = async () => {
    const destination = await ipc.choosePath('exportDestination');
    if (!destination) return;

    try {
      setIsBackingUp(true);
      setExported(null);
      setExported(await ipc.exportWholeLibrary(destination));
    } catch (err: unknown) {
      toast({
        title: t('archive.export_failed'),
        description: err instanceof Error ? err.message : String(err),
        variant: 'danger',
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleChooseImport = async () => {
    const source = await ipc.choosePath('exportSource');
    if (!source) return;
    setImportPath(source);
    setConfirmImport(false);
  };

  const handleImport = async () => {
    try {
      setIsImporting(true);
      // The app restarts when the export has passed its checks.
      await ipc.importWholeLibrary(importPath);
    } catch (err: unknown) {
      setIsImporting(false);
      setConfirmImport(false);
      toast({
        title: t('archive.import_failed'),
        description: err instanceof Error ? err.message : String(err),
        variant: 'danger',
      });
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl p-0 gap-0 overflow-hidden bg-[var(--bg-elevated)] border-[var(--border)] shadow-xl">
        <DialogHeader className="py-4 pl-5 pr-12 border-b border-[var(--border)] flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <Archive className="h-5 w-5 text-[var(--accent)]" />
            <DialogTitle className="text-sm font-semibold text-[var(--text-primary)]">
              {t('exportDialog.export')}
            </DialogTitle>
          </div>

          {/* Tab selector */}
          <div className="flex items-center bg-[var(--bg-hover)] p-0.5 rounded-[var(--r-md)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setActiveTab('export')}
              className={`px-3 py-1 text-xs font-medium rounded-[var(--r-sm)] transition-colors ${
                activeTab === 'export'
                  ? 'bg-[var(--bg-page)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('exportDialog.export_format')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className={`px-3 py-1 text-xs font-medium rounded-[var(--r-sm)] transition-colors ${
                activeTab === 'backup'
                  ? 'bg-[var(--bg-page)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('archive.tab')}
            </button>
          </div>
        </DialogHeader>

        <div className="p-5 max-h-[70vh] overflow-y-auto">
          {activeTab === 'export' && (
            <div className="flex flex-col gap-5">
              {/* Format selection */}
              <div>
                <label className="text-xs font-medium text-[var(--text-primary)] mb-2 block">
                  {t('exportDialog.export_format')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {FORMAT_OPTIONS.map((f) => {
                    const isSelected = selectedFormat === f.id;
                    return (
                      <div
                        key={f.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedFormat(f.id);
                          setExportPreview(null);
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && setSelectedFormat(f.id)}
                        className={`flex flex-col p-2.5 rounded-[var(--r-md)] border cursor-pointer transition-all ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--bg-selected)] ring-1 ring-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--bg-page)] hover:border-[var(--border-hover)]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {f.label}
                          </span>
                          <Badge color="default" className="text-[10px] font-mono">
                            {f.extension}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-[var(--text-tertiary)] line-clamp-1">
                          {f.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Scope selection */}
              <div>
                <label className="text-xs font-medium text-[var(--text-primary)] mb-2 block">
                  {t('exportDialog.export_scope')}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExportScope('all');
                      setExportPreview(null);
                    }}
                    aria-pressed={exportScope === 'all'}
                    className={`flex flex-col p-2.5 rounded-[var(--r-md)] border cursor-pointer text-center ${
                      exportScope === 'all'
                        ? 'border-[var(--accent)] bg-[var(--bg-selected)]'
                        : 'border-[var(--border)] bg-[var(--bg-page)] hover:border-[var(--border-hover)]'
                    }`}
                  >
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {t('exportDialog.all_items')}
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)]">
                      {t('exportDialog.items', { count: totalItemCount })}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedItemIds.length === 0}
                    onClick={() => {
                      if (selectedItemIds.length > 0) {
                        setExportScope('selected');
                        setExportPreview(null);
                      }
                    }}
                    aria-pressed={exportScope === 'selected'}
                    className={`flex flex-col p-2.5 rounded-[var(--r-md)] border text-center ${
                      selectedItemIds.length === 0
                        ? 'opacity-50 cursor-not-allowed border-[var(--border)] bg-[var(--bg-page)]'
                        : exportScope === 'selected'
                          ? 'border-[var(--accent)] bg-[var(--bg-selected)] cursor-pointer'
                          : 'border-[var(--border)] bg-[var(--bg-page)] hover:border-[var(--border-hover)] cursor-pointer'
                    }`}
                  >
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {t('exportDialog.selected_items')}
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)]">
                      {t('exportDialog.items', { count: selectedItemIds.length })}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!currentCollectionId}
                    onClick={() => {
                      if (currentCollectionId) {
                        setExportScope('collection');
                        setExportPreview(null);
                      }
                    }}
                    aria-pressed={exportScope === 'collection'}
                    className={`flex flex-col p-2.5 rounded-[var(--r-md)] border text-center ${
                      !currentCollectionId
                        ? 'opacity-50 cursor-not-allowed border-[var(--border)] bg-[var(--bg-page)]'
                        : exportScope === 'collection'
                          ? 'border-[var(--accent)] bg-[var(--bg-selected)] cursor-pointer'
                          : 'border-[var(--border)] bg-[var(--bg-page)] hover:border-[var(--border-hover)] cursor-pointer'
                    }`}
                  >
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {currentCollectionName || t('exportDialog.collection')}
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)]">
                      {t('exportDialog.current_collection')}
                    </span>
                  </button>
                </div>
              </div>

              {/* Citation key pattern (if format supports citekey) */}
              {(selectedFormat === 'bibtex' || selectedFormat === 'markdown') && (
                <div className="flex flex-col gap-1.5 p-3 rounded-[var(--r-md)] bg-[var(--bg-page)] border border-[var(--border)]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-[var(--text-primary)]">
                      {t('exportDialog.citation_key_pattern')}
                    </label>
                    <Badge color="blue" className="text-[10px]">
                      {t('exportDialog.collision_safe')}
                    </Badge>
                  </div>
                  <div className="flex gap-2">
                    <select
                      aria-label={t('exportDialog.citation_key_pattern_2')}
                      value={citekeyPattern}
                      onChange={(e) => {
                        setCitekeyPattern(e.target.value as CitekeyPatternType);
                        setExportPreview(null);
                      }}
                      className="h-8 flex-1 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    >
                      <option value="authorYYYYtitleword">
                        {t('exportDialog.authoryyyytitleword_e_g_smith2024attenti')}
                      </option>
                      <option value="authorYYYY">
                        {t('exportDialog.authoryyyy_e_g_smith2024')}
                      </option>
                      <option value="authorTitleYYYY">
                        {t('exportDialog.authortitleyyyy_e_g_smithattention2024')}
                      </option>
                    </select>
                  </div>
                  <p className="text-[11px] text-[var(--text-tertiary)]">
                    {t('exportDialog.existing_assigned_citation_keys_are_pres')}
                  </p>
                </div>
              )}

              {/* Preview display if toggled */}
              {exportPreview && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {t('exportDialog.export_preview')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExportPreview(null)}
                      className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                    >
                      {t('exportDialog.hide_preview')}
                    </button>
                  </div>
                  <pre className="max-h-48 overflow-y-auto p-3 rounded-[var(--r-md)] bg-[var(--bg-page)] border border-[var(--border)] text-[11px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap select-all">
                    {exportPreview}
                  </pre>
                </div>
              )}
            </div>
          )}

          {activeTab === 'backup' && (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-3 p-4 rounded-[var(--r-md)] bg-[var(--bg-page)] border border-[var(--border)]">
                <h3 className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <Archive className="h-4 w-4 text-[var(--accent)]" aria-hidden />
                  {t('archive.export_title')}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {t('archive.export_description')}
                </p>
                <Button
                  size="sm"
                  onClick={() => void handleExportLibrary()}
                  disabled={isBackingUp}
                  className="gap-1.5 self-start"
                >
                  {isBackingUp ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Download className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {isBackingUp ? t('archive.exporting') : t('archive.export_button')}
                </Button>
                {exported && (
                  <div
                    role="status"
                    className="flex items-start gap-2 p-2.5 rounded-[var(--r-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs text-[var(--text-secondary)]"
                  >
                    <CheckCircle2 className="h-4 w-4 text-[var(--success)] shrink-0" aria-hidden />
                    <div>
                      <p>
                        {t('archive.exported')
                          .replace('{references}', String(exported.references))
                          .replace('{files}', String(exported.files))}
                      </p>
                      {exported.missingFiles > 0 && (
                        <p>
                          {t('archive.missing').replace('{missing}', String(exported.missingFiles))}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3 p-4 rounded-[var(--r-md)] bg-[var(--bg-page)] border border-[var(--border)]">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  {t('archive.import_title')}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {t('archive.import_description')}
                </p>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => void handleChooseImport()}>
                    {t('archive.choose')}
                  </Button>
                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-secondary)]">
                    {importPath || t('archive.nothing_chosen')}
                  </span>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setConfirmImport(true)}
                    disabled={isImporting || !importPath}
                    className="shrink-0"
                  >
                    {t('archive.import_button')}
                  </Button>
                </div>

                {confirmImport && (
                  <div className="flex flex-col gap-2 p-3 rounded-[var(--r-sm)] bg-[var(--bg-elevated)] border border-[var(--danger)]">
                    <p className="flex items-start gap-2 text-xs text-[var(--text-primary)]">
                      <AlertTriangle
                        className="h-4 w-4 text-[var(--danger)] shrink-0"
                        aria-hidden
                      />
                      {t('archive.confirm')}
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmImport(false)}
                        disabled={isImporting}
                      >
                        {t('action.cancel')}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void handleImport()}
                        disabled={isImporting}
                        className="gap-1.5"
                      >
                        {isImporting && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                        )}
                        {isImporting ? t('archive.checking') : t('archive.confirm_button')}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="px-5 py-3 border-t border-[var(--border)] bg-[var(--bg-page)] flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('exportDialog.close')}
          </Button>

          {activeTab === 'export' && (
            <div className="flex items-center gap-2">
              {!exportPreview && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handlePreview}
                  disabled={isExporting}
                >
                  {t('exportDialog.preview')}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={handleCopyClipboard}
                disabled={isExporting}
                className="gap-1.5"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                    {t('exportDialog.copied')}
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    {t('exportDialog.copy')}
                  </>
                )}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleDownloadFile}
                disabled={isExporting}
                className="gap-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                {t('exportDialog.download', { selectedFormat: selectedFormat.toUpperCase() })}
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
