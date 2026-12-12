// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AddCitedResult,
  ChatPassage,
  CitedLookup,
  CitedWork,
  Preview,
  ReadingOutcome,
  ReadingPart,
  ReadingTask,
} from '@notebarn/core';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { writeNewPageDocument } from '../../../lib/pageDocument';
import { buildReadingPageDoc } from '../../../lib/readingPage';
import { AiPreviewDialog } from '../AiPreviewDialog';
import { aiMessage } from '../aiMessage';
import { SourceChip } from '../chat/ChatMessageView';
import type { ReadingRequest } from './readingEvents';

interface ReadingHelpPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  request: ReadingRequest | null;
  /** Opens the paper at the page a chip points to. */
  onOpenPassage: (passage: ChatPassage) => void;
  onOpenPage: (pageId: string) => void;
}

const TASKS: { task: ReadingTask; label: () => string; title: (item: string) => string }[] = [
  {
    task: 'summary',
    label: () => t('reading.task_summary'),
    title: (item) => t('reading.page_title_summary', { item }),
  },
  {
    task: 'key_claims',
    label: () => t('reading.task_key_claims'),
    title: (item) => t('reading.page_title_key_claims', { item }),
  },
  {
    task: 'methods',
    label: () => t('reading.task_methods'),
    title: (item) => t('reading.page_title_methods', { item }),
  },
  {
    task: 'glossary',
    label: () => t('reading.task_glossary'),
    title: (item) => t('reading.page_title_glossary', { item }),
  },
];

function declinedText(part: ReadingPart): string {
  return part.declined === 'no_valid_claims'
    ? t('reading.not_supported_invalid')
    : t('reading.not_supported');
}

