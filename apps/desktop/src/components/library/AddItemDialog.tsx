// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ItemDetail } from '@notebarn/core';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
} from '@notebarn/ui';
import { FileUp, Hash, Loader2, Plus, Trash2, UploadCloud } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { checkPdfFile, importErrorMessage, titleFromFilename } from '../../lib/library/pdfImport';

interface AddItemDialogProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  onItemAdded: (item: ItemDetail) => void;
  initialIdentifier?: string;
}

export function detectIdentifierType(
  input: string,
): 'doi' | 'arxiv' | 'pmid' | 'isbn' | 'url' | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/(?:doi\.org\/|doi:\s*|10\.\d{4,9}\/)/i.test(trimmed)) {
    return 'doi';
  }
  if (/(?:arxiv\.org\/(?:abs|pdf)\/|arxiv:\s*|\b\d{4}\.\d{4,5}(?:v\d+)?\b)/i.test(trimmed)) {
    return 'arxiv';
  }
  if (/(?:pubmed\.ncbi\.nlm\.nih\.gov\/|pmid:\s*)/i.test(trimmed)) {
    return 'pmid';
  }
  if (
    /(?:isbn(?:-|:|\s)*)?(?:97[89])?[0-9X-]{10,17}/i.test(trimmed) &&
    trimmed.replace(/[^0-9X]/gi, '').length >= 10
  ) {
    return 'isbn';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return 'url';
  }
  return null;
}

