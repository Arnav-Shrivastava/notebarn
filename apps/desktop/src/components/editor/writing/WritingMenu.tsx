// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { PenLine } from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { writingOffReason } from '../../../lib/writingAvailability';
import { useEditorHost } from '../EditorHostContext';
import { LANGUAGES, requestWriting, TONES } from './writingEvents';

/**
 * The writing actions in the floating toolbar. When AI is off, or the page is marked No AI, the
 * menu still opens and says why, and every action is off. Opening it checks settings on this
 * computer only; nothing is sent until the person has chosen an action and seen the preview.
 */
export function WritingMenu() {
  const host = useEditorHost();
  const [open, setOpen] = React.useState(false);
  const [off, setOff] = React.useState<string | null>(null);
  const [checked, setChecked] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    setChecked(false);
    void writingOffReason(host.workspaceId, host.pageId).then((reason) => {
      if (!active) return;
      setOff(reason);
      setChecked(true);
    });
    return () => {
      active = false;
    };
  }, [open, host.workspaceId, host.pageId]);

  // The editor keeps the focus while the menu is open (so the selection stays), so the keys that
  // belong to the menu are heard on the window: Escape closes it, the arrows move into it.
  React.useEffect(() => {
    if (!open) return;
    const onWindowKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (menuRef.current?.contains(document.activeElement)) return;
      const first = menuRef.current?.querySelector<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      );
      if (first) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onWindowKey, true);
    return () => window.removeEventListener('keydown', onWindowKey, true);
  }, [open]);

  const choose = (
    action: Parameters<typeof requestWriting>[0]['action'],
    option: string | null,
  ) => {
    if (off || !checked) return;
    setOpen(false);
    requestWriting({ action, option });
  };

  const items = (): HTMLButtonElement[] =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') ?? [],
    );

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const enabled = items().filter((item) => !item.disabled);
    if (enabled.length === 0) return;
    event.preventDefault();
    const index = enabled.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'ArrowDown'
        ? (index + 1) % enabled.length
        : (index - 1 + enabled.length) % enabled.length;
    enabled[next]?.focus();
  };

  const disabled = off !== null || !checked;
  const item =
    'block w-full rounded px-2 py-1 text-left text-[11px] text-text-primary hover:bg-hover focus-visible:bg-hover disabled:cursor-not-allowed disabled:text-text-tertiary disabled:hover:bg-transparent';

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        // Keep the selection and the editor's focus while the button is pressed.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-text-secondary hover:bg-hover hover:text-text-primary"
        title={t('writing.menu_hint')}
        aria-label={t('writing.menu_label')}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="editor-writing"
      >
        <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{t('writing.menu')}</span>
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('writing.menu_label')}
          onKeyDown={onKeyDown}
          onMouseDown={(event) => event.preventDefault()}
          className="absolute left-0 top-full z-50 mt-1 max-h-72 w-52 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-xl"
          data-testid="writing-menu"
        >
          {off ? (
            <p
              role="note"
              className="mb-1 rounded bg-hover p-2 text-[11px] text-text-primary"
              data-testid="writing-off-reason"
            >
              {t('writing.off_title')}. {off}
            </p>
          ) : null}
          <button
            type="button"
            role="menuitem"
            disabled={disabled}
            className={item}
            onClick={() => choose('rewrite', null)}
            data-testid="writing-rewrite"
          >
            {t('writing.rewrite')}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={disabled}
            className={item}
            onClick={() => choose('shorten', null)}
            data-testid="writing-shorten"
          >
            {t('writing.shorten')}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={disabled}
            className={item}
            onClick={() => choose('outline', null)}
            data-testid="writing-outline"
          >
            {t('writing.outline')}
          </button>
          <div role="group" aria-label={t('writing.tone_group')}>
            <p className="px-2 pt-1.5 text-[10px] font-medium uppercase text-text-tertiary">
              {t('writing.tone_group')}
            </p>
            {TONES.map((tone) => (
              <button
                key={tone}
                type="button"
                role="menuitem"
                disabled={disabled}
                className={item}
                onClick={() => choose('tone', tone)}
                data-testid={`writing-tone-${tone}`}
              >
                {t(`writing.tone_${tone}`)}
              </button>
            ))}
          </div>
          <div role="group" aria-label={t('writing.translate_group')}>
            <p className="px-2 pt-1.5 text-[10px] font-medium uppercase text-text-tertiary">
              {t('writing.translate_group')}
            </p>
            {LANGUAGES.map((language) => (
              <button
                key={language}
                type="button"
                role="menuitem"
                disabled={disabled}
                className={item}
                onClick={() => choose('translate', language)}
                data-testid={`writing-lang-${language}`}
              >
                {t(`writing.lang_${language}`)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
