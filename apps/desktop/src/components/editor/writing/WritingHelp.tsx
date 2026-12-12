// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { WritingAction, WritingOutcome, WritingSuggestion } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import type { Editor, JSONContent } from '@tiptap/core';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { ipc } from '../../../lib/ipc';
import { writingOffReason } from '../../../lib/writingAvailability';
import { extract, readable, type Shape, toContent } from '../../../lib/writingText';
import { AiPreviewDialog } from '../../ai/AiPreviewDialog';
import { aiMessage } from '../../ai/aiMessage';
import { useEditorHost } from '../EditorHostContext';
import { LANGUAGES, onWriting, TONES, type WritingRequest } from './writingEvents';

/** What a request is about: the words, where they are and what they stand for. */
interface Job {
  action: WritingAction;
  option: string | null;
  from: number;
  to: number;
  wholePage: boolean;
  shape: Shape;
  text: string;
  placeholders: string[];
  nodes: Map<string, JSONContent>;
}

type Stage =
  | { kind: 'idle' }
  | { kind: 'choose'; action: WritingAction }
  | { kind: 'working' }
  | { kind: 'suggestion'; suggestion: WritingSuggestion }
  | { kind: 'message'; title: string; text: string };

const needsOption = (action: WritingAction) => action === 'tone' || action === 'translate';

function actionName(action: WritingAction): string {
  return t(`writing.${action}`);
}

/**
 * Finds the words an action applies to. A selection is the words selected; with nothing selected
 * the paragraph the cursor is in, or (for an outline) the whole page. A selection across several
 * paragraphs takes each of them whole, so what is sent is exactly what a suggestion replaces.
 */
function aim(editor: Editor, action: WritingAction) {
  const { selection, doc } = editor.state;
  if (action === 'outline') {
    if (selection.empty)
      return { from: 0, to: doc.content.size, wholePage: true, shape: 'outline' as const };
    return { from: selection.from, to: selection.to, wholePage: false, shape: 'outline' as const };
  }
  if (selection.empty) {
    const { $from } = selection;
    if (!$from.parent.isTextblock) return null;
    return { from: $from.start(), to: $from.end(), wholePage: false, shape: 'inline' as const };
  }
  const $a = doc.resolve(selection.from);
  const $b = doc.resolve(selection.to);
  if ($a.sameParent($b) && $a.parent.isTextblock) {
    return { from: selection.from, to: selection.to, wholePage: false, shape: 'inline' as const };
  }
  if ($a.depth === 0 || $b.depth === 0) return null;
  return { from: $a.before(), to: $b.after(), wholePage: false, shape: 'blocks' as const };
}

/**
 * The suggestion view for writing help. The toolbar and the slash menu only send a request here;
 * this asks (after the switches, the page's "No AI" flag and the preview), shows the suggestion
 * next to the person's own words, and changes the page only when they choose Accept, in one step
 * Ctrl+Z undoes. Discard, Escape and closing leave the page exactly as it was.
 */