export function AddItemDialog({
  isOpen,
  onClose,
  workspaceId,
  onItemAdded,
  initialIdentifier = '',
}: AddItemDialogProps) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = React.useState<'identifier' | 'pdf' | 'manual'>('identifier');

  // Identifier tab state
  const [identifierInput, setIdentifierInput] = React.useState(initialIdentifier);
  const [isResolving, setIsResolving] = React.useState(false);

  // PDF tab state
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [pdfTitle, setPdfTitle] = React.useState('');
  const [isUploadingPdf, setIsUploadingPdf] = React.useState(false);
  const [isDraggingPdf, setIsDraggingPdf] = React.useState(false);
  const pdfInputRef = React.useRef<HTMLInputElement>(null);

  // Manual tab state
  const [manualTitle, setManualTitle] = React.useState('');
  const [manualType, setManualType] = React.useState('journalArticle');
  const [manualCreators, setManualCreators] = React.useState<
    { id: string; firstName: string; lastName: string }[]
  >([{ id: 'creator-initial', firstName: '', lastName: '' }]);
  const [manualYear, setManualYear] = React.useState('');
  const [manualContainer, setManualContainer] = React.useState('');
  const [manualVolume, setManualVolume] = React.useState('');
  const [manualIssue, setManualIssue] = React.useState('');
  const [manualPages, setManualPages] = React.useState('');
  const [manualPublisher, setManualPublisher] = React.useState('');
  const [manualDoi, setManualDoi] = React.useState('');
  const [manualUrl, setManualUrl] = React.useState('');
  const [manualAbstract, setManualAbstract] = React.useState('');
  const [isCreatingManual, setIsCreatingManual] = React.useState(false);

  React.useEffect(() => {
    if (initialIdentifier) {
      setIdentifierInput(initialIdentifier);
      setActiveTab('identifier');
    }
  }, [initialIdentifier]);

  const detectedType = detectIdentifierType(identifierInput);

  const handleResolveIdentifier = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = identifierInput.trim();
    if (!raw) return;

    setIsResolving(true);
    try {
      const res = await ipc.addItemByIdentifier(workspaceId, raw);
      toast({
        title: t('addItemDialog.item_added_to_library'),
        description: res.item.reference.title || t('addItemDialog.imported_from_identifier'),
      });
      onItemAdded(res.item);
      setIdentifierInput('');
      onClose();
    } catch (err: unknown) {
      toast({
        title: t('addItemDialog.could_not_resolve_identifier'),
        description:
          (err as Error).message || t('addItemDialog.please_check_the_identifier_or_add'),
        variant: 'danger',
      });
    } finally {
      setIsResolving(false);
    }
  };

  const selectPdf = (file: File | undefined) => {
    if (!file) return;
    const problem = checkPdfFile(file);
    if (problem) {
      toast({
        title: t('addItemDialog.could_not_use_this_file'),
        description: problem,
        variant: 'danger',
      });
      return;
    }
    setSelectedFile(file);
    setPdfTitle(titleFromFilename(file.name));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    selectPdf(e.target.files?.[0]);
    // Lets the same file be chosen again after a failed import.
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setIsDraggingPdf(false);
    selectPdf(e.dataTransfer.files[0]);
  };

  const handleImportPdf = async () => {
    if (!selectedFile) return;
    setIsUploadingPdf(true);
    try {
      const bytes = new Uint8Array(await selectedFile.arrayBuffer());
      const newItem = await ipc.importPdf({
        workspaceId,
        title: pdfTitle.trim(),
        filename: selectedFile.name,
        bytes,
      });

      toast({
        title: t('addItemDialog.pdf_added_to_library'),
        description: newItem.reference.title,
      });
      onItemAdded(newItem);
      setSelectedFile(null);
      setPdfTitle('');
      onClose();
    } catch (err: unknown) {
      toast({
        title: t('addItemDialog.could_not_add_the_pdf'),
        description: importErrorMessage(err),
        variant: 'danger',
      });
    } finally {
      setIsUploadingPdf(false);
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) {
      toast({
        title: t('addItemDialog.title_is_required'),
        variant: 'danger',
      });
      return;
    }

    setIsCreatingManual(true);
    try {
      const validCreators = manualCreators
        .filter((c) => c.firstName.trim() || c.lastName.trim())
        .map((c, i) => ({
          creatorType: 'author',
          firstName: c.firstName.trim() || null,
          lastName: c.lastName.trim() || null,
          literalName: null,
          orcid: null,
          position: i,
        }));

      const newItem = await ipc.createItem({
        workspaceId,
        itemType: manualType,
        title: manualTitle.trim(),
        abstractText: manualAbstract.trim() || null,
        publicationTitle: manualContainer.trim() || null,
        date: manualYear.trim() || null,
        volume: manualVolume.trim() || null,
        issue: manualIssue.trim() || null,
        pages: manualPages.trim() || null,
        publisher: manualPublisher.trim() || null,
        language: 'en',
        doi: manualDoi.trim() || null,
        isbn: null,
        arxivId: null,
        pmid: null,
        url: manualUrl.trim() || null,
        citationKey: null,
        extraFields: null,
        status: 'to_read',
        creators: validCreators,
        collectionIds: null,
        tags: [],
      });

      toast({
        title: t('addItemDialog.item_created'),
        description: newItem.reference.title,
      });
      onItemAdded(newItem);
      // Reset form
      setManualTitle('');
      setManualCreators([{ id: 'creator-initial', firstName: '', lastName: '' }]);
      setManualYear('');
      setManualContainer('');
      setManualAbstract('');
      onClose();
    } catch (err: unknown) {
      toast({
        title: t('addItemDialog.failed_to_create_item'),
        description: (err as Error).message,
        variant: 'danger',
      });
    } finally {
      setIsCreatingManual(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-text-primary">
            {t('addItemDialog.add_to_library')}
          </DialogTitle>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as 'identifier' | 'pdf' | 'manual')}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="identifier" className="gap-2">
              <Hash className="h-4 w-4" />
              {t('addItemDialog.identifier')}
            </TabsTrigger>
            <TabsTrigger value="pdf" className="gap-2">
              <FileUp className="h-4 w-4" />
              {t('addItemDialog.pdf_file')}
            </TabsTrigger>
            <TabsTrigger value="manual" className="gap-2">
              <Plus className="h-4 w-4" />
              {t('addItemDialog.manual')}
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: IDENTIFIER */}
          <TabsContent value="identifier" className="mt-4 space-y-4">
            <form onSubmit={handleResolveIdentifier} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-text-secondary">
                  {t('addItemDialog.paste_doi_arxiv_id_pubmed_id')}
                </label>
                <div className="relative mt-1">
                  <Input
                    placeholder={t('addItemDialog.e_g_10_1038_nature12373_or')}
                    value={identifierInput}
                    onChange={(e) => setIdentifierInput(e.target.value)}
                    autoFocus
                    disabled={isResolving}
                  />
                  {detectedType && (
                    <div className="absolute right-2 top-2">
                      <Badge color="blue" className="uppercase text-[10px]">
                        {detectedType}
                      </Badge>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-md border border-border-secondary bg-surface-secondary/40 p-3 text-xs text-text-tertiary">
                <span className="font-semibold text-text-secondary">
                  {t('addItemDialog.supported_identifiers')}
                </span>
                <ul className="mt-1 list-disc pl-4 space-y-0.5">
                  <li>{t('addItemDialog.doi_e_g_10_1145_3318464')}</li>
                  <li>{t('addItemDialog.arxiv_id_e_g_2106_09685')}</li>
                  <li>{t('addItemDialog.pubmed_id_pmid')}</li>
                  <li>{t('addItemDialog.isbn_10_and_isbn_13')}</li>
                  <li>{t('addItemDialog.direct_paper_urls')}</li>
                </ul>
              </div>

              <DialogFooter>
                <Button type="button" variant="ghost" onClick={onClose} disabled={isResolving}>
                  {t('addItemDialog.cancel')}
                </Button>
                <Button
                  type="submit"
                  disabled={!identifierInput.trim() || isResolving}
                  className="gap-2"
                >
                  {isResolving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t('addItemDialog.resolving')}
                    </>
                  ) : (
                    t('addItemDialog.add_to_library')
                  )}
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>

          {/* TAB 2: PDF FILE */}
          <TabsContent value="pdf" className="mt-4 space-y-4">
            <div>
              <span className="text-xs font-medium text-text-secondary">
                {t('addItemDialog.select_or_drop_a_research_paper')}
              </span>
              <button
                type="button"
                className={`mt-1 flex w-full flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors hover:border-accent hover:bg-surface-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isDraggingPdf
                    ? 'border-accent bg-surface-secondary/60'
                    : 'border-border-secondary bg-surface-secondary/30'
                }`}
                onClick={() => pdfInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingPdf(true);
                }}
                onDragLeave={() => setIsDraggingPdf(false)}
                onDrop={handleDrop}
                disabled={isUploadingPdf}
              >
                <UploadCloud className="h-10 w-10 text-text-tertiary" aria-hidden="true" />
                <span className="mt-2 text-sm font-medium text-text-primary">
                  {selectedFile ? selectedFile.name : t('addItemDialog.click_to_choose_a_pdf_or')}
                </span>
                <span className="mt-1 text-xs text-text-tertiary">
                  {selectedFile
                    ? t('addItemDialog.mb', { value: (selectedFile.size / 1024 / 1024).toFixed(2) })
                    : t('addItemDialog.pdf_files_up_to_100_mb')}
                </span>
              </button>
              <input
                ref={pdfInputRef}
                id="pdf-file-input"
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            {selectedFile && (
              <div>
                <label className="text-xs font-medium text-text-secondary">
                  {t('addItemDialog.item_title')}
                </label>
                <Input
                  className="mt-1"
                  value={pdfTitle}
                  onChange={(e) => setPdfTitle(e.target.value)}
                  placeholder={t('addItemDialog.title_of_the_paper')}
                />
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} disabled={isUploadingPdf}>
                {t('addItemDialog.cancel')}
              </Button>
              <Button
                type="button"
                onClick={handleImportPdf}
                disabled={!selectedFile || isUploadingPdf}
                className="gap-2"
              >
                {isUploadingPdf ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t('addItemDialog.adding')}
                  </>
                ) : (
                  t('addItemDialog.add_pdf')
                )}
              </Button>
            </DialogFooter>
          </TabsContent>

          {/* TAB 3: MANUAL */}
          <TabsContent value="manual" className="mt-4 space-y-4 max-h-[60vh] overflow-y-auto pr-1">
            <form onSubmit={handleCreateManual} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-text-secondary">
                  {t('addItemDialog.title')}
                </label>
                <Input
                  className="mt-1"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder={t('addItemDialog.item_title_2')}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('addItemDialog.item_type')}
                  </label>
                  <select
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value)}
                    className="mt-1 flex h-8 w-full rounded-md border border-border bg-surface px-3 py-1 text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="journalArticle">{t('addItemDialog.journal_article')}</option>
                    <option value="book">{t('addItemDialog.book')}</option>
                    <option value="bookChapter">{t('addItemDialog.book_chapter')}</option>
                    <option value="conferencePaper">{t('addItemDialog.conference_paper')}</option>
                    <option value="preprint">{t('addItemDialog.preprint')}</option>
                    <option value="thesis">{t('addItemDialog.thesis')}</option>
                    <option value="report">{t('addItemDialog.report')}</option>
                    <option value="webpage">{t('addItemDialog.webpage')}</option>
                    <option value="dataset">{t('addItemDialog.dataset')}</option>
                    <option value="software">{t('addItemDialog.software')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('addItemDialog.year_date')}
                  </label>
                  <Input
                    className="mt-1"
                    value={manualYear}
                    onChange={(e) => setManualYear(e.target.value)}
                    placeholder="e.g. 2024"
                  />
                </div>
              </div>

              {/* Creators */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-text-secondary">
                    {t('addItemDialog.authors')}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setManualCreators((prev) => [
                        ...prev,
                        { id: `creator-${Date.now()}-${prev.length}`, firstName: '', lastName: '' },
                      ])
                    }
                    className="text-xs text-accent hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="h-3 w-3" /> {t('addItemDialog.add_author')}
                  </button>
                </div>
                <div className="mt-1 space-y-1.5">
                  {manualCreators.map((creator, idx) => (
                    <div key={creator.id} className="flex items-center gap-2">
                      <Input
                        placeholder={t('addItemDialog.first_name')}
                        value={creator.firstName}
                        onChange={(e) => {
                          const next = [...manualCreators];
                          if (next[idx]) {
                            next[idx] = { ...next[idx], firstName: e.target.value };
                            setManualCreators(next);
                          }
                        }}
                      />
                      <Input
                        placeholder={t('addItemDialog.last_name')}
                        value={creator.lastName}
                        onChange={(e) => {
                          const next = [...manualCreators];
                          if (next[idx]) {
                            next[idx] = { ...next[idx], lastName: e.target.value };
                            setManualCreators(next);
                          }
                        }}
                      />
                      {manualCreators.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setManualCreators((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-text-tertiary hover:text-[var(--danger)] p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-text-secondary">
                  {t('addItemDialog.publication_journal_conference')}
                </label>
                <Input
                  className="mt-1"
                  value={manualContainer}
                  onChange={(e) => setManualContainer(e.target.value)}
                  placeholder={t('addItemDialog.e_g_nature_or_neurips')}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('addItemDialog.volume')}
                  </label>
                  <Input
                    className="mt-1"
                    value={manualVolume}
                    onChange={(e) => setManualVolume(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('addItemDialog.issue')}
                  </label>
                  <Input
                    className="mt-1"
                    value={manualIssue}
                    onChange={(e) => setManualIssue(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('addItemDialog.pages')}
                  </label>
                  <Input
                    className="mt-1"
                    value={manualPages}
                    onChange={(e) => setManualPages(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('addItemDialog.publisher')}
                  </label>
                  <Input
                    className="mt-1"
                    value={manualPublisher}
                    onChange={(e) => setManualPublisher(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-text-secondary">DOI</label>
                  <Input
                    className="mt-1"
                    value={manualDoi}
                    onChange={(e) => setManualDoi(e.target.value)}
                    placeholder="10.xxxx/..."
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-text-secondary">
                  {t('addItemDialog.url')}
                </label>
                <Input
                  className="mt-1"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>

              <div>
                <label className="text-xs font-medium text-text-secondary">
                  {t('addItemDialog.abstract')}
                </label>
                <Textarea
                  className="mt-1 text-xs"
                  rows={3}
                  value={manualAbstract}
                  onChange={(e) => setManualAbstract(e.target.value)}
                  placeholder={t('addItemDialog.abstract_summary')}
                />
              </div>

              <DialogFooter className="pt-2">
                <Button type="button" variant="ghost" onClick={onClose} disabled={isCreatingManual}>
                  {t('addItemDialog.cancel')}
                </Button>
                <Button type="submit" disabled={!manualTitle.trim() || isCreatingManual}>
                  {isCreatingManual ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                      {t('addItemDialog.creating')}
                    </>
                  ) : (
                    t('addItemDialog.add_item')
                  )}
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
