// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearQueue,
  enqueueCapture,
  getConfig,
  getQueue,
  removeQueuedItem,
  saveConfig,
  setMemoryStore,
} from '../queue';
import type { QueuedCapture } from '../types';

describe('Offline Queue & Config Storage', () => {
  beforeEach(() => {
    setMemoryStore({});
  });

  it('reads default config and saves updates', async () => {
    const defaultCfg = await getConfig();
    expect(defaultCfg.port).toBe(23120);
    expect(defaultCfg.token).toBe('');

    await saveConfig({ port: 23125, token: 'secret-token-123' });
    const updatedCfg = await getConfig();
    expect(updatedCfg.port).toBe(23125);
    expect(updatedCfg.token).toBe('secret-token-123');
  });

  it('enqueues captures, lists queue, and clears queue', async () => {
    expect(await getQueue()).toHaveLength(0);

    const item1: QueuedCapture = {
      id: 'cap-1',
      capturedAt: '2026-11-16T12:00:00Z',
      metadata: {
        itemType: 'journalArticle',
        title: 'Deep Learning',
        url: 'https://example.com/dl',
        creators: [{ lastName: 'LeCun', role: 'author' }],
        confidence: 'high',
        detectorName: 'highwire',
      },
      options: {
        saveItem: true,
        savePdf: true,
        saveSnapshot: false,
        tags: ['ai'],
      },
      status: 'queued',
    };

    const item2: QueuedCapture = {
      id: 'cap-2',
      capturedAt: '2026-11-16T12:05:00Z',
      metadata: {
        itemType: 'webpage',
        title: 'Tech News',
        url: 'https://news.example.com',
        creators: [],
        confidence: 'low',
        detectorName: 'generic',
      },
      options: {
        saveItem: true,
        savePdf: false,
        saveSnapshot: true,
        tags: [],
      },
      status: 'queued',
    };

    await enqueueCapture(item1);
    await enqueueCapture(item2);

    const queue = await getQueue();
    expect(queue).toHaveLength(2);
    expect(queue[0]?.id).toBe('cap-1');
    expect(queue[1]?.id).toBe('cap-2');

    // Remove item 1
    await removeQueuedItem('cap-1');
    const afterRemove = await getQueue();
    expect(afterRemove).toHaveLength(1);
    expect(afterRemove[0]?.id).toBe('cap-2');

    // Clear all
    await clearQueue();
    expect(await getQueue()).toHaveLength(0);
  });
});
