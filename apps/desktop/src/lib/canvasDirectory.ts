// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Canvas } from '@notebarn/core';
import * as React from 'react';
import { ipc } from './ipc';

type Listener = () => void;

let canvases: Canvas[] = [];
let loaded = false;
let loadedFor: string | null = null;
const listeners = new Set<Listener>();

/** Keeps the live list of canvases so the sidebar, tabs and wikilinks show current names. */
export function setCanvasDirectory(next: Canvas[]): void {
  canvases = next;
  loaded = true;
  for (const listener of listeners) listener();
}

export function getCanvasDirectory(): Canvas[] {
  return canvases;
}

export function getCanvasById(id: string): Canvas | null {
  return canvases.find((c) => c.id === id) ?? null;
}

/** Reloads the canvases of a workspace. A failed load keeps the last list. */
export async function refreshCanvasDirectory(workspaceId: string): Promise<Canvas[]> {
  loadedFor = workspaceId;
  const list = await ipc.listCanvases(workspaceId);
  // A newer workspace switch may have happened while this one was loading.
  if (loadedFor === workspaceId) setCanvasDirectory(list);
  return list;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCanvasDirectory(): Canvas[] {
  return React.useSyncExternalStore(subscribe, getCanvasDirectory, getCanvasDirectory);
}

function isLoaded(): boolean {
  return loaded;
}

/** False until the first list of canvases has arrived, so links do not flash as broken. */
export function useCanvasDirectoryLoaded(): boolean {
  return React.useSyncExternalStore(subscribe, isLoaded, isLoaded);
}

/** Asks the app to open a canvas in the current tab. Used where no host callback reaches. */
export function requestOpenCanvas(canvasId: string): void {
  window.dispatchEvent(new CustomEvent('notebarn:open-canvas', { detail: { canvasId } }));
}

/** The live canvas with this id, or null when it is in the Trash or was never there. */
export function useCanvas(id: string): Canvas | null {
  const getSnapshot = React.useCallback(() => getCanvasById(id), [id]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
