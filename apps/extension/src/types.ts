// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export type CreatorRole = 'author' | 'editor' | 'contributor' | 'translator';

export interface Creator {
  firstName?: string;
  lastName?: string;
  name?: string;
  role: CreatorRole;
}

export type DetectedItemType =
  | 'journalArticle'
  | 'preprint'
  | 'webpage'
  | 'book'
  | 'bookSection'
  | 'conferencePaper'
  | 'report'
  | 'magazineArticle'
  | 'newspaperArticle';

export interface DetectedMetadata {
  itemType: DetectedItemType;
  title: string;
  abstractText?: string;
  publicationTitle?: string;
  date?: string;
  year?: number;
  creators: Creator[];
  doi?: string;
  arxivId?: string;
  pmid?: string;
  isbn?: string;
  url: string;
  pdfUrl?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  language?: string;
  confidence: 'high' | 'medium' | 'low';
  detectorName: string;
  extraFields?: Record<string, unknown>;
}

export interface CaptureOptions {
  saveItem: boolean;
  savePdf: boolean;
  saveSnapshot: boolean;
  collectionId?: string;
  tags: string[];
}

export interface QueuedCapture {
  id: string;
  capturedAt: string;
  metadata: DetectedMetadata;
  options: CaptureOptions;
  pdfBase64?: string;
  snapshotHtml?: string;
  status: 'queued' | 'syncing' | 'synced' | 'failed';
  errorMessage?: string;
  retries?: number;
}

export interface BridgeContextResponse {
  connected: boolean;
  version: string;
  workspaceId: string;
  collections: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
}

export interface CapturePayload {
  workspaceId?: string;
  metadata: DetectedMetadata;
  options: CaptureOptions;
  pdfBase64?: string;
  snapshotHtml?: string;
}

export interface CaptureResult {
  success: boolean;
  referenceId: string;
  title: string;
  attachmentId?: string;
  snapshotId?: string;
  message?: string;
}