export function WritingHelp({ editor }: { editor: Editor }) {
  const host = useEditorHost();
  const [stage, setStage] = React.useState<Stage>({ kind: 'idle' });
  const [preview, setPreview] = React.useState<
    Extract<WritingOutcome, { status: 'needs_consent' }>['preview'] | null
  >(null);
  const [busy, setBusy] = React.useState(false);
  const [option, setOption] = React.useState<string>('');
  const [stale, setStale] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState('');
  const job = React.useRef<Job | null>(null);

  const reset = React.useCallback(() => {
    job.current = null;
    setStage({ kind: 'idle' });
    setPreview(null);
    setBusy(false);
    setStale(false);
  }, []);

  const finish = React.useCallback((outcome: WritingOutcome) => {
    if (outcome.status === 'needs_consent') {
      setPreview(outcome.preview);
      return;
    }
    setStage({ kind: 'suggestion', suggestion: outcome.suggestion });
  }, []);

  const fail = React.useCallback((failure: unknown) => {
    setStage({
      kind: 'message',
      title: t('writing.error_prefix'),
      text: aiMessage(failure, t('writing.error_prefix')),
    });
  }, []);

  const ask = React.useCallback(
    async (action: WritingAction, chosen: string | null) => {
      const target = aim(editor, action);
      if (!target) {
        setStage({ kind: 'message', title: t('writing.error_prefix'), text: t('writing.empty') });
        return;
      }
      const found = extract(editor.state.doc, target.from, target.to, target.wholePage);
      if (!found.ok) {
        setStage({
          kind: 'message',
          title: t('writing.error_prefix'),
          text: found.reason === 'empty' ? t('writing.empty') : t('writing.not_text'),
        });
        return;
      }
      setStage({ kind: 'working' });
      setBusy(true);
      const off = await writingOffReason(host.workspaceId, host.pageId);
      if (off) {
        setBusy(false);
        setStage({ kind: 'message', title: t('writing.off_title'), text: off });
        return;
      }
      job.current = {
        action,
        option: chosen,
        from: target.from,
        to: target.to,
        wholePage: target.wholePage,
        shape: target.shape,
        text: found.value.text,
        placeholders: found.value.placeholders,
        nodes: found.value.nodes,
      };
      try {
        finish(
          await ipc.runWritingAction(
            host.workspaceId,
            host.pageId,
            action,
            chosen,
            target.wholePage ? 'page' : 'selection',
            found.value.text,
            found.value.placeholders,
          ),
        );
      } catch (failure) {
        fail(failure);
      } finally {
        setBusy(false);
      }
    },
    [editor, host.workspaceId, host.pageId, finish, fail],
  );

  React.useEffect(
    () =>
      onWriting((request: WritingRequest) => {
        setStale(false);
        if (needsOption(request.action) && !request.option) {
          setOption('');
          setStage({ kind: 'choose', action: request.action });
          return;
        }
        void ask(request.action, request.option);
      }),
    [ask],
  );

  const confirm = async (dontAskAgain: boolean) => {
    if (!preview) return;
    const id = preview.id;
    setPreview(null);
    setBusy(true);
    try {
      finish(await ipc.confirmWritingAction(id, dontAskAgain));
    } catch (failure) {
      fail(failure);
    } finally {
      setBusy(false);
    }
  };

  const cancelPreview = () => {
    if (preview) void ipc.cancelAiPreview(preview.id);
    setAnnouncement(t('writing.discarded'));
    reset();
  };

  const accept = (suggestion: WritingSuggestion) => {
    const current = job.current;
    if (!current) return;
    // The words must still be the ones the suggestion was made for.
    let same = false;
    try {
      const again = extract(editor.state.doc, current.from, current.to, current.wholePage);
      same = again.ok && again.value.text === current.text;
    } catch {
      same = false;
    }
    if (!same) {
      setStale(true);
      return;
    }
    const content = toContent(suggestion.text, current.nodes, current.shape);
    if (content.length === 0) return;
    const chain = editor.chain().focus();
    if (current.shape === 'outline') {
      const at = current.wholePage ? 0 : editor.state.doc.resolve(current.to).after();
      chain.insertContentAt(at, content).run();
    } else {
      chain.insertContentAt({ from: current.from, to: current.to }, content).run();
    }
    setAnnouncement(t('writing.accepted'));
    reset();
  };

  const discard = () => {
    setAnnouncement(t('writing.discarded'));
    reset();
    editor.commands.focus();
  };

  const open = stage.kind !== 'idle' && !preview;
  const title = (() => {
    if (stage.kind === 'choose')
      return t('writing.choose_title', { action: actionName(stage.action) });
    if (stage.kind === 'suggestion')
      return t('writing.title', { action: actionName(stage.suggestion.action) });
    if (stage.kind === 'message') return stage.title;
    return t('writing.working');
  })();

  return (
    <>
      <div role="status" aria-live="polite" className="sr-only" data-testid="writing-live">
        {announcement}
      </div>

      <Dialog open={open} onOpenChange={(next) => !next && !busy && discard()}>
        <DialogContent className="max-w-2xl" data-testid="writing-suggestion">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{t('writing.description')}</DialogDescription>
          </DialogHeader>

          {stage.kind === 'choose' ? (
            <ChooseOption
              action={stage.action}
              value={option}
              onChange={setOption}
              onGo={() => void ask(stage.action, option)}
              onCancel={discard}
            />
          ) : null}

          {stage.kind === 'working' ? (
            <p className="text-xs text-text-secondary" data-testid="writing-working">
              {t('writing.working')}
            </p>
          ) : null}

          {stage.kind === 'message' ? (
            <>
              <p role="alert" className="text-xs text-text-primary" data-testid="writing-message">
                {stage.text}
              </p>
              <DialogFooter>
                <Button variant="secondary" onClick={discard}>
                  {t('writing.close')}
                </Button>
              </DialogFooter>
            </>
          ) : null}

          {stage.kind === 'suggestion' && job.current ? (
            <SuggestionBody
              suggestion={stage.suggestion}
              original={job.current.text}
              nodes={job.current.nodes}
              stale={stale}
              onAccept={() => accept(stage.suggestion)}
              onDiscard={discard}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <AiPreviewDialog
        preview={preview}
        busy={busy}
        onConfirm={(dontAskAgain) => void confirm(dontAskAgain)}
        onCancel={cancelPreview}
      />
    </>
  );
}

function ChooseOption({
  action,
  value,
  onChange,
  onGo,
  onCancel,
}: {
  action: WritingAction;
  value: string;
  onChange: (value: string) => void;
  onGo: () => void;
  onCancel: () => void;
}) {
  const id = React.useId();
  const options: { id: string; label: string }[] =
    action === 'tone'
      ? TONES.map((tone) => ({ id: tone, label: t(`writing.tone_${tone}`) }))
      : LANGUAGES.map((language) => ({ id: language, label: t(`writing.lang_${language}`) }));
  return (
    <>
      <div className="space-y-1">
        <label htmlFor={id} className="text-xs font-medium text-text-primary">
          {action === 'tone' ? t('writing.choose_tone') : t('writing.choose_language')}
        </label>
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="block w-full rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-text-primary"
          data-testid="writing-option"
        >
          <option value="" disabled>
            …
          </option>
          {options.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.label}
            </option>
          ))}
        </select>
      </div>
      <DialogFooter>
        <Button variant="secondary" onClick={onCancel}>
          {t('writing.discard')}
        </Button>
        <Button onClick={onGo} disabled={!value} data-testid="writing-go">
          {t('writing.choose_go')}
        </Button>
      </DialogFooter>
    </>
  );
}

