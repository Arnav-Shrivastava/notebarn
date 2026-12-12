// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  CORE_PACKAGE_NAME,
  getCoreVersion,
  IPC_COMMANDS,
  type Reference,
  type Workspace,
} from './index';

describe('@notebarn/core', () => {
  it('returns core package metadata', () => {
    expect(CORE_PACKAGE_NAME).toBe('@notebarn/core');
    expect(getCoreVersion()).toBe('0.1.0');
  });

  it('exports typed IPC commands constants', () => {
    expect(IPC_COMMANDS.CREATE_WORKSPACE).toBe('create_workspace');
    expect(IPC_COMMANDS.LIST_WORKSPACES).toBe('list_workspaces');
    expect(IPC_COMMANDS.GET_APP_INFO).toBe('get_app_info');
    expect(IPC_COMMANDS.RUN_INTEGRITY_CHECK).toBe('run_integrity_check');
    expect(IPC_COMMANDS.CREATE_ITEM).toBe('create_item');
    expect(IPC_COMMANDS.GET_ITEM).toBe('get_item');
    expect(IPC_COMMANDS.UPDATE_ITEM).toBe('update_item');
    expect(IPC_COMMANDS.DELETE_ITEM).toBe('delete_item');
    expect(IPC_COMMANDS.LIST_ITEMS).toBe('list_items');
    expect(IPC_COMMANDS.ADD_CREATOR).toBe('add_creator');
    expect(IPC_COMMANDS.REMOVE_CREATOR).toBe('remove_creator');
    expect(IPC_COMMANDS.SET_ITEM_COLLECTIONS).toBe('set_item_collections');
    expect(IPC_COMMANDS.SET_ITEM_TAGS).toBe('set_item_tags');
  });

  it('validates workspace shape compatibility', () => {
    const mockWorkspace: Workspace = {
      id: '018f6c40-0000-7000-8000-000000000001',
      name: 'Research Workspace',
      slug: 'research-workspace',
      icon: null,
      description: 'Main workspace for research',
      createdAt: '2026-11-12T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
      deletedAt: null,
      hlc: '2026-11-12T00:00:00.000Z-0000-node0',
    };

    expect(mockWorkspace.id).toBeDefined();
    expect(mockWorkspace.name).toBe('Research Workspace');
  });

  it('validates reference shape compatibility with schema v2 fields', () => {
    const mockReference: Reference = {
      id: '018f6c40-0000-7000-8000-000000000002',
      workspaceId: '018f6c40-0000-7000-8000-000000000001',
      itemType: 'journalArticle',
      title: 'Attention Is All You Need',
      abstractText:
        'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.',
      publicationTitle: 'Advances in Neural Information Processing Systems',
      date: '2017',
      volume: '30',
      issue: null,
      pages: '5998-6008',
      publisher: 'Curran Associates, Inc.',
      language: 'en',
      doi: '10.5555/3295222.3295349',
      isbn: null,
      arxivId: '1706.03762',
      pmid: null,
      url: 'https://arxiv.org/abs/1706.03762',
      citationKey: 'vaswani2017attention',
      extraFields: null,
      status: 'to_read',
      createdAt: '2026-11-12T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
      deletedAt: null,
      hlc: '2026-11-12T00:00:00.000Z-0000-node0',
    };

    expect(mockReference.id).toBeDefined();
    expect(mockReference.itemType).toBe('journalArticle');
    expect(mockReference.volume).toBe('30');
    expect(mockReference.arxivId).toBe('1706.03762');
  });
});
