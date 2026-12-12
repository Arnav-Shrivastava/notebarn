// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CapturePayload, CaptureResult, QueuedCapture } from './types';

export const STORAGE_KEY_QUEUE = 'notebarn_offline_queue';
export const STORAGE_KEY_CONFIG = 'notebarn_connector_config';

export interface ExtensionConfig {
  port: number;
  token: string;
  defaultSavePdf: boolean;
  defaultSaveSnapshot: boolean;
}

export const DEFAULT_CONFIG: ExtensionConfig = {
  port: 23120,
  token: '',
  defaultSavePdf: true,
  defaultSaveSnapshot: false,
};

// Memory storage fallback for non-extension environments (e.g. testing)
let memoryStore: Record<string, unknown> = {};

export function setMemoryStore(store: Record<string, unknown>): void {
  memoryStore = store;
}

async function getStorageItem<T>(key: string): Promise<T | null> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return new Promise((resolve) => {
      chrome.storage.local.get([key], (result) => {
        resolve((result[key] as T) || null);
      });
    });
  }
  return (memoryStore[key] as T) || null;
}

async function setStorageItem<T>(key: string, value: T): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [key]: value }, () => resolve());
    });
  }
  memoryStore[key] = value;
}

export async function getConfig(): Promise<ExtensionConfig> {
  const cfg = await getStorageItem<Partial<ExtensionConfig>>(STORAGE_KEY_CONFIG);
  return {
    ...DEFAULT_CONFIG,
    ...cfg,
  };
}

export async function saveConfig(updates: Partial<ExtensionConfig>): Promise<void> {
  const current = await getConfig();
  await setStorageItem(STORAGE_KEY_CONFIG, { ...current, ...updates });
}

export async function getQueue(): Promise<QueuedCapture[]> {
  const queue = await getStorageItem<QueuedCapture[]>(STORAGE_KEY_QUEUE);
  return queue || [];
}

export async function enqueueCapture(item: QueuedCapture): Promise<void> {
  const queue = await getQueue();
  queue.push(item);
  await setStorageItem(STORAGE_KEY_QUEUE, queue);
}

export async function removeQueuedItem(id: string): Promise<void> {
  const queue = await getQueue();
  const filtered = queue.filter((item) => item.id !== id);
  await setStorageItem(STORAGE_KEY_QUEUE, filtered);
}

export async function clearQueue(): Promise<void> {
  await setStorageItem(STORAGE_KEY_QUEUE, []);
}

export async function sendCaptureToBridge(
  port: number,
  token: string,
  payload: CapturePayload,
): Promise<CaptureResult> {
  const url = `http://127.0.0.1:${port}/api/v1/capture`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Notebarn-Token': token,
    },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errorBody = await resp.text();
    throw new Error(`Bridge returned HTTP ${resp.status}: ${errorBody}`);
  }

  return (await resp.json()) as CaptureResult;
}

export async function flushQueue(
  overrideConfig?: ExtensionConfig,
): Promise<{ synced: number; failed: number }> {
  const config = overrideConfig || (await getConfig());
  if (!config.token) {
    return { synced: 0, failed: 0 };
  }

  const queue = await getQueue();
  if (queue.length === 0) {
    return { synced: 0, failed: 0 };
  }

  let synced = 0;
  let failed = 0;
  const remaining: QueuedCapture[] = [];

  for (const item of queue) {
    const payload: CapturePayload = {
      metadata: item.metadata,
      options: item.options,
      pdfBase64: item.pdfBase64,
      snapshotHtml: item.snapshotHtml,
    };

    try {
      await sendCaptureToBridge(config.port, config.token, payload);
      synced++;
    } catch (_err) {
      failed++;
      item.retries = (item.retries || 0) + 1;
      remaining.push(item);
    }
  }

  await setStorageItem(STORAGE_KEY_QUEUE, remaining);
  return { synced, failed };
}
