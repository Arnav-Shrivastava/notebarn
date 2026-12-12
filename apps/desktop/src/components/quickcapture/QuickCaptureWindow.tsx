// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { listen } from '@tauri-apps/api/event';
import * as React from 'react';
import { rememberedWorkspaceId } from '../../lib/activeWorkspace';
import { t } from '../../lib/i18n';
import { classifyCapture, INBOX_KINDS, type InboxKind } from '../../lib/inboxMock';
import { ipc, isTauriEnvironment } from '../../lib/ipc';

const KIND_LABELS: Record<InboxKind, string> = {
  note: t('quickCaptureWindow.note'),
  task: t('quickCaptureWindow.task'),
  link: t('quickCaptureWindow.link'),
  doi: 'DOI',
};

/** Applies the saved theme, since this window does not run the main app. */
function applyTheme(): void {
  const saved = localStorage.getItem('notebarn_theme') ?? 'system';
  const dark =
    saved === 'dark' || (saved === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

async function workspaceForCapture(): Promise<string | null> {
  const workspaces = await ipc.listWorkspaces();
  const remembered = rememberedWorkspaceId();
  return workspaces.find((w) => w.id === remembered)?.id ?? workspaces[0]?.id ?? null;
}

/**
 * The floating Quick Capture window. Type, press Enter, done: the text goes to the Inbox and
 * the window hides. A capture that fails keeps the text and says what to do.
 */
export function QuickCaptureWindow() {
  const [text, setText] = React.useState('');
  const [chosen, setChosen] = React.useState<InboxKind | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  const kind: InboxKind = chosen ?? classifyCapture(text);

  React.useEffect(() => {
    applyTheme();
    document.title = t('quickCaptureWindow.quick_capture_2');
    inputRef.current?.focus();
  }, []);

  // The shell tells this window when it has been shown again.
  React.useEffect(() => {
    const reopen = () => {
      const started = performance.now();
      setError(null);
      inputRef.current?.focus();
      inputRef.current?.select();
      // How long the window took to be ready to type into once it was shown.
      (window as unknown as { __notebarn_open_ms?: number }).__notebarn_open_ms =
        performance.now() - started;
    };
    window.addEventListener('notebarn:quick-capture-open', reopen);
    let stop: (() => void) | null = null;
    let cancelled = false;
    if (isTauriEnvironment()) {
      listen('quick-capture-open', reopen)
        .then((unlisten) => {
          if (cancelled) unlisten();
          else stop = unlisten;
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
      window.removeEventListener('notebarn:quick-capture-open', reopen);
      stop?.();
    };
  }, []);

  const close = React.useCallback(() => {
    void ipc.hideQuickCapture();
  }, []);

  const save = React.useCallback(async () => {
    if (saving) return;
    const started = performance.now();
    if (!text.trim()) {
      setError(t('quickCaptureWindow.type_or_paste_something_to_capture'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const workspaceId = await workspaceForCapture();
      if (!workspaceId) {
        setError(t('quickCaptureWindow.there_is_no_workspace_to_save'));
        return;
      }
      await ipc.createInboxItem({ workspaceId, body: text, kind: chosen ?? undefined });
      setText('');
      setChosen(null);
      await ipc.hideQuickCapture();
      // Time from pressing Enter to the text being saved and the window hidden.
      (window as unknown as { __notebarn_capture_ms?: number }).__notebarn_capture_ms =
        performance.now() - started;
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : t('quickCaptureWindow.could_not_save_this_capture_your'),
      );
    } finally {
      setSaving(false);
    }
  }, [chosen, saving, text]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void save();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  // Enter also saves from the type chips; arrow keys keep moving between them.
  const onChipKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      void save();
    }
  };

  return (
    <main
      aria-label={t('quickCaptureWindow.quick_capture')}
      data-testid="quick-capture"
      className="flex h-screen flex-col gap-3 border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4 text-[var(--text-primary)]"
    >
      <label htmlFor="quick-capture-text" className="sr-only">
        {t('quickCaptureWindow.what_do_you_want_to_capture')}
      </label>
      <textarea
        id="quick-capture-text"
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t('quickCaptureWindow.a_thought_a_task_a_link')}
        rows={3}
        className="min-h-0 flex-1 resize-none rounded-md border border-[var(--border)] bg-transparent p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      />
      <div className="flex items-center justify-between gap-3">
        <fieldset
          className="flex items-center gap-1"
          aria-label={t('quickCaptureWindow.capture_type')}
          onKeyDown={onChipKeyDown}
        >
          {INBOX_KINDS.map((k) => (
            <label
              key={k}
              className={`cursor-pointer rounded-md px-2 py-1 text-xs ${
                kind === k
                  ? 'bg-[var(--bg-selected)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              } focus-within:ring-2 focus-within:ring-[var(--focus-ring)]`}
            >
              <input
                type="radio"
                name="capture-kind"
                value={k}
                checked={kind === k}
                onChange={() => {
                  setChosen(k);
                  // Keep typing: Enter should still save after choosing a type.
                  inputRef.current?.focus();
                }}
                className="sr-only"
              />
              {KIND_LABELS[k]}
            </label>
          ))}
        </fieldset>
        <p className="text-xs text-[var(--text-tertiary)]">
          {t('quickCaptureWindow.enter_to_save_shift_enter_for')}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}
    </main>
  );
}
