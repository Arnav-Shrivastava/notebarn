// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { AiSettingsView, ExclusionEntry, StartOutcome } from '@notebarn/core';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from '@notebarn/ui';
import { Ban } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { emitTourSignal } from '../../lib/tour/signals';
import { AiPreviewDialog } from './AiPreviewDialog';
import { aiMessage } from './aiMessage';

/**
 * Settings, AI: "Use my own OpenAI key". Everything about AI lives here: the app-wide switch, the
 * key, the model, this workspace's switch and the items marked No AI. With AI off for any reason
 * the tab says why and what to do; nothing else in the app changes.
 */
export function AiSettings({
  workspaceId,
  onOpenOnlineLookups,
}: {
  workspaceId: string;
  /** Shows Settings, Online lookups, where every host is listed. */
  onOpenOnlineLookups?: () => void;
}) {
  const [view, setView] = React.useState<AiSettingsView | null>(null);

  // The first-run tour notes that this page was opened.
  React.useEffect(() => emitTourSignal('ai-settings-opened'), []);
  const [exclusions, setExclusions] = React.useState<ExclusionEntry[]>([]);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [keyText, setKeyText] = React.useState('');
  const [busy, setBusy] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    try {
      const [next, flagged] = await Promise.all([
        ipc.getAiSettings(workspaceId),
        ipc.listAiExclusions(workspaceId),
      ]);
      setView(next);
      setExclusions(flagged);
    } catch (error) {
      setProblem(aiMessage(error, t('ai.load_failed')));
    }
  }, [workspaceId]);

  React.useEffect(() => {
    void reload();
    window.addEventListener('notebarn-ai-exclusion-changed', reload);
    return () => window.removeEventListener('notebarn-ai-exclusion-changed', reload);
  }, [reload]);

  // The messages sit at the top of the tab, but "Try AI" is at the bottom: bring a new message
  // into view so a refused request never looks like nothing happened.
  const problemRef = React.useRef<HTMLParagraphElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: run when a message appears or changes
  React.useEffect(() => {
    problemRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [problem]);

  const run = async (name: string, action: () => Promise<void>) => {
    setBusy(name);
    setProblem(null);
    setNote(null);
    try {
      await action();
    } catch (error) {
      setProblem(aiMessage(error, t('ai.failed')));
    } finally {
      setBusy(null);
    }
  };

  if (!view) {
    return (
      <div className="space-y-4" data-testid="ai-settings">
        <h4 className="text-sm font-semibold text-text-primary">{t('ai.title')}</h4>
        {problem ? (
          <p role="alert" className="text-xs text-danger">
            {problem}
          </p>
        ) : null}
      </div>
    );
  }

  const ready = view.appEnabled;
  const model = view.models.find((m) => m.id === view.workspace.model)?.id ?? view.models[0]?.id;
  const skipped = view.workspace.skipPreview;

  const patchWorkspace = (patch: Parameters<typeof ipc.setWorkspaceAiSettings>[1]) =>
    run('workspace', async () => {
      await ipc.setWorkspaceAiSettings(workspaceId, patch);
      await reload();
    });

  return (
    <div className="space-y-6" data-testid="ai-settings">
      <div>
        <h4 className="text-sm font-semibold text-text-primary">{t('ai.title')}</h4>
        <p className="text-xs text-text-secondary">{t('ai.intro')}</p>
      </div>

      {problem ? (
        <p ref={problemRef} role="alert" className="text-xs text-danger" data-testid="ai-problem">
          {problem}
        </p>
      ) : null}
      {note ? (
        <p className="text-xs text-text-secondary" data-testid="ai-note">
          {note}
        </p>
      ) : null}

      {/* The app-wide switch */}
      <section className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="ai-app-switch" className="text-xs font-medium text-text-primary">
            {t('ai.app_switch')}
          </label>
          <Switch
            id="ai-app-switch"
            checked={view.appEnabled}
            aria-describedby="ai-app-switch-help"
            onCheckedChange={(enabled) =>
              run('app', async () => {
                await ipc.setAiAppEnabled(enabled);
                await reload();
              })
            }
          />
        </div>
        <p id="ai-app-switch-help" className="text-[11px] text-text-secondary">
          {t('ai.app_switch_help')}
        </p>
        {!view.appEnabled ? (
          <p className="text-xs text-text-secondary" data-testid="ai-app-off">
            {t('ai.app_off')}
          </p>
        ) : null}
      </section>

      {ready ? (
        <>
          {/* Which model */}
          <section className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="ai-model" className="text-xs font-medium text-text-primary">
                {t('ai.model')}
              </label>
              <Select
                value={model}
                onValueChange={(id) =>
                  void patchWorkspace({
                    aiEnabled: null,
                    model: id,
                    askBeforeSending: null,
                  })
                }
              >
                <SelectTrigger id="ai-model" sizeVariant="sm" aria-describedby="ai-model-help">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {view.models.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p id="ai-model-help" className="text-[11px] text-text-secondary">
                {t('ai.model_help')}
              </p>
            </div>
          </section>

          {/* The OpenAI key */}
          <section className="space-y-2" data-testid="ai-key">
            <h5 className="text-xs font-medium text-text-primary">{t('ai.key')}</h5>
            <p className="text-[11px] text-text-secondary">{t('ai.key_help')}</p>
            <p className="text-xs text-text-primary" data-testid="ai-key-state">
              {view.key.saved ? t('ai.key_saved') : t('ai.key_none')}
            </p>
            <div className="flex gap-2">
              <Input
                type="password"
                autoComplete="off"
                spellCheck={false}
                aria-label={t('ai.key_label')}
                data-tour="ai-key"
                placeholder={t('ai.key_label')}
                value={keyText}
                onChange={(event) => setKeyText(event.target.value)}
              />
              <Button
                size="sm"
                disabled={keyText.trim().length === 0}
                onClick={() =>
                  run('key', async () => {
                    await ipc.saveOpenAiKey(keyText);
                    setKeyText('');
                    await reload();
                  })
                }
              >
                {t('ai.key_save')}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={!view.key.saved || busy === 'test'}
                onClick={() =>
                  run('test', async () => {
                    await ipc.testOpenAiKey();
                    setNote(t('ai.key_test_ok'));
                  })
                }
              >
                {busy === 'test' ? t('ai.key_testing') : t('ai.key_test')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!view.key.saved}
                onClick={() =>
                  run('key', async () => {
                    await ipc.deleteOpenAiKey();
                    await reload();
                  })
                }
              >
                {t('ai.key_delete')}
              </Button>
            </div>
            <p className="text-[11px] text-text-secondary">{t('ai.key_test_note')}</p>
          </section>

          {/* This workspace */}
          <section className="space-y-3" data-testid="ai-workspace">
            <h5 className="text-xs font-medium text-text-primary">{t('ai.workspace')}</h5>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="ai-workspace-switch" className="text-xs text-text-primary">
                  {t('ai.workspace_switch')}
                </label>
                <Switch
                  id="ai-workspace-switch"
                  checked={view.workspace.aiEnabled}
                  aria-describedby="ai-workspace-switch-help"
                  onCheckedChange={(enabled) =>
                    void patchWorkspace({
                      aiEnabled: enabled,
                      model: null,
                      askBeforeSending: null,
                    })
                  }
                />
              </div>
              <p id="ai-workspace-switch-help" className="text-[11px] text-text-secondary">
                {t('ai.workspace_switch_help')}
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="ai-ask-before" className="text-xs text-text-primary">
                  {t('ai.ask_before')}
                </label>
                <Switch
                  id="ai-ask-before"
                  checked={!skipped}
                  disabled={!skipped}
                  aria-describedby="ai-ask-before-help"
                  onCheckedChange={(ask) =>
                    ask &&
                    void patchWorkspace({
                      aiEnabled: null,
                      model: null,
                      askBeforeSending: true,
                    })
                  }
                />
              </div>
              <p id="ai-ask-before-help" className="text-[11px] text-text-secondary">
                {skipped ? t('ai.ask_before_skipped') : t('ai.ask_before_help')}
              </p>
            </div>
          </section>
        </>
      ) : null}

      {/* Where requests go */}
      <section className="space-y-2" data-testid="ai-hosts">
        <h5 className="text-xs font-medium text-text-primary">{t('ai.hosts_title')}</h5>
        <p className="text-[11px] text-text-secondary">{t('ai.hosts_help')}</p>
        <ul className="list-disc space-y-1 pl-4 text-xs text-text-primary">
          <li>{t('ai.hosts_openai')}</li>
          <li>{t('ai.hosts_openalex')}</li>
        </ul>
        <p className="text-[11px] text-text-secondary">{t('online.ai_link')}</p>
        {onOpenOnlineLookups ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={onOpenOnlineLookups}
            data-testid="ai-open-online-lookups"
          >
            {t('online.ai_link_button')}
          </Button>
        ) : null}
      </section>

      {/* Items marked No AI */}
      <section className="space-y-2" data-testid="ai-no-ai-list">
        <h5 className="text-xs font-medium text-text-primary">{t('ai.no_ai_title')}</h5>
        <p className="text-[11px] text-text-secondary">{t('ai.no_ai_help')}</p>
        {exclusions.length === 0 ? (
          <p className="text-xs text-text-secondary">{t('ai.no_ai_empty')}</p>
        ) : (
          <ul className="space-y-1">
            {exclusions.map((entry) => (
              <li
                key={`${entry.entityType}-${entry.entityId}`}
                className="flex items-center justify-between gap-2 text-xs text-text-primary"
              >
                <span className="flex items-center gap-1.5">
                  <Ban className="h-3 w-3" aria-hidden="true" />
                  {entry.name}
                  <span className="text-text-secondary">({entry.entityType})</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    run('flag', async () => {
                      await ipc.setAiExclusion(
                        workspaceId,
                        entry.entityType,
                        entry.entityId,
                        false,
                        entry.name,
                      );
                      window.dispatchEvent(new Event('notebarn-ai-exclusion-changed'));
                      await reload();
                    })
                  }
                >
                  {t('ai.no_ai_allow')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-[11px] text-text-secondary">
        <span className="font-medium">{t('ai.docs_link')}.</span> {t('ai.docs_note')}
      </p>

      {import.meta.env.DEV && ready ? (
        <TryAi workspaceId={workspaceId} onDone={reload} onProblem={setProblem} />
      ) : null}
    </div>
  );
}

/** A development aid: asks one question through the gateway, with the preview. */
function TryAi({
  workspaceId,
  onDone,
  onProblem,
}: {
  workspaceId: string;
  onDone: () => Promise<void>;
  onProblem: (message: string | null) => void;
}) {
  const report = (error: unknown) => onProblem(aiMessage(error, t('ai.failed')));
  const [words, setWords] = React.useState('');
  const [outcome, setOutcome] = React.useState<Extract<
    StartOutcome,
    { status: 'needs_consent' }
  > | null>(null);
  const [answer, setAnswer] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);

  const ask = async () => {
    onProblem(null);
    setAnswer(null);
    try {
      const started = await ipc.runAiSample(workspaceId, words);
      if (started.status === 'done') {
        setAnswer(started.result.text);
        await onDone();
      } else setOutcome(started);
    } catch (error) {
      report(error);
    }
  };

  const confirm = async (dontAskAgain: boolean) => {
    if (!outcome) return;
    setSending(true);
    try {
      const result = await ipc.confirmAiPreview(outcome.preview.id, dontAskAgain);
      setAnswer(result.text);
      setOutcome(null);
      await onDone();
    } catch (error) {
      setOutcome(null);
      report(error);
    } finally {
      setSending(false);
    }
  };

  const cancel = () => {
    if (outcome) void ipc.cancelAiPreview(outcome.preview.id);
    setOutcome(null);
  };

  return (
    <section className="space-y-2" data-testid="ai-try">
      <h5 className="text-xs font-medium text-text-primary">{t('ai.try_title')}</h5>
      <p className="text-[11px] text-text-secondary">{t('ai.try_help')}</p>
      <Textarea
        aria-label={t('ai.try_label')}
        placeholder={t('ai.try_label')}
        value={words}
        onChange={(event) => setWords(event.target.value)}
        rows={3}
      />
      <Button size="sm" disabled={words.trim().length === 0} onClick={() => void ask()}>
        {t('ai.try_run')}
      </Button>
      {answer ? (
        <div className="rounded-md border border-border p-2 text-xs" data-testid="ai-try-answer">
          <p className="font-medium text-text-primary">{t('ai.try_answer')}</p>
          <p className="whitespace-pre-wrap text-text-primary">{answer}</p>
          <p className="text-[11px] text-text-secondary">{t('ai.try_ai_generated')}</p>
        </div>
      ) : null}
      <AiPreviewDialog
        preview={outcome?.preview ?? null}
        busy={sending}
        onConfirm={(dontAsk) => void confirm(dontAsk)}
        onCancel={cancel}
      />
    </section>
  );
}