/** The statements of one result, each with the pages it rests on, or "No source found". */
function Items({
  parts,
  onOpenPassage,
}: {
  parts: ReadingPart[];
  onOpenPassage: (passage: ChatPassage) => void;
}) {
  return (
    <div className="space-y-3">
      {parts.map((part) => (
        <section key={part.part} data-testid="reading-part">
          {parts.length > 1 ? (
            <h3 className="mb-1 text-xs font-medium text-text-secondary">
              {t('reading.part_of', {
                part: part.part + 1,
                parts: part.parts,
                first: part.firstPage,
                last: part.lastPage,
              })}
            </h3>
          ) : null}
          {part.declined ? (
            <p className="text-sm text-text-primary" data-testid="reading-declined">
              {declinedText(part)}
            </p>
          ) : (
            <ul className="space-y-2">
              {part.items.map((item) => {
                const cited = item.passageIds
                  .map((id) => part.passages.find((p) => p.id === id))
                  .filter((p): p is ChatPassage => Boolean(p));
                return (
                  <li
                    key={item.text}
                    className="text-sm text-text-primary"
                    data-testid="reading-item"
                  >
                    <span>{item.text}</span>{' '}
                    {cited.length === 0 ? (
                      <span
                        className="rounded-md border border-border px-1.5 py-0.5 text-[11px] text-text-secondary"
                        data-testid="reading-no-source"
                      >
                        {t('reading.no_source')}
                      </span>
                    ) : (
                      <span className="inline-flex flex-wrap gap-1 align-baseline">
                        {cited.map((passage) => (
                          <SourceChip
                            key={passage.id}
                            passage={passage}
                            onOpen={onOpenPassage}
                            testId="reading-chip"
                          />
                        ))}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {part.dropped > 0 ? (
            <p className="mt-1 text-[11px] text-text-secondary">
              {t('reading.dropped', { count: part.dropped })}
            </p>
          ) : null}
        </section>
      ))}
    </div>
  );
}

/**
 * Reading help beside the paper: a summary, key claims, methods or glossary; an explanation of a
 * selection; and what the paper cites that the library lacks. Nothing leaves the computer until
 * the preview is approved, and nothing is saved until "Save as page".
 */
export function ReadingHelpPanel({
  open,
  onOpenChange,
  workspaceId,
  request,
  onOpenPassage,
  onOpenPage,
}: ReadingHelpPanelProps) {
  const [aiOff, setAiOff] = React.useState<string | null>(null);
  const [blocked, setBlocked] = React.useState<string | null>(null);
  const [task, setTask] = React.useState<ReadingTask | null>(null);
  const [results, setResults] = React.useState<Partial<Record<ReadingTask, ReadingPart[]>>>({});
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState('');
  const [saved, setSaved] = React.useState<{ id: string; title: string } | null>(null);
  const [lookup, setLookup] = React.useState<CitedLookup | null>(null);
  const [lookingUp, setLookingUp] = React.useState(false);
  const [adds, setAdds] = React.useState<Record<string, AddCitedResult | 'adding' | string>>({});

  // A new request starts clean.
  const requestKey = request ? JSON.stringify(request) : '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the request changes
  React.useEffect(() => {
    setTask(null);
    setResults({});
    setPreview(null);
    setError(null);
    setAnnouncement('');
    setSaved(null);
    setLookup(null);
    setAdds({});
  }, [requestKey]);

  // Which switches are off, and whether this paper or page is marked No AI.
  React.useEffect(() => {
    if (!open || !request) return;
    let active = true;
    (async () => {
      try {
        const settings = await ipc.getAiSettings(workspaceId);
        if (!active) return;
        if (!settings.appEnabled)
          setAiOff(
            t('cites.ai_off', { reason: t('readingHelpPanel.ai_is_switched_off_in_settings') }),
          );
        else if (!settings.workspace.aiEnabled)
          setAiOff(
            t('cites.ai_off', { reason: t('readingHelpPanel.ai_is_switched_off_for_this') }),
          );
        else setAiOff(null);
      } catch {
        if (active) setAiOff(null);
      }
      try {
        const target =
          request.mode === 'explain' && request.source.kind === 'editor'
            ? await ipc.getAiExclusionState('page', request.source.pageId)
            : request.mode === 'explain'
              ? request.referenceId
                ? await ipc.getAiExclusionState('reference', request.referenceId)
                : null
              : await ipc.getAiExclusionState('reference', request.referenceId);
        if (active)
          setBlocked(target?.coveredBy ? (target.reason ?? t('readingHelpPanel.no_ai')) : null);
      } catch {
        if (active) setBlocked(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, request, workspaceId]);

  const store = (outcome: ReadingOutcome) => {
    if (outcome.status === 'needs_consent') {
      setPreview(outcome.preview);
      return;
    }
    if (outcome.status === 'entries') {
      void compareEntries(outcome);
      return;
    }
    const part = outcome.part;
    setResults((previous) => {
      const earlier = part.part === 0 ? [] : (previous[part.task] ?? []);
      return { ...previous, [part.task]: [...earlier, part] };
    });
    setTask(part.task);
    setAnnouncement(t('reading.announce_done', { count: part.items.length }));
  };

  const compareEntries = async (outcome: Extract<ReadingOutcome, { status: 'entries' }>) => {
    try {
      const compared = await ipc.compareListedReferences(workspaceId, outcome.entries);
      setLookup(compared);
    } catch (failure) {
      setError(aiMessage(failure, t('reading.error_prefix')));
    }
  };

  const attempt = async (action: () => Promise<ReadingOutcome>) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      store(await action());
    } catch (failure) {
      setError(aiMessage(failure, t('reading.error_prefix')));
    } finally {
      setBusy(false);
    }
  };

  const runTask = (chosen: ReadingTask, part = 0) => {
    if (request?.mode !== 'help') return;
    setTask(chosen);
    void attempt(() => ipc.runReadingHelp(workspaceId, request.attachmentId, chosen, part));
  };

  // Explaining starts when the panel opens on a selection: choosing "Explain" was the action.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per request
  React.useEffect(() => {
    if (!open || request?.mode !== 'explain') return;
    void attempt(() => ipc.explainSelection(workspaceId, request.source, request.selection));
  }, [open, requestKey]);

  // The free lookup starts when the panel opens on "what this paper cites".
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per request
  React.useEffect(() => {
    if (!open || request?.mode !== 'cites') return;
    let active = true;
    setLookingUp(true);
    ipc
      .findCitedReferences(request.referenceId)
      .then((found) => active && setLookup(found))
      .catch((failure) => active && setError(aiMessage(failure, t('reading.error_prefix'))))
      .finally(() => active && setLookingUp(false));
    return () => {
      active = false;
    };
  }, [open, requestKey]);

  const confirm = async (dontAskAgain: boolean) => {
    if (!preview) return;
    setBusy(true);
    try {
      const outcome = await ipc.confirmReadingHelp(preview.id, dontAskAgain);
      setPreview(null);
      store(outcome);
    } catch (failure) {
      setPreview(null);
      setError(aiMessage(failure, t('reading.error_prefix')));
    } finally {
      setBusy(false);
    }
  };

  const cancelPreview = () => {
    if (preview) void ipc.cancelAiPreview(preview.id);
    setPreview(null);
  };

  const readReferenceList = () => {
    if (request?.mode !== 'cites' || !request.attachmentId) return;
    const attachmentId = request.attachmentId;
    void attempt(() => ipc.extractCitedReferences(workspaceId, attachmentId));
  };

  const add = async (work: CitedWork) => {
    setAdds((previous) => ({ ...previous, [work.key]: 'adding' }));
    try {
      const result = await ipc.addCitedReference(workspaceId, work);
      setAdds((previous) => ({ ...previous, [work.key]: result }));
    } catch (failure) {
      setAdds((previous) => ({
        ...previous,
        [work.key]: t('cites.add_failed', { message: aiMessage(failure, '') }),
      }));
    }
  };

  const current = task ? (results[task] ?? []) : [];
  const last = current[current.length - 1];
  const nextPart = last && last.part + 1 < last.parts ? last.part + 1 : null;
  const itemTitle = request?.title ?? '';
  const referenceId = request && request.mode !== 'explain' ? request.referenceId : null;

  const savePage = async () => {
    if (!task || current.length === 0) return;
    setBusy(true);
    try {
      const entry = TASKS.find((t2) => t2.task === task);
      const title =
        task === 'explain'
          ? t('reading.page_title_explain', { item: itemTitle })
          : (entry?.title(itemTitle) ?? itemTitle);
      const page = await ipc.createPage({
        workspaceId,
        parentPageId: null,
        title,
        icon: '📖',
        coverUrl: null,
        position: null,
      });
      await writeNewPageDocument(
        workspaceId,
        page.id,
        buildReadingPageDoc(referenceId, itemTitle, current, t('reading.page_source')),
      );
      setSaved({ id: page.id, title });
    } catch {
      setError(t('reading.save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const aiDisabled = blocked !== null;
  const heading =
    request?.mode === 'cites'
      ? t('cites.title')
      : request?.mode === 'explain'
        ? t('reading.explain_title')
        : t('reading.title');

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-3 p-4 sm:max-w-md"
          data-testid="reading-help-panel"
          onInteractOutside={(event) => event.preventDefault()}
        >
          <SheetHeader>
            <SheetTitle>{heading}</SheetTitle>
            <SheetDescription>
              {request?.mode === 'cites' ? t('cites.description') : t('reading.description')}
            </SheetDescription>
          </SheetHeader>

          {request ? (
            <p className="text-xs text-text-secondary">
              <span className="font-medium text-text-primary">{t('reading.paper_label')}: </span>
              {itemTitle}
            </p>
          ) : null}

          {blocked && request?.mode !== 'cites' ? (
            <p
              className="rounded-md border border-border p-2 text-xs text-text-primary"
              data-testid="reading-blocked"
            >
              {t('reading.blocked', { reason: blocked })}
            </p>
          ) : null}

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" data-testid="reading-body">
            {request?.mode === 'help' ? (
              <fieldset className="flex flex-wrap gap-1.5">
                <legend className="sr-only">{t('reading.tasks_label')}</legend>
                {TASKS.map((entry) => (
                  <Button
                    key={entry.task}
                    type="button"
                    size="sm"
                    variant={task === entry.task ? 'primary' : 'secondary'}
                    aria-pressed={task === entry.task}
                    disabled={busy || aiDisabled}
                    onClick={() => runTask(entry.task)}
                    data-testid={`reading-task-${entry.task}`}
                  >
                    {entry.label()}
                  </Button>
                ))}
              </fieldset>
            ) : null}

            {request?.mode === 'explain' ? (
              <blockquote
                className="border-l-2 border-border pl-2 text-xs text-text-secondary"
                data-testid="reading-selection"
              >
                <span className="sr-only">{t('reading.explain_selection')}: </span>
                {request.selection.slice(0, 400)}
              </blockquote>
            ) : null}

            {busy && !preview ? (
              <p className="text-xs text-text-secondary" role="status">
                {t('reading.running')}
              </p>
            ) : null}

            {current.length > 0 ? (
              <div className="space-y-2" data-testid="reading-result">
                <p
                  className="text-[11px] font-medium text-text-secondary"
                  data-testid="reading-label"
                >
                  {t('reading.label')}
                </p>
                <Items parts={current} onOpenPassage={onOpenPassage} />
                {last?.model ? (
                  <p className="text-[11px] text-text-secondary">
                    {t('reading.model_line', { model: last.model })}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  {nextPart !== null && last ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => task && runTask(task, nextPart)}
                      data-testid="reading-next-part"
                    >
                      {t('reading.next_part', { part: nextPart + 1, parts: last.parts })}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void savePage()}
                    data-testid="reading-save-page"
                  >
                    {busy ? t('reading.saving') : t('reading.save_page')}
                  </Button>
                </div>
                {saved ? (
                  <p
                    className="flex flex-wrap items-center gap-2 text-xs text-text-primary"
                    role="status"
                    data-testid="reading-saved"
                  >
                    {t('reading.saved', { title: saved.title })}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onOpenPage(saved.id)}
                    >
                      {t('reading.open_page')}
                    </Button>
                  </p>
                ) : null}
              </div>
            ) : null}

            {request?.mode === 'cites' ? (
              <CitesBody
                lookup={lookup}
                lookingUp={lookingUp}
                busy={busy}
                adds={adds}
                onAdd={(work) => void add(work)}
                canUseAi={Boolean(request.attachmentId)}
                aiOff={aiOff}
                aiBlocked={blocked}
                onReadList={readReferenceList}
              />
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-border p-2 text-xs text-text-primary"
              data-testid="reading-error"
            >
              {error}
            </p>
          ) : null}

          <div role="status" aria-live="polite" className="sr-only" data-testid="reading-live">
            {announcement}
          </div>
        </SheetContent>
      </Sheet>

      <AiPreviewDialog
        preview={preview}
        busy={busy}
        onConfirm={(dontAskAgain) => void confirm(dontAskAgain)}
        onCancel={cancelPreview}
      />
    </>
  );
}

function CitesBody({
  lookup,
  lookingUp,
  busy,
  adds,
  onAdd,
  canUseAi,
  aiOff,
  aiBlocked,
  onReadList,
}: {
  lookup: CitedLookup | null;
  lookingUp: boolean;
  busy: boolean;
  adds: Record<string, AddCitedResult | 'adding' | string>;
  onAdd: (work: CitedWork) => void;
  canUseAi: boolean;
  aiOff: string | null;
  aiBlocked: string | null;
  onReadList: () => void;
}) {
  if (lookingUp) {
    return (
      <p className="text-xs text-text-secondary" role="status">
        {t('cites.loading')}
      </p>
    );
  }
  if (!lookup) return null;

  const unavailable =
    lookup.status === 'no_doi'
      ? t('cites.no_doi')
      : lookup.status === 'no_open_alex_data'
        ? t('cites.no_data')
        : lookup.status === 'open_alex_off'
          ? t('cites.open_alex_off')
          : null;
  const aiReason = aiBlocked ? t('cites.ai_blocked', { reason: aiBlocked }) : aiOff;

  return (
    <div className="space-y-3" data-testid="cites-result" data-status={lookup.status}>
      {unavailable ? (
        <div className="space-y-2">
          <p className="text-sm text-text-primary" data-testid="cites-unavailable">
            {unavailable}
          </p>
          {canUseAi ? (
            <div className="space-y-1">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || aiReason !== null}
                onClick={onReadList}
                data-testid="cites-ai"
              >
                {t('cites.ai_button')}
              </Button>
              <p className="text-[11px] text-text-secondary" data-testid="cites-ai-note">
                {aiReason ?? t('cites.ai_hint')}
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <p className="text-sm text-text-primary" data-testid="cites-summary">
            {t('cites.summary', {
              total: lookup.total,
              inLibrary: lookup.inLibrary,
              missing: lookup.missing.length,
            })}
          </p>
          <p className="text-[11px] text-text-secondary">
            {lookup.from === 'paper_list' ? t('cites.from_paper') : t('cites.from_open_alex')}
          </p>
          {lookup.leftOut > 0 ? (
            <p className="text-[11px] text-text-secondary">
              {t('cites.left_out', { count: lookup.leftOut })}
            </p>
          ) : null}
          {lookup.missing.length === 0 ? (
            <p className="text-sm text-text-primary">{t('cites.none_missing')}</p>
          ) : (
            <ul aria-label={t('cites.missing_label')} className="space-y-2">
              {lookup.missing.map((work) => {
                const state = adds[work.key];
                const done = typeof state === 'object' ? state : null;
                return (
                  <li
                    key={work.key}
                    className="rounded-md border border-border p-2 text-xs"
                    data-testid="cites-missing"
                  >
                    <p className="font-medium text-text-primary">{work.title}</p>
                    <p className="text-text-secondary">
                      {[work.authors.slice(0, 3).join(', '), work.year, work.doi]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      {done ? (
                        <span role="status" data-testid="cites-added">
                          {done.status === 'added' ? t('cites.added') : t('cites.already')}
                        </span>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={state === 'adding'}
                          aria-label={t('cites.add_label', { title: work.title })}
                          onClick={() => onAdd(work)}
                          data-testid="cites-add"
                        >
                          {state === 'adding' ? t('cites.adding') : t('cites.add')}
                        </Button>
                      )}
                      {typeof state === 'string' && state !== 'adding' ? (
                        <span role="alert">{state}</span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
