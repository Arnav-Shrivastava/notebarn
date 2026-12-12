// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Sync Protocol & Entity Type Definitions
 */

export type EntityType = 'reference' | 'page' | 'tag' | 'collection_item' | 'row';

export type OpType = 'INSERT_ROW' | 'UPDATE_FIELD' | 'DELETE_ROW' | 'YJS_UPDATE';

export interface SyncOp {
  id: string;                    // Unique UUID for the sync operation (idempotency key)
  workspaceId: string;           // Multi-tenant / workspace isolation
  entityType: EntityType;        // Target table
  entityId: string;              // Target row ID
  opType: OpType;                // Operation category
  field?: string;                // Field name if UPDATE_FIELD
  value?: any;                   // Value payload (JSON-serializable or base64 Yjs update)
  hlc: string;                   // Monotonic Hybrid Logical Clock string
  clientOrigin: string;          // Originating node ID
  createdAt: number;             // Wall clock ms
}

export interface FieldHlcRecord {
  entityId: string;
  field: string;
  hlc: string;
  updatedAt: number;
}

export interface ReferenceRow {
  id: string;
  workspace_id: string;
  item_type: string;
  title: string;
  abstract: string | null;
  publication_title: string | null;
  date: string | null;
  doi: string | null;
  url: string | null;
  citation_key: string | null;
  extra_fields: string | null; // JSON string
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface PageRow {
  id: string;
  workspace_id: string;
  parent_page_id: string | null;
  title: string;
  icon: string | null;
  position: string;            // Fractional index string for deterministic ordering
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface TagRow {
  id: string;
  workspace_id: string;
  name: string;
  color: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface CollectionItemRow {
  id: string;
  workspace_id: string;
  collection_id: string;
  reference_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface PushRequest {
  clientNodeId: string;
  workspaceId: string;
  ops: SyncOp[];
}

export interface PushResponse {
  acceptedOpIds: string[];
  serverHlc: string;
  serverClockTime: number;
}

export interface PullRequest {
  clientNodeId: string;
  workspaceId: string;
  sinceHlc?: string;
  knownOpIds?: string[];
}

export interface PullResponse {
  ops: SyncOp[];
  latestHlc: string;
  hasMore: boolean;
}

export interface ScenarioResult {
  id: string;
  name: string;
  description: string;
  passed: boolean;
  durationMs: number;
  clientAStateSummary: Record<string, any>;
  clientBStateSummary: Record<string, any>;
  serverStateSummary: Record<string, any>;
  conflictOutcome: string;
  userVisibleBehavior: string;
  invariantsVerified: string[];
}

