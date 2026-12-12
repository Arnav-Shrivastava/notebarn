// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { CHECK_IDS, type CheckId, type CheckResult } from '@notebarn/citations';
import type {
  BackgroundJob,
  ChecklistPageSettings,
  CollectionWithCount,
  LinkPlan,
  Page,
  TagWithCount,
} from '@notebarn/core';
import { Button, IconButton } from '@notebarn/ui';
import { X } from 'lucide-react';
import * as React from 'react';
import {
  asLinkInputs,
  type ChecklistRun,
  type ListedItem,
  runPageChecklist,
} from '../../lib/checklist';
import { asMarkdown, checkName, headline, skipText, styleLine, why } from '../../lib/checklistText';
import { checklistFamily, useCitationSettings, useCitationStyles } from '../../lib/citationStyle';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { jumpToLocation, openPageEditor } from '../../lib/openPageEditors';
import { revalidateReferences } from '../../lib/referenceStore';
import { ItemDetailPanel } from '../library/ItemDetailPanel';
import { errorMessage } from './errorMessage';
import { BetaMarker } from './useMaturity';

const REASONS = ['i_checked_it', 'not_in_these_services', 'my_own_source', 'other'] as const;
const POLL_MS = 300;
const SELECT = 'rounded border border-border bg-[var(--bg-primary)] px-1 py-0.5 text-text-primary';

interface ChecklistPanelProps {
  page: Page;
  onClose: () => void;
  onShowPage: (pageId: string) => void;
  onOpenPdf?: (attachmentId: string, referenceId: string, title: string) => void;
}

/**
 * The pre-submission checklist for one page. Each item says what was found, where, and why it
 * matters. Only "Check DOIs and links" uses the internet, and it shows what it will ask first.
 */