function SuggestionBody({
  suggestion,
  original,
  nodes,
  stale,
  onAccept,
  onDiscard,
}: {
  suggestion: WritingSuggestion;
  original: string;
  nodes: Map<string, JSONContent>;
  stale: boolean;
  onAccept: () => void;
  onDiscard: () => void;
}) {
  const label = t('writing.citation_label');
  const acceptRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => acceptRef.current?.focus(), []);
  return (
    <>
      {suggestion.removedCitation ? (
        <p
          role="status"
          className="rounded-md border border-border bg-hover p-2 text-xs text-text-primary"
          data-testid="writing-citation-removed"
        >
          {t('writing.citation_removed')}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <section aria-labelledby="writing-original-h">
          <h3 id="writing-original-h" className="mb-1 text-xs font-medium text-text-secondary">
            {t('writing.original')}
          </h3>
          <p
            className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-border p-2 text-xs text-text-primary"
            data-testid="writing-original"
          >
            {readable(original, nodes, label)}
          </p>
        </section>
        <section aria-labelledby="writing-suggestion-h">
          <h3 id="writing-suggestion-h" className="mb-1 text-xs font-medium text-text-secondary">
            {t('writing.suggestion')}
          </h3>
          <p
            className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-border p-2 text-xs text-text-primary"
            data-testid="writing-suggestion-text"
          >
            {readable(suggestion.text, nodes, label)}
          </p>
        </section>
      </div>

      <p className="text-[11px] text-text-secondary">
        {t('writing.check')} {t('writing.model_line', { model: suggestion.model })}
      </p>

      {stale ? (
        <p role="alert" className="text-xs text-text-primary" data-testid="writing-stale">
          {t('writing.stale')}
        </p>
      ) : null}

      <DialogFooter>
        <Button variant="secondary" onClick={onDiscard} data-testid="writing-discard">
          {t('writing.discard')}
        </Button>
        <Button ref={acceptRef} onClick={onAccept} disabled={stale} data-testid="writing-accept">
          {t('writing.accept')}
        </Button>
      </DialogFooter>
    </>
  );
}
