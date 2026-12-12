// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Simulated Offline-First Client
 *
 * Encapsulates local SQLite storage, Yjs CRDT document cache,
 * Hybrid Logical Clock, and pending sync queues.
 */

import crypto from 'node:crypto';
import { HybridLogicalClock } from './hlc.ts';
import { SyncStorage } from './storage.ts';
import { NoteDocument } from './crdt.ts';
import type {
  SyncOp,
  ReferenceRow,
  PageRow,
  TagRow,
  CollectionItemRow,
} from './types.ts';

export class SimulatedClient {
  public readonly nodeId: string;
  public readonly workspaceId: string;
  public readonly clock: HybridLogicalClock;
  public readonly storage: SyncStorage;
  public readonly docs: Map<string, NoteDocument> = new Map();

  constructor(nodeId: string, workspaceId: string = 'ws-default', initialTime?: number) {
    this.nodeId = nodeId;
    this.workspaceId = workspaceId;
    this.clock = new HybridLogicalClock(nodeId, initialTime);
    this.storage = new SyncStorage(':memory:');
  }

  // --- Note & Yjs CRDT Operations ---

  public getOrCreateNoteDoc(pageId: string, initialContent?: string): NoteDocument {
    let doc = this.docs.get(pageId);
    if (!doc) {
      doc = new NoteDocument(pageId, initialContent);
      this.docs.set(pageId, doc);
    }
    return doc;
  }

  public initNote(pageId: string, initialContent: string, physicalTime?: number): SyncOp {
    const doc = this.getOrCreateNoteDoc(pageId, initialContent);
    const updateBytes = doc.encodeFullUpdate();
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'page',
      entityId: pageId,
      opType: 'YJS_UPDATE',
      value: NoteDocument.toBase64(updateBytes),
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  public editNote(
    pageId: string,
    action: (doc: NoteDocument) => Uint8Array | void,
    physicalTime?: number
  ): SyncOp {
    const doc = this.getOrCreateNoteDoc(pageId);
    const update = action(doc);
    const updateBytes = update || doc.encodeFullUpdate();

    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'page',
      entityId: pageId,
      opType: 'YJS_UPDATE',
      value: NoteDocument.toBase64(updateBytes),
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  public getNoteContent(pageId: string): string {
    const doc = this.docs.get(pageId);
    return doc ? doc.getText() : '';
  }

  // --- Reference Operations ---

  public createReference(
    data: Partial<ReferenceRow> & { id?: string; title: string },
    physicalTime?: number
  ): SyncOp {
    const id = data.id || crypto.randomUUID();
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'reference',
      entityId: id,
      opType: 'INSERT_ROW',
      value: {
        item_type: data.item_type || 'journalArticle',
        title: data.title,
        abstract: data.abstract || null,
        publication_title: data.publication_title || null,
        date: data.date || null,
        doi: data.doi || null,
        url: data.url || null,
        citation_key: data.citation_key || null,
        extra_fields: data.extra_fields || null,
      },
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  public updateReferenceField(
    referenceId: string,
    field: string,
    value: any,
    physicalTime?: number
  ): SyncOp {
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'reference',
      entityId: referenceId,
      opType: 'UPDATE_FIELD',
      field,
      value,
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  public deleteReference(referenceId: string, physicalTime?: number): SyncOp {
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'reference',
      entityId: referenceId,
      opType: 'DELETE_ROW',
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  // --- Page & Hierarchy Operations ---

  public createPage(
    title: string,
    position: string = 'a0',
    parentId: string | null = null,
    id?: string,
    physicalTime?: number
  ): SyncOp {
    const pageId = id || crypto.randomUUID();
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'page',
      entityId: pageId,
      opType: 'INSERT_ROW',
      value: {
        title,
        position,
        parent_page_id: parentId,
      },
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  public updatePagePosition(pageId: string, position: string, physicalTime?: number): SyncOp {
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'page',
      entityId: pageId,
      opType: 'UPDATE_FIELD',
      field: 'position',
      value: position,
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  public updatePageTitle(pageId: string, title: string, physicalTime?: number): SyncOp {
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'page',
      entityId: pageId,
      opType: 'UPDATE_FIELD',
      field: 'title',
      value: title,
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  public deletePage(pageId: string, physicalTime?: number): SyncOp {
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'page',
      entityId: pageId,
      opType: 'DELETE_ROW',
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  // --- Tag & Natural Key Operations ---

  public createTag(name: string, color: string = '#3b82f6', id?: string, physicalTime?: number): SyncOp {
    const tagId = id || crypto.randomUUID();
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'tag',
      entityId: tagId,
      opType: 'INSERT_ROW',
      value: { name, color },
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  // --- Collection Item Join Operations ---

  public addToCollection(
    collectionId: string,
    referenceId: string,
    id?: string,
    physicalTime?: number
  ): SyncOp {
    const joinId = id || crypto.randomUUID();
    const opHlc = this.clock.now(physicalTime);
    const op: SyncOp = {
      id: crypto.randomUUID(),
      workspaceId: this.workspaceId,
      entityType: 'collection_item',
      entityId: joinId,
      opType: 'INSERT_ROW',
      value: { collection_id: collectionId, reference_id: referenceId },
      hlc: opHlc,
      clientOrigin: this.nodeId,
      createdAt: physicalTime || Date.now(),
    };

    this.storage.applySyncOp(op, true);
    return op;
  }

  // --- Sync Ingestion & Extraction ---

  public getPendingOps(): SyncOp[] {
    return this.storage.getPendingOps();
  }

  public acknowledgeSyncedOps(opIds: string[], serverHlc?: string): void {
    this.storage.markOpsSynced(opIds);
    if (serverHlc) {
      this.clock.receive(serverHlc);
    }
  }

  public applyRemoteOps(ops: SyncOp[]): void {
    for (const op of ops) {
      this.clock.receive(op.hlc);

      if (op.opType === 'YJS_UPDATE') {
        const doc = this.getOrCreateNoteDoc(op.entityId);
        const updateBytes = NoteDocument.fromBase64(op.value);
        doc.applyUpdate(updateBytes);
      }

      this.storage.applySyncOp(op, false);
    }
  }

  public close(): void {
    this.storage.close();
  }
}
