// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { recordSignal, type TourSignal } from '@notebarn/guide-content';
import { tourProgress } from './store';

/**
 * What the tour is watching. The tour acts only while a person is in its sample workspace, so
 * a thing done anywhere else never counts.
 */
let watching: string | null = null;
let quiet = 0;

/** The workspace the tour watches, or null when it should watch nothing. */
export function watchTourWorkspace(workspaceId: string | null): void {
  watching = workspaceId;
}

/** Runs `work` without letting what it does count as the person's doing. */
export async function withoutTourSignals<T>(work: () => Promise<T>): Promise<T> {
  quiet += 1;
  try {
    return await work();
  } finally {
    quiet -= 1;
  }
}

/** Something happened that a tour step may be waiting for. `workspaceId` is where it happened. */
export function emitTourSignal(signal: TourSignal, workspaceId?: string): void {
  if (quiet > 0 || !watching) return;
  if (workspaceId !== undefined && workspaceId !== watching) return;
  tourProgress.set((current) => recordSignal(current, signal));
}

interface WorkspaceArgs {
  workspaceId?: string;
}

const first = (args: unknown[]): Record<string, unknown> => {
  const value = args[0];
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
};

const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0;

/**
 * Turns finished database calls into tour signals. This only reads what was asked and what came
 * back; it never changes either.
 */
export function signalFromCall(name: string, args: unknown[], result: unknown): void {
  const input = first(args) as WorkspaceArgs & Record<string, unknown>;
  const where = typeof input.workspaceId === 'string' ? input.workspaceId : undefined;
  switch (name) {
    case 'createItem':
    case 'importPdf':
      emitTourSignal('paper-added', where);
      break;
    case 'addItemByIdentifier':
      emitTourSignal('paper-added', typeof args[0] === 'string' ? args[0] : undefined);
      break;
    case 'createAnnotation':
      if (hasText(input.comment)) emitTourSignal('highlight-noted', where);
      break;
    case 'updateAnnotation': {
      const patch =
        args[1] && typeof args[1] === 'object' ? (args[1] as Record<string, unknown>) : {};
      if (hasText(patch.comment)) emitTourSignal('highlight-noted');
      break;
    }
    case 'savePageYjsUpdate':
      if (hasText(input.plainText)) emitTourSignal('page-written', where);
      break;
    case 'syncPageLinks': {
      const links = Array.isArray(input.links) ? (input.links as Record<string, unknown>[]) : [];
      if (links.some((l) => l.targetType === 'reference')) emitTourSignal('page-linked', where);
      if (links.some((l) => l.targetType === 'reference' && l.linkType === 'citation')) {
        emitTourSignal('citation-inserted', where);
      }
      break;
    }
    case 'createCanvasItems': {
      const items = Array.isArray(input.items) ? (input.items as Record<string, unknown>[]) : [];
      if (items.some((i) => i.sourceType === 'reference')) emitTourSignal('paper-on-canvas', where);
      if (
        items.some((i) => i.sourceType !== 'reference' && CARD_TYPES.includes(String(i.itemType)))
      ) {
        emitTourSignal('card-added', where);
      }
      break;
    }
    case 'createCanvasConnectors':
      emitTourSignal('cards-connected', where);
      break;
    case 'startVerification':
      emitTourSignal('references-checked', typeof args[0] === 'string' ? args[0] : undefined);
      break;
    case 'backupNow':
      emitTourSignal('backup-made');
      break;
    default:
      break;
  }
  void result;
}

/** The canvas items that are a card of text rather than a paper, a page or a picture. */
const CARD_TYPES = ['note', 'text', 'card', 'sticky'];
