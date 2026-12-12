// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  DuplicateGroup,
  ItemDetail,
  MergeFieldChoices,
  MergeReferencesInput,
} from '@notebarn/core';
import { Badge, Button, EmptyState, Skeleton, useToast } from '@notebarn/ui';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  CopyCheck,
  FileText,
  Folder,
  GitMerge,
  Layers,
  Paperclip,
  RefreshCw,
  Sparkles,
  Tag,
  Undo2,
  X,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

interface DuplicatesViewProps {
  workspaceId: string;
  onOpenItem?: (referenceId: string) => void;
}

const EMPTY_FIELD_CHOICES: MergeFieldChoices = {
  title: null,
  itemType: null,
  abstractText: null,
  publicationTitle: null,
  date: null,
  volume: null,
  issue: null,
  pages: null,
  publisher: null,
  language: null,
  doi: null,
  isbn: null,
  arxivId: null,
  pmid: null,
  url: null,
  citationKey: null,
  extraFields: null,
};

export function DuplicatesView({ workspaceId, onOpenItem }: DuplicatesViewProps) {
  const { toast } = useToast();
  const [groups, setGroups] = React.useState<DuplicateGroup[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [selectedGroupId, setSelectedGroupId] = React.useState<string | null>(null);

  // Group Details
  const [primaryDetail, setPrimaryDetail] = React.useState<ItemDetail | null>(null);
  const [secondaryDetail, setSecondaryDetail] = React.useState<ItemDetail | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = React.useState(false);
  const [isSwapped, setIsSwapped] = React.useState(false);

  // Per-field choices
  const [fieldChoices, setFieldChoices] = React.useState<MergeFieldChoices>(EMPTY_FIELD_CHOICES);
  const [isMerging, setIsMerging] = React.useState(false);

  // Undo window state
  const [undoState, setUndoState] = React.useState<{
    mergeLogId: string;
    primaryTitle: string;
    secondaryTitle: string;
    remainingSeconds: number;
  } | null>(null);

  // 1. Scan for duplicates
  const loadDuplicates = React.useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await ipc.detectDuplicates(workspaceId);
      setGroups(res);
      if (res.length > 0 && !selectedGroupId) {
        const first = res[0];
        if (first) setSelectedGroupId(first.id);
      } else if (res.length === 0) {
        setSelectedGroupId(null);
      }
    } catch (err: unknown) {
      console.error('Failed to detect duplicates:', err);
      toast({
        title: t('duplicatesView.duplicate_detection_failed'),
        description: (err as Error).message,
        variant: 'danger',
      });
    } finally {
      setIsLoading(false);
    }
  }, [workspaceId, toast, selectedGroupId]);

  React.useEffect(() => {
    loadDuplicates();
  }, [loadDuplicates]);

  // Selected group
  const activeGroup = React.useMemo(() => {
    return groups.find((g) => g.id === selectedGroupId) || null;
  }, [groups, selectedGroupId]);

  // 2. Load details for active duplicate group
  React.useEffect(() => {
    if (!activeGroup || activeGroup.items.length < 2) {
      setPrimaryDetail(null);
      setSecondaryDetail(null);
      return;
    }

    const itemA = activeGroup.items[0];
    const itemB = activeGroup.items[1];
    if (!itemA || !itemB) return;

    let isMounted = true;
    setIsLoadingDetails(true);

    Promise.all([ipc.getItem(itemA.id), ipc.getItem(itemB.id)])
      .then(([detailA, detailB]) => {
        if (!isMounted) return;
        const p = isSwapped ? detailB : detailA;
        const s = isSwapped ? detailA : detailB;
        setPrimaryDetail(p);
        setSecondaryDetail(s);

        // Pre-select non-empty or richer values
        const fc: MergeFieldChoices = {
          title: p.reference.title || s.reference.title,
          itemType: p.reference.itemType || s.reference.itemType,
          abstractText:
            (p.reference.abstractText?.length || 0) >= (s.reference.abstractText?.length || 0)
              ? p.reference.abstractText
              : s.reference.abstractText,
          publicationTitle: p.reference.publicationTitle || s.reference.publicationTitle,
          date: p.reference.date || s.reference.date,
          volume: p.reference.volume || s.reference.volume,
          issue: p.reference.issue || s.reference.issue,
          pages: p.reference.pages || s.reference.pages,
          publisher: p.reference.publisher || s.reference.publisher,
          language: p.reference.language || s.reference.language,
          doi: p.reference.doi || s.reference.doi,
          isbn: p.reference.isbn || s.reference.isbn,
          arxivId: p.reference.arxivId || s.reference.arxivId,
          pmid: p.reference.pmid || s.reference.pmid,
          url: p.reference.url || s.reference.url,
          citationKey: p.reference.citationKey || s.reference.citationKey,
          extraFields: p.reference.extraFields || s.reference.extraFields,
        };
        setFieldChoices(fc);
      })
      .catch((err) => {
        console.error('Failed to load pair details:', err);
      })
      .finally(() => {
        if (isMounted) setIsLoadingDetails(false);
      });

    return () => {
      isMounted = false;
    };
  }, [activeGroup, isSwapped]);

  // Undo Timer effect
  React.useEffect(() => {
    if (!undoState) return;
    if (undoState.remainingSeconds <= 0) {
      setUndoState(null);
      return;
    }
    const timer = setInterval(() => {
      setUndoState((prev) =>
        prev
          ? {
              ...prev,
              remainingSeconds: prev.remainingSeconds - 1,
            }
          : null,
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [undoState]);

  // 3. Handlers
  const handleSwap = () => {
    setIsSwapped((prev) => !prev);
  };

  const handleFieldSelect = (
    fieldKey: keyof MergeFieldChoices,
    value: string | null | undefined,
  ) => {
    setFieldChoices((prev) => ({
      ...prev,
      [fieldKey]: value ?? null,
    }));
  };

  const handleMerge = async () => {
    if (!primaryDetail || !secondaryDetail || !activeGroup) return;

    try {
      setIsMerging(true);
      const input: MergeReferencesInput = {
        workspaceId,
        primaryReferenceId: primaryDetail.reference.id,
        secondaryReferenceId: secondaryDetail.reference.id,
        fieldChoices,
      };

      const res = await ipc.mergeReferences(input);
      const priTitle = primaryDetail.reference.title;
      const secTitle = secondaryDetail.reference.title;

      // Remove from groups
      setGroups((prev) => prev.filter((g) => g.id !== activeGroup.id));
      if (groups.length > 1) {
        const nextGroup = groups.find((g) => g.id !== activeGroup.id);
        setSelectedGroupId(nextGroup?.id || null);
      } else {
        setSelectedGroupId(null);
      }

      // Open Undo Window (30s)
      setUndoState({
        mergeLogId: res.mergeLogId,
        primaryTitle: priTitle,
        secondaryTitle: secTitle,
        remainingSeconds: 30,
      });

      toast({
        title: t('duplicatesView.items_merged'),
        description: t('duplicatesView.merged_into_attachments_notes_tags_and', {
          secTitle,
          priTitle,
        }),
      });
    } catch (err: unknown) {
      console.error('Failed to merge items:', err);
      toast({
        title: t('duplicatesView.merge_failed'),
        description: (err as Error).message,
        variant: 'danger',
      });
    } finally {
      setIsMerging(false);
    }
  };

  const handleUndo = async () => {
    if (!undoState) return;
    const { mergeLogId, secondaryTitle } = undoState;
    try {
      await ipc.undoMerge(workspaceId, mergeLogId);
      setUndoState(null);
      toast({
        title: t('duplicatesView.merge_undone'),
        description: t('duplicatesView.restored_and_reverted_all_associations', { secondaryTitle }),
      });
      loadDuplicates();
    } catch (err: unknown) {
      console.error('Failed to undo merge:', err);
      toast({
        title: t('duplicatesView.undo_failed'),
        description: (err as Error).message,
        variant: 'danger',
      });
    }
  };

  const handleDismiss = async () => {
    if (!primaryDetail || !secondaryDetail || !activeGroup) return;

    try {
      await ipc.dismissDuplicate(
        workspaceId,
        primaryDetail.reference.id,
        secondaryDetail.reference.id,
      );
      setGroups((prev) => prev.filter((g) => g.id !== activeGroup.id));
      if (groups.length > 1) {
        const nextGroup = groups.find((g) => g.id !== activeGroup.id);
        setSelectedGroupId(nextGroup?.id || null);
      } else {
        setSelectedGroupId(null);
      }

      toast({
        title: t('duplicatesView.marked_as_not_a_duplicate'),
        description: t('duplicatesView.notebarn_will_remember_this_pair_and'),
      });
    } catch (err: unknown) {
      console.error('Failed to dismiss duplicate:', err);
      toast({
        title: t('duplicatesView.dismissal_failed'),
        description: (err as Error).message,
        variant: 'danger',
      });
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-page)] text-[var(--text-primary)]">
      {/* 1. Header Toolbar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] px-4 bg-[var(--bg-page)]">
        <div className="flex items-center gap-2.5">
          <CopyCheck className="h-4 w-4 text-[var(--accent)]" />
          <h1 className="text-sm font-semibold tracking-tight">
            {t('duplicatesView.duplicate_detection_merge')}
          </h1>
          <Badge color="default" className="text-[11px] font-medium">
            {t('duplicates.pairs', { count: groups.length })}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={loadDuplicates}
            disabled={isLoading}
            className="h-7 text-xs gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            {t('duplicatesView.scan_library')}
          </Button>
        </div>
      </header>

      {/* 2. Main Split Area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Master List */}
        <div className="flex w-80 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-sidebar)]">
          <div className="p-2 border-b border-[var(--border)] text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            {t('duplicatesView.potential_duplicates')}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {isLoading ? (
              <div className="space-y-2 p-1">
                <Skeleton className="h-16 w-full rounded-[var(--r-sm)]" />
                <Skeleton className="h-16 w-full rounded-[var(--r-sm)]" />
                <Skeleton className="h-16 w-full rounded-[var(--r-sm)]" />
              </div>
            ) : groups.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center p-4 text-center">
                <CheckCircle2 className="h-8 w-8 text-[var(--success)] mb-2 opacity-80" />
                <p className="text-xs font-medium">{t('duplicatesView.no_duplicates_found')}</p>
                <p className="text-[11px] text-[var(--text-tertiary)] mt-1">
                  {t('duplicatesView.your_library_is_clean_scan_anytime')}
                </p>
              </div>
            ) : (
              groups.map((g) => {
                const isSelected = g.id === selectedGroupId;
                const matchPercent = Math.round(g.confidence * 100);
                const itemA = g.items[0];
                const itemB = g.items[1];

                return (
                  <button
                    type="button"
                    key={g.id}
                    onClick={() => {
                      setSelectedGroupId(g.id);
                      setIsSwapped(false);
                    }}
                    className={`w-full text-left p-2.5 rounded-[var(--r-sm)] border transition-colors ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--bg-selected)] text-[var(--text-primary)]'
                        : 'border-[var(--border)] bg-[var(--bg-page)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-xs font-medium truncate flex-1">
                        {itemA?.title || t('duplicatesView.untitled_reference')}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          matchPercent === 100
                            ? 'bg-emerald-500/15 text-[var(--success)]'
                            : matchPercent >= 90
                              ? 'bg-sky-500/15 text-[var(--info)]'
                              : 'bg-amber-500/15 text-[var(--warning)]'
                        }`}
                      >
                        {matchPercent}%
                      </span>
                    </div>

                    <p className="text-[11px] text-[var(--text-tertiary)] truncate mb-1">
                      {t('duplicatesView.vs')}{' '}
                      {itemB?.title || t('duplicatesView.untitled_reference')}
                    </p>

                    <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
                      <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                      <span className="truncate">{g.matchDetails}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side-by-Side Comparison & Merge Editor */}
        <div className="flex flex-1 flex-col overflow-y-auto bg-[var(--bg-page)]">
          {isLoadingDetails ? (
            <div className="p-6 space-y-4">
              <Skeleton className="h-10 w-full" />
              <div className="grid grid-cols-2 gap-4">
                <Skeleton className="h-48 w-full" />
                <Skeleton className="h-48 w-full" />
              </div>
            </div>
          ) : !activeGroup || !primaryDetail || !secondaryDetail ? (
            <div className="flex h-full w-full items-center justify-center p-8">
              <EmptyState
                icon={<CopyCheck className="h-10 w-10 text-[var(--accent)]" />}
                title={t('duplicatesView.select_a_duplicate_group')}
                description={t('duplicatesView.choose_a_pair_of_potential_duplicate')}
                action={
                  <Button variant="secondary" onClick={loadDuplicates} className="gap-2">
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t('duplicatesView.refresh_list')}
                  </Button>
                }
                className="max-w-md"
              />
            </div>
          ) : (
            <div className="flex flex-col p-6 space-y-6">
              {/* Pair Actions Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-card)]">
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                      {t('duplicatesView.match_details')}
                    </span>
                    <Badge color="default" className="text-[10px]">
                      {activeGroup.matchType.replace('_', ' ')}
                    </Badge>
                  </div>
                  <span className="text-sm font-medium mt-0.5">{activeGroup.matchDetails}</span>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleSwap}
                    className="h-8 text-xs gap-1.5"
                    title={t('duplicatesView.swap_which_item_survives_as_the')}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    {t('duplicatesView.swap_survivor')}
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleDismiss}
                    className="h-8 text-xs gap-1.5"
                  >
                    <X className="h-3.5 w-3.5 text-[var(--danger)]" />
                    {t('duplicatesView.not_a_duplicate')}
                  </Button>

                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleMerge}
                    disabled={isMerging}
                    className="h-8 text-xs gap-1.5 bg-[var(--accent)] text-[var(--text-on-accent)] hover:opacity-90"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    {isMerging ? t('duplicatesView.merging') : t('duplicatesView.merge_items')}
                  </Button>
                </div>
              </div>

              {/* Side-by-side Column Headers */}
              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 rounded-[var(--r-sm)] border-2 border-[var(--accent)] bg-[var(--bg-selected)] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--text-on-accent)]">
                      {t('duplicatesView.survivor_primary')}
                    </span>
                    <span className="text-xs font-medium truncate">
                      {primaryDetail.reference.title}
                    </span>
                  </div>
                  {onOpenItem && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenItem(primaryDetail.reference.id)}
                      className="h-6 text-[11px] px-2"
                    >
                      {t('duplicatesView.view')}
                    </Button>
                  )}
                </div>

                <div className="p-3 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-sidebar)] flex items-center justify-between opacity-85">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/20 text-[var(--warning)]">
                      {t('duplicatesView.merged_soft_deleted')}
                    </span>
                    <span className="text-xs font-medium truncate">
                      {secondaryDetail.reference.title}
                    </span>
                  </div>
                  {onOpenItem && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenItem(secondaryDetail.reference.id)}
                      className="h-6 text-[11px] px-2"
                    >
                      {t('duplicatesView.view')}
                    </Button>
                  )}
                </div>
              </div>

              {/* Per-field Choice Rows */}
              <div className="space-y-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                  {t('duplicatesView.per_field_selection_click_to_choose')}
                </span>

                <FieldChoiceRow
                  label={t('duplicatesView.title')}
                  fieldKey="title"
                  valA={primaryDetail.reference.title}
                  valB={secondaryDetail.reference.title}
                  selectedVal={fieldChoices.title}
                  onSelect={handleFieldSelect}
                />

                <FieldChoiceRow
                  label={t('duplicatesView.item_type')}
                  fieldKey="itemType"
                  valA={primaryDetail.reference.itemType}
                  valB={secondaryDetail.reference.itemType}
                  selectedVal={fieldChoices.itemType}
                  onSelect={handleFieldSelect}
                />

                <FieldChoiceRow
                  label={t('duplicatesView.authors_creators')}
                  fieldKey="creatorsSummary"
                  valA={primaryDetail.creators
                    .map((c) => c.literalName || `${c.firstName || ''} ${c.lastName || ''}`.trim())
                    .join(', ')}
                  valB={secondaryDetail.creators
                    .map((c) => c.literalName || `${c.firstName || ''} ${c.lastName || ''}`.trim())
                    .join(', ')}
                  selectedVal={primaryDetail.creators
                    .map((c) => c.literalName || `${c.firstName || ''} ${c.lastName || ''}`.trim())
                    .join(', ')}
                  isReadOnly
                />

                <FieldChoiceRow
                  label={t('duplicatesView.date_year')}
                  fieldKey="date"
                  valA={primaryDetail.reference.date}
                  valB={secondaryDetail.reference.date}
                  selectedVal={fieldChoices.date}
                  onSelect={handleFieldSelect}
                />

                <FieldChoiceRow
                  label={t('duplicatesView.publication_journal')}
                  fieldKey="publicationTitle"
                  valA={primaryDetail.reference.publicationTitle}
                  valB={secondaryDetail.reference.publicationTitle}
                  selectedVal={fieldChoices.publicationTitle}
                  onSelect={handleFieldSelect}
                />

                <FieldChoiceRow
                  label="DOI"
                  fieldKey="doi"
                  valA={primaryDetail.reference.doi}
                  valB={secondaryDetail.reference.doi}
                  selectedVal={fieldChoices.doi}
                  onSelect={handleFieldSelect}
                />

                <FieldChoiceRow
                  label={t('duplicatesView.volume_issue_pages')}
                  fieldKey="volume"
                  valA={
                    primaryDetail.reference.volume
                      ? t('duplicatesView.vol_issue_pp', {
                          volume: primaryDetail.reference.volume,
                          value: primaryDetail.reference.issue || '-',
                          value2: primaryDetail.reference.pages || '-',
                        })
                      : null
                  }
                  valB={
                    secondaryDetail.reference.volume
                      ? t('duplicatesView.vol_issue_pp', {
                          volume: secondaryDetail.reference.volume,
                          value: secondaryDetail.reference.issue || '-',
                          value2: secondaryDetail.reference.pages || '-',
                        })
                      : null
                  }
                  selectedVal={
                    fieldChoices.volume
                      ? t('duplicatesView.vol_issue_pp', {
                          volume: fieldChoices.volume,
                          value: fieldChoices.issue || '-',
                          value2: fieldChoices.pages || '-',
                        })
                      : null
                  }
                  onSelect={(k, _) => {
                    if (k === 'volume') {
                      setFieldChoices((prev) => ({
                        ...prev,
                        volume: secondaryDetail.reference.volume,
                        issue: secondaryDetail.reference.issue,
                        pages: secondaryDetail.reference.pages,
                      }));
                    }
                  }}
                />

                <FieldChoiceRow
                  label={t('duplicatesView.abstract')}
                  fieldKey="abstractText"
                  valA={primaryDetail.reference.abstractText}
                  valB={secondaryDetail.reference.abstractText}
                  selectedVal={fieldChoices.abstractText}
                  onSelect={handleFieldSelect}
                  isParagraph
                />

                <FieldChoiceRow
                  label={t('duplicatesView.url')}
                  fieldKey="url"
                  valA={primaryDetail.reference.url}
                  valB={secondaryDetail.reference.url}
                  selectedVal={fieldChoices.url}
                  onSelect={handleFieldSelect}
                />
              </div>

              {/* Automatic Children Preservation Summary */}
              <div className="p-4 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-sidebar)] space-y-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[var(--accent)]" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    {t('duplicatesView.automatic_record_preservation')}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-tertiary)]">
                  {t('duplicatesView.merging_automatically_re_parents_and_com')}
                </p>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div className="p-2.5 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                    <div className="flex items-center gap-1.5 text-[var(--text-secondary)] mb-1">
                      <Paperclip className="h-3.5 w-3.5" />
                      <span className="font-medium">{t('duplicatesView.attachments')}</span>
                    </div>
                    <span className="text-sm font-semibold">
                      {t('duplicatesView.total', {
                        value:
                          primaryDetail.attachments.length + secondaryDetail.attachments.length,
                      })}
                    </span>
                    <span className="block text-[10px] text-[var(--text-tertiary)]">
                      {t('duplicatesView.primary_secondary', {
                        count: primaryDetail.attachments.length,
                        count2: secondaryDetail.attachments.length,
                      })}
                    </span>
                  </div>

                  <div className="p-2.5 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                    <div className="flex items-center gap-1.5 text-[var(--text-secondary)] mb-1">
                      <FileText className="h-3.5 w-3.5" />
                      <span className="font-medium">{t('duplicatesView.notes')}</span>
                    </div>
                    <span className="text-sm font-semibold">
                      {t('duplicatesView.total', {
                        value: primaryDetail.notes.length + secondaryDetail.notes.length,
                      })}
                    </span>
                    <span className="block text-[10px] text-[var(--text-tertiary)]">
                      {t('duplicatesView.primary_secondary', {
                        count: primaryDetail.notes.length,
                        count2: secondaryDetail.notes.length,
                      })}
                    </span>
                  </div>

                  <div className="p-2.5 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                    <div className="flex items-center gap-1.5 text-[var(--text-secondary)] mb-1">
                      <Tag className="h-3.5 w-3.5" />
                      <span className="font-medium">{t('duplicatesView.tags')}</span>
                    </div>
                    <span className="text-sm font-semibold">
                      {t('duplicatesView.unique', {
                        size: new Set([
                          ...primaryDetail.tags.map((t) => t.name),
                          ...secondaryDetail.tags.map((t) => t.name),
                        ]).size,
                      })}
                    </span>
                    <span className="block text-[10px] text-[var(--text-tertiary)]">
                      {t('duplicatesView.union_merged')}
                    </span>
                  </div>

                  <div className="p-2.5 rounded bg-[var(--bg-page)] border border-[var(--border)]">
                    <div className="flex items-center gap-1.5 text-[var(--text-secondary)] mb-1">
                      <Folder className="h-3.5 w-3.5" />
                      <span className="font-medium">{t('duplicatesView.collections')}</span>
                    </div>
                    <span className="text-sm font-semibold">
                      {t('duplicatesView.unique', {
                        size: new Set([
                          ...primaryDetail.collections.map((c) => c.id),
                          ...secondaryDetail.collections.map((c) => c.id),
                        ]).size,
                      })}
                    </span>
                    <span className="block text-[10px] text-[var(--text-tertiary)]">
                      {t('duplicatesView.union_merged')}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. Floating Undo Window / Toast */}
      {undoState && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-3 rounded-[var(--r-md)] bg-[var(--text-primary)] text-[var(--bg-page)] shadow-lg animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="flex items-center gap-2 text-xs">
            <Check className="h-4 w-4 text-emerald-400" />
            <span>
              {t('duplicatesView.merged_into', {
                secondaryTitle: undoState.secondaryTitle,
                primaryTitle: undoState.primaryTitle,
              })}
            </span>
          </div>

          <div className="flex items-center gap-2 border-l border-white/20 pl-3">
            <button
              type="button"
              onClick={handleUndo}
              className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 flex items-center gap-1 underline underline-offset-2"
            >
              <Undo2 className="h-3.5 w-3.5" />
              {t('duplicatesView.undo_merge_s', { remainingSeconds: undoState.remainingSeconds })}
            </button>
            <button
              type="button"
              onClick={() => setUndoState(null)}
              className="h-4 w-4 rounded hover:bg-white/20 flex items-center justify-center text-white/70"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface FieldChoiceRowProps {
  label: string;
  fieldKey: keyof MergeFieldChoices | (string & {});
  valA: string | null | undefined;
  valB: string | null | undefined;
  selectedVal: string | null | undefined;
  onSelect?: (key: keyof MergeFieldChoices, val: string | null | undefined) => void;
  isParagraph?: boolean;
  isReadOnly?: boolean;
}

function FieldChoiceRow({
  label,
  fieldKey,
  valA,
  valB,
  selectedVal,
  onSelect,
  isParagraph = false,
  isReadOnly = false,
}: FieldChoiceRowProps) {
  const isASelected = selectedVal === valA;
  const isBSelected = selectedVal === valB;

  return (
    <div className="flex flex-col space-y-1">
      <span className="text-[11px] font-medium text-[var(--text-tertiary)]">{label}</span>
      <div className="grid grid-cols-2 gap-4">
        {/* Choice A */}
        <div
          role={isReadOnly ? undefined : 'button'}
          tabIndex={isReadOnly ? undefined : 0}
          onClick={() => !isReadOnly && onSelect?.(fieldKey as keyof MergeFieldChoices, valA)}
          onKeyDown={(e) => {
            if (!isReadOnly && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onSelect?.(fieldKey as keyof MergeFieldChoices, valA);
            }
          }}
          className={`p-2.5 rounded-[var(--r-sm)] border text-xs transition-colors flex items-start gap-2 ${
            isASelected
              ? 'border-[var(--accent)] bg-[var(--bg-selected)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--bg-page)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
          } ${isReadOnly ? 'cursor-default' : 'cursor-pointer'}`}
        >
          {!isReadOnly && (
            <div
              className={`h-4 w-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                isASelected
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]'
                  : 'border-[var(--border-strong)] bg-transparent'
              }`}
            >
              {isASelected && <Check className="h-2.5 w-2.5" />}
            </div>
          )}
          <div className="flex-1 overflow-hidden">
            {valA ? (
              <p
                className={
                  isParagraph ? 'line-clamp-3 text-xs leading-relaxed' : 'truncate font-medium'
                }
              >
                {valA}
              </p>
            ) : (
              <span className="italic text-[var(--text-tertiary)]">
                {t('duplicatesView.empty')}
              </span>
            )}
          </div>
        </div>

        {/* Choice B */}
        <div
          role={isReadOnly ? undefined : 'button'}
          tabIndex={isReadOnly ? undefined : 0}
          onClick={() => !isReadOnly && onSelect?.(fieldKey as keyof MergeFieldChoices, valB)}
          onKeyDown={(e) => {
            if (!isReadOnly && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onSelect?.(fieldKey as keyof MergeFieldChoices, valB);
            }
          }}
          className={`p-2.5 rounded-[var(--r-sm)] border text-xs transition-colors flex items-start gap-2 ${
            isBSelected
              ? 'border-[var(--accent)] bg-[var(--bg-selected)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--bg-page)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
          } ${isReadOnly ? 'cursor-default' : 'cursor-pointer'}`}
        >
          {!isReadOnly && (
            <div
              className={`h-4 w-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                isBSelected
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]'
                  : 'border-[var(--border-strong)] bg-transparent'
              }`}
            >
              {isBSelected && <Check className="h-2.5 w-2.5" />}
            </div>
          )}
          <div className="flex-1 overflow-hidden">
            {valB ? (
              <p
                className={
                  isParagraph ? 'line-clamp-3 text-xs leading-relaxed' : 'truncate font-medium'
                }
              >
                {valB}
              </p>
            ) : (
              <span className="italic text-[var(--text-tertiary)]">
                {t('duplicatesView.empty')}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
