// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * SQLite Database Storage Engine
 *
 * Implements row-level and field-level Last-Writer-Wins (LWW) conflict resolution,
 * natural key deduplication, soft-delete tombstones, out-of-order causality repair,
 * and idempotent transaction commits.
 */

import { DatabaseSync } from 'node:sqlite';
import { INITIAL_SCHEMA_SQL } from './schema.ts';
import { HybridLogicalClock } from './hlc.ts';
import type {
  SyncOp,
  ReferenceRow,
  PageRow,
  TagRow,
  CollectionItemRow,
} from './types.ts';

export class SyncStorage {
  public readonly db: DatabaseSync;

  constructor(dbPath: string = ':memory:') {
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec(INITIAL_SCHEMA_SQL);
  }

  public isOpApplied(opId: string): boolean {
    const stmt = this.db.prepare('SELECT 1 FROM applied_ops WHERE op_id = ?');
    const result = stmt.get(opId);
    return !!result;
  }

  public markOpApplied(opId: string, timestamp: number = Date.now()): void {
    const stmt = this.db.prepare(
      'INSERT OR IGNORE INTO applied_ops (op_id, applied_at) VALUES (?, ?)'
    );
    stmt.run(opId, timestamp);
  }

  public getFieldHlc(entityId: string, field: string): string | null {
    const stmt = this.db.prepare(
      'SELECT hlc FROM field_hlc WHERE entity_id = ? AND field_name = ?'
    );
    const row = stmt.get(entityId, field) as { hlc: string } | undefined;
    return row?.hlc ?? null;
  }

  public setFieldHlc(entityId: string, field: string, hlc: string, now: number = Date.now()): void {
    const stmt = this.db.prepare(`
      INSERT INTO field_hlc (entity_id, field_name, hlc, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(entity_id, field_name) DO UPDATE SET
        hlc = excluded.hlc,
        updated_at = excluded.updated_at
    `);
    stmt.run(entityId, field, hlc, now);
  }

