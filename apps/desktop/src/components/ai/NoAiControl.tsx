// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { EntityKind, ExclusionState } from '@notebarn/core';
import {
  ContextMenuItem,
  DropdownMenuItem,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from '@notebarn/ui';
import { Ban } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

const CHANGED_EVENT = 'notebarn-ai-exclusion-changed';

/** Reads whether an item is marked No AI, and stays current when any control changes a flag. */
export function useAiExclusion(entityType: EntityKind, entityId: string | null) {
  const [state, setState] = React.useState<ExclusionState | null>(null);

  const load = React.useCallback(() => {
    if (!entityId) return;
    ipc
      .getAiExclusionState(entityType, entityId)
      .then(setState)
      .catch(() => setState(null));
  }, [entityType, entityId]);

  React.useEffect(() => {
    setState(null);
    load();
    window.addEventListener(CHANGED_EVENT, load);
    return () => window.removeEventListener(CHANGED_EVENT, load);
  }, [load]);

  return { state, reload: load };
}

/** The "No AI" mark: an icon and words, never colour alone. Shows nothing when AI is allowed. */
export function NoAiBadge({
  entityType,
  entityId,
  className = '',
  compact = false,
}: {
  entityType: EntityKind;
  entityId: string | null;
  className?: string;
  /** Icon only, for tight lists. The words stay available to screen readers and as a tooltip. */
  compact?: boolean;
}) {
  const { state } = useAiExclusion(entityType, entityId);
  if (!state?.coveredBy) return null;
  const words = state.reason ?? t('ai.no_ai');
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-text-secondary ${className}`}
      title={words}
      data-testid="no-ai-badge"
    >
      <Ban className="h-3 w-3" aria-hidden="true" />
      <span className={compact ? 'sr-only' : undefined}>{words}</span>
    </span>
  );
}

/** "Mark No AI" or "Allow AI" as a menu entry, for menus that list an item's actions. */
export function NoAiMenuItem({
  workspaceId,
  entityType,
  entityId,
  name,
  variant,
}: {
  workspaceId: string;
  entityType: EntityKind;
  entityId: string;
  name?: string;
  /** Which kind of menu the entry sits in. */
  variant: 'dropdown' | 'context';
}) {
  const { state, reload } = useAiExclusion(entityType, entityId);
  const flagged = state?.flagged ?? false;
  const label = flagged ? t('ai.no_ai_allow') : t('ai.no_ai_mark');
  const toggle = async () => {
    try {
      await ipc.setAiExclusion(workspaceId, entityType, entityId, !flagged, name);
      window.dispatchEvent(new Event(CHANGED_EVENT));
      reload();
    } catch {
      // The menu closes; the switch in the item's settings shows the error if it is tried again.
    }
  };
  if (variant === 'context') {
    return (
      <ContextMenuItem data-testid="no-ai-menu-item" onSelect={() => void toggle()}>
        {label}
      </ContextMenuItem>
    );
  }
  return (
    <DropdownMenuItem data-testid="no-ai-menu-item" onSelect={() => void toggle()}>
      {label}
    </DropdownMenuItem>
  );
}

/** A toolbar button that opens the No AI switch for one item, for views with no menu of their own. */
export function NoAiMenuButton({
  workspaceId,
  entityType,
  entityId,
  name,
  className = '',
}: {
  workspaceId: string;
  entityType: EntityKind;
  entityId: string;
  name?: string;
  className?: string;
}) {
  const { state } = useAiExclusion(entityType, entityId);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={className}
          aria-label={t('ai.no_ai')}
          title={state?.reason ?? t('ai.no_ai')}
          data-testid="no-ai-menu-button"
        >
          <Ban className="h-4 w-4" aria-hidden="true" />
          {state?.coveredBy ? <span className="ml-1 text-[11px]">{t('ai.no_ai')}</span> : null}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3">
        <NoAiToggle
          workspaceId={workspaceId}
          entityType={entityType}
          entityId={entityId}
          name={name}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The switch that marks an item No AI, with the reason when a flag on something it sits inside
 * already covers it. Works by keyboard and pointer.
 */
export function NoAiToggle({
  workspaceId,
  entityType,
  entityId,
  name,
}: {
  workspaceId: string;
  entityType: EntityKind;
  entityId: string;
  /** Used by the in-browser mock to name the item in lists. */
  name?: string;
}) {
  const { state, reload } = useAiExclusion(entityType, entityId);
  const [failed, setFailed] = React.useState(false);
  const labelId = React.useId();
  const helpId = React.useId();

  const change = async (flagged: boolean) => {
    setFailed(false);
    try {
      await ipc.setAiExclusion(workspaceId, entityType, entityId, flagged, name);
      window.dispatchEvent(new Event(CHANGED_EVENT));
      reload();
    } catch {
      setFailed(true);
    }
  };

  const inherited = state?.coveredBy?.inherited ? state.reason : null;

  return (
    <div className="space-y-1" data-testid="no-ai-toggle">
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="flex items-center gap-1.5 text-xs text-text-primary">
          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
          {t('ai.no_ai_toggle')}
        </span>
        <Switch
          aria-labelledby={labelId}
          aria-describedby={helpId}
          checked={state?.flagged ?? false}
          disabled={state === null}
          onCheckedChange={change}
        />
      </div>
      <p id={helpId} className="text-[11px] text-text-secondary">
        {inherited ?? t('ai.no_ai_toggle_help')}
      </p>
      {failed ? (
        <p role="alert" className="text-[11px] text-danger">
          {t('ai.no_ai_failed')}
        </p>
      ) : null}
    </div>
  );
}
