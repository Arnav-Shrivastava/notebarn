// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  CreateInboxItemInput,
  InboxItem,
  UpdateInboxItemInput,
  Workspace,
} from '@notebarn/core';
import { newId } from './database/model';

/** The kinds of capture, in the order the Quick Capture window offers them. */
export const INBOX_KINDS = ['note', 'task', 'link', 'doi'] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

const MAX_BODY_CHARS = 10_000;
const DOI_PATTERN = /^(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i;

/**
 * Guesses what a capture is. A DOI or link must be the whole text; a sentence that happens to
 * contain one is a note. The Rust side (`db/inbox.rs`) makes the same call.
 */
export function classifyCapture(body: string): InboxKind {
  const text = body.trim();
  if (/\s/.test(text)) return 'note';
  if (DOI_PATTERN.test(text)) return 'doi';
  if (/^https?:\/\/\S+/i.test(text) && text.length > 8) return 'link';
  return 'note';
}

function fail(message: string): never {
  throw new Error(message);
}

function cleanBody(raw: string): string {
  const body = raw.trim();
  if (!body) fail('There is nothing to capture. Type or paste something.');
  if ([...body].length > MAX_BODY_CHARS) {
    fail(
      'That is too long for a quick capture (limit 10,000 characters). Put it in a page instead.',
    );
  }
  return body;
}

function checkKind(kind: string): void {
  if (!(INBOX_KINDS as readonly string[]).includes(kind)) {
    fail(`Unknown capture type '${kind}'. Choose one of: ${INBOX_KINDS.join(', ')}.`);
  }
}

/** In-memory Inbox for the browser preview. Behaves like `db/inbox.rs`. */
export class MockInbox {
  private items: InboxItem[] = [];

  constructor(private workspaces: () => Workspace[]) {}

  create(input: CreateInboxItemInput): InboxItem {
    const body = cleanBody(input.body);
    let kind: string;
    if (input.kind) {
      checkKind(input.kind);
      kind = input.kind;
    } else kind = classifyCapture(body);
    if (!this.workspaces().some((w) => w.id === input.workspaceId)) {
      fail(`Entity 'workspace' with ID '${input.workspaceId}' was not found`);
    }
    const stamp = new Date().toISOString();
    const item: InboxItem = {
      id: newId(),
      workspaceId: input.workspaceId,
      kind,
      body,
      status: 'new',
      filedType: null,
      filedId: null,
      createdAt: stamp,
      updatedAt: stamp,
    };
    this.items.push(item);
    return { ...item };
  }

  list(workspaceId: string, status: string): InboxItem[] {
    if (!['new', 'filed', 'dismissed'].includes(status)) {
      fail('Unknown Inbox filter. Choose new, filed or dismissed.');
    }
    return this.items
      .filter((i) => i.workspaceId === workspaceId && i.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .map((i) => ({ ...i }));
  }

  count(workspaceId: string): number {
    return this.items.filter((i) => i.workspaceId === workspaceId && i.status === 'new').length;
  }

  private find(id: string): InboxItem {
    const found = this.items.find((i) => i.id === id);
    if (!found) fail(`Entity 'inbox item' with ID '${id}' was not found`);
    return found;
  }

  update(id: string, input: UpdateInboxItemInput): InboxItem {
    const item = this.find(id);
    if (item.status !== 'new') {
      fail("This item has already been filed or dismissed, so it can't be edited.");
    }
    if (input.body !== undefined && input.body !== null) item.body = cleanBody(input.body);
    if (input.kind !== undefined && input.kind !== null) {
      checkKind(input.kind);
      item.kind = input.kind;
    }
    item.updatedAt = new Date().toISOString();
    return { ...item };
  }

  markFiled(id: string, filedType: string, filedId: string): InboxItem {
    if (!['page', 'task', 'reference'].includes(filedType)) {
      fail('An item can be filed as a page, a task or a reference.');
    }
    const item = this.find(id);
    item.status = 'filed';
    item.filedType = filedType;
    item.filedId = filedId;
    item.updatedAt = new Date().toISOString();
    return { ...item };
  }

  setStatus(id: string, status: 'new' | 'dismissed'): InboxItem {
    const item = this.find(id);
    item.status = status;
    item.filedType = null;
    item.filedId = null;
    item.updatedAt = new Date().toISOString();
    return { ...item };
  }
}