  /**
   * Applies a SyncOp transactionally with Last-Writer-Wins (LWW) semantics.
   */
  public applySyncOp(op: SyncOp, isLocalOrigin: boolean = false): boolean {
    if (this.isOpApplied(op.id)) {
      return false; // Idempotent no-op
    }

    switch (op.opType) {
      case 'INSERT_ROW':
        this.applyInsertRow(op);
        break;

      case 'UPDATE_FIELD':
        this.applyUpdateField(op);
        break;

      case 'DELETE_ROW':
        this.applyDeleteRow(op);
        break;

      case 'YJS_UPDATE':
        // Text CRDT updates are recorded in sync_op_log and handled by Yjs Doc manager
        break;
    }

    this.markOpApplied(op.id, op.createdAt);

    // Save into sync_op_log
    const logStmt = this.db.prepare(`
      INSERT OR REPLACE INTO sync_op_log (
        id, workspace_id, entity_type, entity_id, op_type,
        field, value, hlc, client_origin, created_at, is_synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    logStmt.run(
      op.id,
      op.workspaceId,
      op.entityType,
      op.entityId,
      op.opType,
      op.field ?? null,
      typeof op.value === 'object' ? JSON.stringify(op.value) : (op.value ?? null),
      op.hlc,
      op.clientOrigin,
      op.createdAt,
      isLocalOrigin ? 0 : 1
    );

    return true;
  }

  private applyInsertRow(op: SyncOp): void {
    const val = op.value || {};
    const nowIso = new Date(op.createdAt).toISOString();

    if (op.entityType === 'reference') {
      const existing = this.getReference(op.entityId);
      if (!existing) {
        const stmt = this.db.prepare(`
          INSERT INTO reference (
            id, workspace_id, item_type, title, abstract, publication_title,
            date, doi, url, citation_key, extra_fields, created_at, updated_at, deleted_at, hlc
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        stmt.run(
          op.entityId,
          op.workspaceId,
          val.item_type || 'journalArticle',
          val.title || 'Untitled',
          val.abstract || null,
          val.publication_title || null,
          val.date || null,
          val.doi || null,
          val.url || null,
          val.citation_key || null,
          val.extra_fields ? (typeof val.extra_fields === 'string' ? val.extra_fields : JSON.stringify(val.extra_fields)) : null,
          nowIso,
          nowIso,
          null,
          op.hlc
        );
        for (const k of Object.keys(val)) {
          const currentHlc = this.getFieldHlc(op.entityId, k);
          if (!currentHlc || HybridLogicalClock.compare(op.hlc, currentHlc) > 0) {
            this.setFieldHlc(op.entityId, k, op.hlc, op.createdAt);
          }
        }
      } else {
        // Row already existed (e.g. placeholder stub created by out-of-order UPDATE_FIELD or DELETE_ROW)
        // Populate fields that do not have a higher HLC
        for (const [k, v] of Object.entries(val)) {
          const currentHlc = this.getFieldHlc(op.entityId, k);
          if (!currentHlc || HybridLogicalClock.compare(op.hlc, currentHlc) > 0) {
            const updateStmt = this.db.prepare(`UPDATE reference SET ${k} = ? WHERE id = ?`);
            updateStmt.run(v as any, op.entityId);
            this.setFieldHlc(op.entityId, k, op.hlc, op.createdAt);
          }
        }
      }
    } else if (op.entityType === 'page') {
      const existing = this.getPage(op.entityId);
      if (!existing) {
        const stmt = this.db.prepare(`
          INSERT INTO page (
            id, workspace_id, parent_page_id, title, icon, position,
            created_at, updated_at, deleted_at, hlc
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        stmt.run(
          op.entityId,
          op.workspaceId,
          val.parent_page_id || null,
          val.title || 'Untitled',
          val.icon || null,
          val.position || 'a0',
          nowIso,
          nowIso,
          null,
          op.hlc
        );
        for (const k of Object.keys(val)) {
          const currentHlc = this.getFieldHlc(op.entityId, k);
          if (!currentHlc || HybridLogicalClock.compare(op.hlc, currentHlc) > 0) {
            this.setFieldHlc(op.entityId, k, op.hlc, op.createdAt);
          }
        }
      } else {
        // Page stub exists, populate missing fields
        for (const [k, v] of Object.entries(val)) {
          const currentHlc = this.getFieldHlc(op.entityId, k);
          if (!currentHlc || HybridLogicalClock.compare(op.hlc, currentHlc) > 0) {
            const updateStmt = this.db.prepare(`UPDATE page SET ${k} = ? WHERE id = ?`);
            updateStmt.run(v as any, op.entityId);
            this.setFieldHlc(op.entityId, k, op.hlc, op.createdAt);
          }
        }
      }
    } else if (op.entityType === 'tag') {
      // Natural Key Deduplication: (workspace_id, name)
      const existingByName = this.getTagByName(op.workspaceId, val.name);
      if (existingByName) {
        if (HybridLogicalClock.compare(op.hlc, existingByName.hlc) > 0) {
          const updateStmt = this.db.prepare('UPDATE tag SET hlc = ?, updated_at = ? WHERE id = ?');
          updateStmt.run(op.hlc, nowIso, existingByName.id);
        }
        return;
      }

      const stmt = this.db.prepare(`
        INSERT OR IGNORE INTO tag (
          id, workspace_id, name, color, created_at, updated_at, deleted_at, hlc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        op.entityId,
        op.workspaceId,
        val.name,
        val.color || null,
        nowIso,
        nowIso,
        null,
        op.hlc
      );
      this.setFieldHlc(op.entityId, 'name', op.hlc, op.createdAt);
    } else if (op.entityType === 'collection_item') {
      // Unique join table: (collection_id, reference_id)
      const stmt = this.db.prepare(`
        INSERT INTO collection_item (
          id, workspace_id, collection_id, reference_id,
          created_at, updated_at, deleted_at, hlc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(collection_id, reference_id) DO UPDATE SET
          hlc = CASE WHEN excluded.hlc > collection_item.hlc THEN excluded.hlc ELSE collection_item.hlc END,
          deleted_at = NULL
      `);
      stmt.run(
        op.entityId,
        op.workspaceId,
        val.collection_id,
        val.reference_id,
        nowIso,
        nowIso,
        null,
        op.hlc
      );
    }
  }

  private applyUpdateField(op: SyncOp): void {
    if (!op.field) return;

    const currentHlc = this.getFieldHlc(op.entityId, op.field);
    if (currentHlc && HybridLogicalClock.compare(op.hlc, currentHlc) <= 0) {
      // Incoming update is older than or equal to current field HLC -> ignore (LWW)
      return;
    }

    const table = op.entityType;
    const nowIso = new Date(op.createdAt).toISOString();

    // Check if row currently exists; if not, create a stub row to handle out-of-order arrival
    const checkStmt = this.db.prepare(`SELECT hlc, updated_at, deleted_at FROM ${table} WHERE id = ?`);
    const existing = checkStmt.get(op.entityId) as { hlc: string; updated_at: string; deleted_at: string | null } | undefined;

    if (!existing) {
      if (op.entityType === 'reference') {
        const ins = this.db.prepare(`
          INSERT INTO reference (id, workspace_id, item_type, title, created_at, updated_at, deleted_at, hlc)
          VALUES (?, ?, 'journalArticle', '', ?, ?, null, ?)
        `);
        ins.run(op.entityId, op.workspaceId, nowIso, nowIso, op.hlc);
      } else if (op.entityType === 'page') {
        const ins = this.db.prepare(`
          INSERT INTO page (id, workspace_id, title, position, created_at, updated_at, deleted_at, hlc)
          VALUES (?, ?, '', 'a0', ?, ?, null, ?)
        `);
        ins.run(op.entityId, op.workspaceId, nowIso, nowIso, op.hlc);
      }
    }

    const rowDeletedAt = existing ? existing.deleted_at : null;
    const shouldResurrect = rowDeletedAt !== null && HybridLogicalClock.compare(op.hlc, rowDeletedAt) > 0;

    const stmt = this.db.prepare(`
      UPDATE ${table}
      SET ${op.field} = ?,
          updated_at = ?,
          hlc = ?,
          deleted_at = CASE WHEN ? = 1 THEN NULL ELSE deleted_at END
      WHERE id = ?
    `);
    stmt.run(op.value, nowIso, op.hlc, shouldResurrect ? 1 : 0, op.entityId);

    this.setFieldHlc(op.entityId, op.field, op.hlc, op.createdAt);
  }

  private applyDeleteRow(op: SyncOp): void {
    const table = op.entityType;
    const nowIso = new Date(op.createdAt).toISOString();

    const stmt = this.db.prepare(`SELECT hlc, updated_at, deleted_at FROM ${table} WHERE id = ?`);
    const existing = stmt.get(op.entityId) as { hlc: string; updated_at: string; deleted_at: string | null } | undefined;

    if (!existing) {
      // Row not present locally; insert tombstone stub so subsequent edits know it was deleted
      if (op.entityType === 'reference') {
        const ins = this.db.prepare(`
          INSERT INTO reference (id, workspace_id, item_type, title, created_at, updated_at, deleted_at, hlc)
          VALUES (?, ?, 'journalArticle', '', ?, ?, ?, ?)
        `);
        ins.run(op.entityId, op.workspaceId, nowIso, nowIso, op.hlc, op.hlc);
      } else if (op.entityType === 'page') {
        const ins = this.db.prepare(`
          INSERT INTO page (id, workspace_id, title, position, created_at, updated_at, deleted_at, hlc)
          VALUES (?, ?, '', 'a0', ?, ?, ?, ?)
        `);
        ins.run(op.entityId, op.workspaceId, nowIso, nowIso, op.hlc, op.hlc);
      }
      return;
    }

    // Compare delete HLC with existing row's latest HLC
    if (HybridLogicalClock.compare(op.hlc, existing.hlc) >= 0) {
      // Delete operation is newer or equal: apply soft delete tombstone
      const delStmt = this.db.prepare(`
        UPDATE ${table}
        SET deleted_at = ?, hlc = ?, updated_at = ?
        WHERE id = ?
      `);
      delStmt.run(op.hlc, op.hlc, nowIso, op.entityId);
    }
  }

  // --- Entity Accessors ---

  public getReference(id: string): ReferenceRow | null {
    const stmt = this.db.prepare('SELECT * FROM reference WHERE id = ?');
    const row = stmt.get(id);
    return (row as unknown as ReferenceRow) || null;
  }

  public getAllReferences(includeDeleted: boolean = false): ReferenceRow[] {
    const query = includeDeleted
      ? 'SELECT * FROM reference ORDER BY id ASC'
      : 'SELECT * FROM reference WHERE deleted_at IS NULL ORDER BY id ASC';
    return this.db.prepare(query).all() as unknown as ReferenceRow[];
  }

  public getPage(id: string): PageRow | null {
    const stmt = this.db.prepare('SELECT * FROM page WHERE id = ?');
    const row = stmt.get(id);
    return (row as unknown as PageRow) || null;
  }

  public getAllPages(includeDeleted: boolean = false): PageRow[] {
    const query = includeDeleted
      ? 'SELECT * FROM page ORDER BY position ASC, id ASC'
      : 'SELECT * FROM page WHERE deleted_at IS NULL ORDER BY position ASC, id ASC';
    return this.db.prepare(query).all() as unknown as PageRow[];
  }

  public getTag(id: string): TagRow | null {
    const stmt = this.db.prepare('SELECT * FROM tag WHERE id = ?');
    const row = stmt.get(id);
    return (row as unknown as TagRow) || null;
  }

  public getTagByName(workspaceId: string, name: string): TagRow | null {
    const stmt = this.db.prepare('SELECT * FROM tag WHERE workspace_id = ? AND name = ?');
    const row = stmt.get(workspaceId, name);
    return (row as unknown as TagRow) || null;
  }

  public getAllTags(includeDeleted: boolean = false): TagRow[] {
    const query = includeDeleted
      ? 'SELECT * FROM tag ORDER BY name ASC'
      : 'SELECT * FROM tag WHERE deleted_at IS NULL ORDER BY name ASC';
    return this.db.prepare(query).all() as unknown as TagRow[];
  }

  public getAllCollectionItems(includeDeleted: boolean = false): CollectionItemRow[] {
    const query = includeDeleted
      ? 'SELECT * FROM collection_item ORDER BY collection_id, reference_id'
      : 'SELECT * FROM collection_item WHERE deleted_at IS NULL ORDER BY collection_id, reference_id';
    return this.db.prepare(query).all() as unknown as CollectionItemRow[];
  }

  public getPendingOps(): SyncOp[] {
    const stmt = this.db.prepare(`
      SELECT id, workspace_id as workspaceId, entity_type as entityType,
             entity_id as entityId, op_type as opType, field, value,
             hlc, client_origin as clientOrigin, created_at as createdAt
      FROM sync_op_log
      WHERE is_synced = 0
      ORDER BY hlc ASC
    `);
    const rows = stmt.all() as any[];
    return rows.map((r) => ({
      ...r,
      value: r.value ? (r.value.startsWith('{') || r.value.startsWith('[') ? JSON.parse(r.value) : r.value) : undefined,
    }));
  }

  public markOpsSynced(opIds: string[]): void {
    if (opIds.length === 0) return;
    const placeholders = opIds.map(() => '?').join(',');
    const stmt = this.db.prepare(`UPDATE sync_op_log SET is_synced = 1 WHERE id IN (${placeholders})`);
    stmt.run(...opIds);
  }

  public close(): void {
    this.db.close();
  }
}