export function ChecklistPanel({ page, onClose, onShowPage, onOpenPdf }: ChecklistPanelProps) {
  const { id: pageId, workspaceId } = page;
  const { styleId } = useCitationSettings();
  const styles = useCitationStyles();
  const chosen = styles.find((s) => s.id === styleId);
  const style = checklistFamily(styleId, chosen);
  const styleTitle = chosen?.title ?? styleId;
  const [settings, setSettings] = React.useState<ChecklistPageSettings | null>(null);
  const [collections, setCollections] = React.useState<CollectionWithCount[]>([]);
  const [tags, setTags] = React.useState<TagWithCount[]>([]);
  const [run, setRun] = React.useState<ChecklistRun | null>(null);
  const [busy, setBusy] = React.useState(true);
  const [message, setMessage] = React.useState<string | null>(null);
  const [showDismissed, setShowDismissed] = React.useState(false);
  // Items dismissed while the panel is open stay in view, so Undo is where the person is looking.
  const [justDismissed, setJustDismissed] = React.useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = React.useState<string | null>(null);
  const heading = React.useRef<HTMLHeadingElement>(null);
  const latest = React.useRef(0);

  React.useEffect(() => heading.current?.focus(), []);

  React.useEffect(() => {
    void Promise.all([
      ipc.getChecklistPageSettings(workspaceId, pageId),
      ipc.listCollections(workspaceId),
      ipc.listTags(workspaceId),
    ]).then(
      ([chosen, allCollections, allTags]) => {
        setSettings(chosen);
        setCollections(allCollections);
        setTags(allTags);
      },
      (error) => {
        setMessage(errorMessage(error));
        setBusy(false);
      },
    );
  }, [workspaceId, pageId]);

  const check = React.useCallback(async () => {
    if (!settings) return;
    latest.current += 1;
    const own = latest.current;
    setBusy(true);
    try {
      const result = await runPageChecklist({ workspaceId, pageId, settings, style });
      if (own !== latest.current) return;
      setRun(result);
      setMessage(null);
    } catch (error) {
      if (own === latest.current) setMessage(errorMessage(error));
    } finally {
      if (own === latest.current) setBusy(false);
    }
  }, [workspaceId, pageId, settings, style]);

  React.useEffect(() => {
    void check();
  }, [check]);

  const choose = (change: Partial<ChecklistPageSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...change };
    setSettings(next);
    void ipc
      .saveChecklistPageSettings(workspaceId, pageId, next)
      .catch((error) => setMessage(errorMessage(error)));
  };

  const act = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await check();
    } catch (error) {
      setMessage(errorMessage(error));
    }
  };

  const dismiss = (item: ListedItem) => {
    setJustDismissed((before) => new Set(before).add(item.key));
    void act(() => ipc.dismissChecklistItem(workspaceId, item.pageId, item.fingerprint));
  };

  const goTo = async (item: ListedItem) => {
    setMessage(null);
    if (!item.location) {
      if (item.referenceId) setEditing(item.referenceId);
      return;
    }
    if (!openPageEditor(item.location.pageId)) onShowPage(item.location.pageId);
    if (!(await jumpToLocation(item.location))) setMessage(t('checklist.gone'));
  };

  const copy = async () => {
    if (!run) return;
    try {
      await navigator.clipboard.writeText(
        asMarkdown(page.title || t('page.untitled'), styleTitle, run.report, run.items),
      );
      setMessage(t('checklist.copied'));
    } catch {
      setMessage(t('checklist.copy_failed'));
    }
  };

  if (editing) {
    return (
      <aside className="flex h-full w-96 shrink-0 flex-col" aria-label={t('checklist.title')}>
        <div className="border-b border-l border-border bg-page p-2">
          <Button
            size="sm"
            variant="ghost"
            data-testid="checklist-back"
            onClick={() => {
              setEditing(null);
              revalidateReferences();
              void check();
            }}
          >
            {t('checklist.back')}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <ItemDetailPanel
            itemId={editing}
            mode="peek"
            allCollections={collections}
            allTags={tags}
            onOpenPdf={onOpenPdf}
            onClose={() => {
              setEditing(null);
              void check();
            }}
          />
        </div>
      </aside>
    );
  }

  const open = run?.items.filter((i) => !i.dismissal) ?? [];
  const ran = run?.report.checks.filter((c) => !c.skipped).length ?? 0;

  return (
    <aside
      className="flex h-full w-96 shrink-0 flex-col overflow-hidden border-l border-border bg-page text-text-primary"
      aria-labelledby="checklist-title"
      data-testid="checklist-panel"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2
          id="checklist-title"
          ref={heading}
          tabIndex={-1}
          className="flex items-center gap-2 text-sm font-semibold"
        >
          {t('checklist.title')}
          <BetaMarker checkId="checklist" />
        </h2>
        <IconButton
          icon={<X className="h-4 w-4" />}
          aria-label={t('checklist.close')}
          size="sm"
          variant="ghost"
          onClick={onClose}
        />
      </div>

      <section
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs"
        aria-label={page.title || t('page.untitled')}
        aria-busy={busy}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard
        tabIndex={0}
      >
        {settings ? (
          <div className="space-y-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.includeSubpages}
                onChange={(event) => choose({ includeSubpages: event.target.checked })}
                data-testid="checklist-subpages"
              />
              {t('checklist.include_subpages')}
            </label>
            <label className="flex flex-wrap items-center gap-2">
              <span>{t('checklist.reading_list')}</span>
              <select
                className={`${SELECT} max-w-full`}
                value={settings.readingListId ?? ''}
                onChange={(event) => choose({ readingListId: event.target.value || null })}
                data-testid="checklist-reading-list"
              >
                <option value="">{t('checklist.no_list')}</option>
                {collections.map((collection) => (
                  <option key={collection.id} value={collection.id}>
                    {collection.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            data-testid="checklist-run"
            onClick={() => void check()}
          >
            {t('checklist.run_again')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!run}
            data-testid="checklist-copy"
            onClick={() => void copy()}
          >
            {t('checklist.copy')}
          </Button>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={showDismissed}
              onChange={(event) => setShowDismissed(event.target.checked)}
              data-testid="checklist-show-dismissed"
            />
            {t('checklist.show_dismissed')}
          </label>
        </div>

        {message ? (
          <p className="text-text-primary" role="alert" data-testid="checklist-message">
            {message}
          </p>
        ) : null}

        {run ? (
          <>
            <div className="space-y-1 text-text-secondary">
              <p data-testid="checklist-style">{styleLine(styleTitle)}</p>
              <p data-testid="checklist-summary">
                {t('checklist.summary', {
                  checks: ran,
                  citations: run.report.citations,
                  references: run.report.references,
                })}
              </p>
              {open.length === 0 ? (
                <p className="text-text-primary" data-testid="checklist-nothing">
                  {t('checklist.nothing')}
                </p>
              ) : null}
              <p>{t('checklist.limits')}</p>
            </div>

            {CHECK_IDS.map((id) => (
              <Group
                key={id}
                id={id}
                result={run.report.checks.find((c) => c.check === id)}
                items={run.items.filter(
                  (i) =>
                    i.check === id && (!i.dismissal || showDismissed || justDismissed.has(i.key)),
                )}
                count={open.filter((i) => i.check === id).length}
                onGoTo={(item) => void goTo(item)}
                onDismiss={dismiss}
                onUndo={(dismissalId) => void act(() => ipc.undoVerificationDismissal(dismissalId))}
              >
                {id === 'reference_status' && run.report.unverified > 0 ? (
                  <p className="text-text-secondary" data-testid="checklist-unverified">
                    {t('checklist.unverified', { count: run.report.unverified })}
                  </p>
                ) : null}
                {id === 'missing_fields' && run.report.uncheckedTypes > 0 ? (
                  <p className="text-text-secondary">
                    {t('checklist.unchecked_types', { count: run.report.uncheckedTypes })}
                  </p>
                ) : null}
                {id === 'dead_links' && run.targets.length > 0 ? (
                  <LinkCheck workspaceId={workspaceId} run={run} onDone={check} />
                ) : null}
              </Group>
            ))}
          </>
        ) : busy ? (
          <p className="text-text-secondary">{t('checklist.running')}</p>
        ) : null}
      </section>
    </aside>
  );
}

function Group({
  id,
  result,
  items,
  count,
  onGoTo,
  onDismiss,
  onUndo,
  children,
}: {
  id: CheckId;
  result: CheckResult | undefined;
  items: ListedItem[];
  count: number;
  onGoTo: (item: ListedItem) => void;
  onDismiss: (item: ListedItem) => void;
  onUndo: (dismissalId: string) => void;
  children?: React.ReactNode;
}) {
  const title = `checklist-group-${id}`;
  return (
    <section
      className="space-y-2 border-t border-border pt-3"
      aria-labelledby={title}
      data-testid={title}
    >
      <h3 id={title} className="text-xs font-semibold">
        {checkName(id)}
        {result?.skipped ? null : ` (${count})`}
      </h3>
      {result?.skipped ? (
        <p className="text-text-secondary" data-testid="checklist-skipped">
          {skipText(result.skipped)}
        </p>
      ) : items.length === 0 ? (
        <p className="text-text-secondary">{t('checklist.group_clear')}</p>
      ) : null}
      {items.length > 0 ? (
        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={item.key}
              className="space-y-1 rounded border border-border p-2"
              data-testid="checklist-item"
              data-code={item.code}
              data-dismissed={item.dismissal ? 'true' : 'false'}
            >
              <p className="break-words font-medium">{headline(item)}</p>
              {item.text ? <p className="break-words text-text-secondary">{item.text}</p> : null}
              {item.dismissal ? (
                <Dismissed id={item.dismissal.id} onUndo={onUndo} />
              ) : (
                <>
                  <details className="text-text-secondary">
                    <summary className="cursor-pointer">{t('checklist.why_title')}</summary>
                    <p className="pt-1">{why(item)}</p>
                  </details>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {item.location || item.referenceId ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        data-testid="checklist-go"
                        onClick={() => onGoTo(item)}
                      >
                        {t('checklist.go_to')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="checklist-dismiss"
                      onClick={() => onDismiss(item)}
                    >
                      {t('source.dismiss')}
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {children}
    </section>
  );
}

function Dismissed({ id, onUndo }: { id: string; onUndo: (id: string) => void }) {
  const [saved, setSaved] = React.useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 text-text-secondary">
      <span>{t('source.dismissed')}</span>
      <Button size="sm" variant="ghost" data-testid="checklist-undo" onClick={() => onUndo(id)}>
        {t('source.undo')}
      </Button>
      <label className="flex items-center gap-1">
        <span>{t('source.reason_label')}</span>
        <select
          className={SELECT}
          defaultValue=""
          data-testid="checklist-reason"
          onChange={(event) => {
            const reason = event.target.value;
            if (!reason) return;
            void ipc.setDismissalReason(id, reason).then(
              () => setSaved(true),
              () => setSaved(false),
            );
          }}
        >
          <option value="">{t('verify.reason_none')}</option>
          {REASONS.map((reason) => (
            <option key={reason} value={reason}>
              {t(`verify.reason_${reason}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      {saved ? <span>{t('source.reason_saved')}</span> : null}
    </div>
  );
}

function planText(plan: LinkPlan): string {
  if (plan.dois + plan.addresses === 0) return t('checklist.links.nothing_new');
  return plan.addresses > 0
    ? t('checklist.links.plan', { dois: plan.dois, addresses: plan.addresses, sites: plan.sites })
    : t('checklist.links.plan_dois', { dois: plan.dois });
}

/** The one part that goes online: the plan first, then a background job that can be stopped. */
function LinkCheck({
  workspaceId,
  run,
  onDone,
}: {
  workspaceId: string;
  run: ChecklistRun;
  onDone: () => Promise<void>;
}) {
  const [alsoWeb, setAlsoWeb] = React.useState(false);
  const [plan, setPlan] = React.useState<LinkPlan | null>(null);
  const [job, setJob] = React.useState<BackgroundJob | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const inputs = () => asLinkInputs(run.targets);

  const running = job?.status === 'queued' || job?.status === 'running';
  const jobId = job?.id;

  React.useEffect(() => {
    if (!jobId || !running) return;
    const timer = window.setInterval(() => {
      void ipc.getBackgroundJob(jobId).then((fresh) => {
        setJob({ ...fresh });
        if (fresh.status === 'queued' || fresh.status === 'running') return;
        if (fresh.status === 'cancelled') setMessage(t('checklist.links.stopped'));
        if (fresh.status === 'failed') setMessage(t('checklist.links.failed'));
        void onDone();
      });
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [jobId, running, onDone]);

  const attempt = async (action: () => Promise<void>) => {
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(errorMessage(error));
    }
  };

  const { dois, addresses } = run.report.unchecked;
  return (
    <div className="space-y-2" data-testid="checklist-links">
      {dois + addresses > 0 ? (
        <p className="text-text-secondary">{t('checklist.links.unchecked', { dois, addresses })}</p>
      ) : null}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={alsoWeb}
          disabled={running}
          onChange={(event) => {
            setAlsoWeb(event.target.checked);
            setPlan(null);
          }}
          data-testid="checklist-also-web"
        />
        {t('checklist.links.also_web')}
      </label>

      {running ? (
        <div className="flex items-center gap-2">
          <progress
            className="h-2 flex-1"
            max={1}
            value={job?.progress ?? 0}
            aria-label={t('checklist.links.progress')}
          />
          <Button
            size="sm"
            variant="ghost"
            data-testid="checklist-links-stop"
            onClick={() =>
              void attempt(async () => {
                if (jobId) await ipc.cancelBackgroundJob(jobId);
              })
            }
          >
            {t('checklist.links.stop')}
          </Button>
        </div>
      ) : plan ? (
        <div className="space-y-1 rounded border border-border p-2" data-testid="checklist-plan">
          <p className="text-text-primary">{planText(plan)}</p>
          {plan.remembered > 0 ? (
            <p>{t('checklist.links.remembered', { count: plan.remembered })}</p>
          ) : null}
          {plan.notAsked > 0 ? (
            <p>{t('checklist.links.not_asked', { count: plan.notAsked })}</p>
          ) : null}
          {plan.doisOff + plan.addressesOff > 0 ? (
            <p>{t('checklist.links.off', { count: plan.doisOff + plan.addressesOff })}</p>
          ) : null}
          <div className="flex gap-2 pt-1">
            {plan.dois + plan.addresses > 0 ? (
              <Button
                size="sm"
                data-testid="checklist-links-start"
                onClick={() =>
                  void attempt(async () => {
                    const started = await ipc.startLinkCheck(workspaceId, inputs(), alsoWeb);
                    setPlan(null);
                    setJob(started);
                  })
                }
              >
                {t('checklist.links.start')}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => setPlan(null)}>
              {t('checklist.links.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          data-testid="checklist-links-plan"
          onClick={() =>
            void attempt(async () => {
              setPlan(await ipc.planLinkCheck(workspaceId, inputs(), alsoWeb));
            })
          }
        >
          {t('checklist.links.check')}
        </Button>
      )}
      {message ? <p className="text-text-primary">{message}</p> : null}
    </div>
  );
}
