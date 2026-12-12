// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { MessageKey } from '../../lib/i18n';

/**
 * Every canvas command the command palette offers while a canvas is open. The palette sends the
 * `command` to the open canvas as an event (`notebarn:canvas-command`); the canvas runs it. Each
 * one also has a toolbar button or a shortcut (`docs/canvas-shortcuts.md`).
 */
export const CANVAS_COMMANDS = [
  'fit-all',
  'fit-selection',
  'toggle-minimap',
  'toggle-outline',
  'tool-select',
  'tool-lasso',
  'tool-card',
  'tool-sticky',
  'tool-text',
  'tool-shape-rectangle',
  'tool-shape-rounded',
  'tool-shape-ellipse',
  'tool-shape-diamond',
  'tool-section',
  'tool-image',
  'tool-connector',
  'select-all',
  'copy',
  'cut',
  'paste',
  'duplicate',
  'delete',
  'group',
  'ungroup',
  'lock',
  'unlock',
  'order-front',
  'order-forward',
  'order-backward',
  'order-back',
  'align-left',
  'align-centre',
  'align-right',
  'align-top',
  'align-middle',
  'align-bottom',
  'distribute-horizontal',
  'distribute-vertical',
  'connect-to',
  'reroute-end',
  'reroute-start',
  'undo',
  'redo',
  'toggle-collapse',
  'rename-section',
  'arrange-grid',
  'arrange-list',
  'arrange-row',
  'arrange-mindmap',
  'toggle-suggestions',
  'section-colour-none',
  'section-colour-gray',
  'section-colour-brown',
  'section-colour-orange',
  'section-colour-yellow',
  'section-colour-green',
  'section-colour-blue',
  'section-colour-purple',
  'section-colour-pink',
  'section-colour-red',
  'open-selection-table',
  'open-selection-graph',
  'export',
  'present',
] as const;

export type CanvasCommand = (typeof CANVAS_COMMANDS)[number];

const LEGACY_KEYS: Partial<Record<CanvasCommand, MessageKey>> = {
  'fit-all': 'palette.canvas_fit_all',
  'fit-selection': 'palette.canvas_fit_selection',
  'toggle-minimap': 'palette.canvas_toggle_minimap',
  'toggle-outline': 'palette.canvas_toggle_outline',
};

export function canvasCommandKey(command: CanvasCommand): MessageKey {
  return (LEGACY_KEYS[command] ?? `palette.canvas.${command}`) as MessageKey;
}

export function isCanvasCommand(value: unknown): value is CanvasCommand {
  return typeof value === 'string' && (CANVAS_COMMANDS as readonly string[]).includes(value);
}
