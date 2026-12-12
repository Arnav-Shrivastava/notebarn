// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CitationSource } from '@notebarn/citations';
import type {
  AddCitedResult,
  AddedCandidate,
  ApplyCanvasChangesInput,
  ApplyCanvasChangesResult,
  AuthorChoice,
  Canvas,
  CanvasConnector,
  CanvasConnectorPatch,
  CanvasContents,
  CanvasFromCollection,
  CanvasFromCollectionInput,
  CanvasItem,
  CanvasItemPatch,
  CanvasItemSignals,
  CanvasItemSourceState,
  CanvasItemYjsDocResponse,
  CanvasPlacementCheck,
  CellProvenance,
  CellRef,
  ChatOutcome,
  ChatScope,
  ChatThread,
  CitationKeyMatch,
  CitedLookup,
  CitedWork,
  CollectOutcome,
  CollectStarted,
  CollectStatus,
  CompactCanvasItemYjsUpdatesInput,
  CreateCanvasConnectorsInput,
  CreateCanvasInput,
  CreateCanvasItemsInput,
  CreateDatabaseInput,
  CreateInboxItemInput,
  CreatePropertyInput,
  CreateRelationPropertyInput,
  CreateRollupPropertyInput,
  CreateRowInput,
  CreateViewInput,
  DailyNoteDay,
  DailyNoteResult,
  Database,
  DatabaseRow,
  DatabaseView,
  DiscoveryAnswer,
  DiscoveryCitedBySort,
  DiscoveryDirection,
  DiscoveryPlan,
  DiscoveryPlanKind,
  DiscoverySection,
  DiscoveryTarget,
  DiscoveryWork,
  DocNode,
  ExplainSource,
  ExportOutcome,
  ExportRequest,
  FeedFilter,
  FeedItem,
  FeedItemState,
  FillOutcome,
  FillPlan,
  FillStatus,
  Follow,
  FollowImportResult,
  FollowRunSummary,
  FollowSchedule,
  InboxItem,
  ListedReference,
  LiteratureReview,
  ManuscriptSettings,
  MissingReport,
  NewFollow,
  PathPurpose,
  Property,
  ProvenanceState,
  PurgeReport,
  QueryResult,
  QuerySpec,
  QuickCaptureStatus,
  ReadingOutcome,
  ReadingTask,
  RenderCitationsRequest,
  RenderedCitations,
  SampleDataSummary,
  SampleRecordInput,
  SaveCanvasItemYjsUpdateInput,
  SeedExpansion,
  StoreCanvasImageInput,
  StoredCanvasImage,
  StyleInfo,
  ThreadSummary,
  TopicChoice,
  TrashContents,
  TrashedPage,
  TrashedReference,
  UpdateCanvasInput,
  UpdateDatabaseInput,
  UpdateInboxItemInput,
  UpdateNotice,
  UpdateOffer,
  UpdatePropertyInput,
  UpdateRowInput,
  UpdateSettings,
  UpdateStatus,
  UpdateViewInput,
  WorkflowDatabases,
} from '@notebarn/core';
import {
  type AcceptReceipt,
  type AddCreatorInput,
  type AddItemResult,
  type AddNoteInput,
  type AiResult,
  type AiSettingsView,
  type AiWorkspaceSettings,
  type Annotation,
  type AppInfo,
  type AppNotification,
  type Attachment,
  type AttachmentStatus,
  type BackgroundJob,
  type BackgroundWorkStatus,
  type Backlink,
  type BackupInfo,
  type BrokenLink,
  type BudgetState,
  type CardState,
  type ChecklistData,
  type ChecklistDismissal,
  type ChecklistPageSettings,
  type Collection,
  type CollectionWithCount,
  type CompactPageYjsUpdatesInput,
  type CompareField,
  type ConnectorStatus,
  type CreateAnnotationInput,
  type CreateHighlightCardInput,
  type CreateItemInput,
  type CreatePageFromTemplateInput,
  type CreatePageInput,
  type CreatePageVersionInput,
  type CreateSavedSearchInput,
  type CreateWorkspaceInput,
  type Creator,
  type DismissDuplicateInput,
  type DoajDownloadPlan,
  type DueCards,
  type DuplicateDismissal,
  type DuplicateGroup,
  type EntityKind,
  type ExclusionEntry,
  type ExclusionState,
  type GenerateOutcome,
  type GraphData,
  type HighlightCard,
  type ImportedJournalList,
  type ImportPreview,
  type ImportReport,
  type InstitutionalProxyConfig,
  IPC_COMMANDS,
  type ItemDetail,
  type ItemSummary,
  type JournalList,
  type KeyStatus,
  type LibraryExportSummary,
  type LibraryHighlightItem,
  type LinkInput,
  type LinkPlan,
  type LinkResult,
  type LiveCheckResult,
  type MaturityView,
  type MergeLogEntry,
  type MergeReferencesInput,
  type MergeResult,
  type NetHost,
  type NoticeNature,
  type OcrConfig,
  type OcrStatus,
  type OpenAccessPdfResult,
  type OpenAlexKeyStatus,
  type Page,
  type PageVersion,
  type PageVersionSummary,
  type PageYjsDocResponse,
  type PdfSearchHit,
  type PublishedLookup,
  type RebuildIndexReport,
  type RecentSearch,
  type RecoveryReason,
  type Reference,
  type ReferenceNote,
  type ResolvedMetadata,
  type ResolverSettings,
  type RestoreNotice,
  type RetractionAlertView,
  type RetractionDownloadPlan,
  type RetractionInterval,
  type RetractionRunSummary,
  type RetractionStatus,
  type ReviewResult,
  type SavedSearch,
  type SavePageYjsUpdateInput,
  type ScanSummary,
  type SearchFilters,
  type SearchIndexStatus,
  type SearchIntegrityReport,
  type SearchQueryInput,
  type SearchResponse,
  type SearchResultItem,
  type SearchScope,
  type SourceNoteKind,
  type SourceNotes,
  type SourceRef,
  type StartOutcome,
  type StoredVerification,
  type StudyCard,
  type StudyDeck,
  type StudyFormat,
  type StudySource,
  type SyncPageLinksInput,
  type SyncPageLinksResult,
  type Tag,
  type TagWithCount,
  type TargetRef,
  type UnlinkedMention,
  type UnmatchedPdf,
  type UpdateAnnotationInput,
  type UpdateItemInput,
  type UpdatePageInput,
  type UpdateSavedSearchInput,
  type UpdateWorkspaceInput,
  type VerificationPlan,
  type WatchedFolderConfig,
  type Workspace,
  type WorkspaceAiPatch,
  type WritingAction,
  type WritingOutcome,
  type WritingScope,
} from '@notebarn/core';
import { invoke as callBackend, type InvokeArgs, type InvokeOptions } from '@tauri-apps/api/core';
import { mockAiChat } from './aiChatMock';
import { type CollectHost, mockAiCollect } from './aiCollectMock';
import { type MatrixHost, mockAiMatrix } from './aiMatrixMock';
import { mockAi } from './aiMock';
import { mockAiReading } from './aiReadingMock';
import { mockAiStudy } from './aiStudyMock';
import { mockAiWriting } from './aiWritingMock';
import { translateReply } from './backendText';
import { MockCanvasStore } from './canvas/mockCanvas';
import { createMockChecklist } from './checklistMock';
import { createCitationMock } from './citationMock';
import { toCitationSource } from './citationSource';
import { MockDatabaseStore, type MockReferenceRecord } from './database/mockDatabase';
import { createMockDiscovery } from './discoveryMock';
import { createMockFollows } from './followsMock';
import { MockInbox } from './inboxMock';
import { createMockIntegrity } from './integrityMock';
import { checkPdfBytes, type ImportPdfInput, titleFromFilename } from './library/pdfImport';
import { citedIds } from './manuscriptDocument';
import { createManuscriptMock } from './manuscriptMock';
import { MockLinkIndex } from './mockLinkIndex';
import { createMockRetraction } from './retractionMock';
import { createMockSourceNotes } from './sourceNotesMock';
import { mockStudy } from './studyMock';
import * as updateMock from './updateMock';

declare global {
  interface Window {
    /** Browser preview only: tests set the reason, and read which backup was restored. */
    __notebarnRecovery?: RecoveryReason;
    __notebarnRestored?: string;
    __notebarnImported?: string;
  }
}

// Check if running within a Tauri webview window
export function isTauriEnvironment(): boolean {
  return (
    typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

// Lets open pages re-check the references they cite after an edit or delete elsewhere.
// Kept as a DOM event so this module does not depend on the editor.
function notifyReferencesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notebarn:references-changed'));
  }
}

// Lets quote blocks re-check whether the highlight they quote still exists.
function notifyAnnotationsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notebarn:annotations-changed'));
  }
}

// Lets the sidebar, wikilinks and open tabs refresh after a canvas is created, renamed or deleted.
function notifyCanvasesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notebarn:canvases-changed'));
  }
}

// Lets backlink panels and graphs refresh after a page's links are re-indexed.
function notifyLinksChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notebarn:links-changed'));
  }
}

// Lets open database views and embedded database blocks reload after any change to a database.
// `databaseId` is null when the change is not tied to one database.
function notifyInboxChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notebarn:inbox-changed'));
  }
}

function notifyDatabaseChanged(databaseId: string | null): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notebarn:database-changed', { detail: { databaseId } }));
  }
}

// A new reference is a new row of the References database, so open tables reload too.
function notifyLibraryGrew(): void {
  notifyReferencesChanged();
  notifyDatabaseChanged(null);
}

/** The id of the one workspace in the in-browser mock store. Real code never uses a fixed id. */
export const MOCK_WORKSPACE_ID = 'default-ws';

/** Every backend call goes through here, so its sentences arrive in the language on screen. */
async function invoke<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return translateReply(await callBackend<T>(command, args, options));
  } catch (error) {
    // An error that is only text has no field to go by.
    throw translateReply(error, 'message');
  }
}

// In-browser mock store for standalone browser dev and smoke testing
class BrowserMockStore {
  private workspaces: Workspace[] = [
    {
      id: MOCK_WORKSPACE_ID,
      name: 'Personal Notes',
      slug: 'personal-notes',
      icon: '🌿',
      description: 'Default personal workspace',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    },
  ];

  private pages: Page[] = [];
  private pageSnapshots = new Map<string, number[]>();
  private pageUpdates = new Map<string, number[][]>();
  private pageVersions: PageVersion[] = [];
  private pageBodies = new Map<string, string>();
  /** Databases of the browser mock. Also used by tests to seed large tables. */
  readonly inbox: MockInbox = new MockInbox(() => this.workspaces);

  /** Page of each daily note, by workspace and date; and the page that holds them. */
  private dailyNotes = new Map<string, string>();
  private dailyParents = new Map<string, string>();

  /** Ids of the sample workspace's records, by workspace and type. */
  private sampleRecords = new Map<string, Set<string>>();

  readonly databases: MockDatabaseStore = new MockDatabaseStore({
    createPage: (workspaceId, title) =>
      this.createPage({
        workspaceId,
        parentPageId: null,
        title,
        icon: null,
        coverUrl: null,
        position: null,
      }),
    renamePage: (pageId, title) => {
      const page = this.pages.find((p) => p.id === pageId);
      if (page) page.title = title;
    },
    getPage: (pageId) => this.pages.find((p) => p.id === pageId && !p.deletedAt) ?? null,
    removePage: (pageId) => {
      this.pages = this.pages.filter((p) => p.id !== pageId);
    },
    canvasSelection: {
      cells: (canvasId, itemIds) => this.canvases.selectionCells(canvasId, itemIds),
      canvasName: (canvasId) => this.canvases.getCanvas(canvasId).name,
    },
    references: {
      listReferences: (workspaceId) => {
        const live = this.items.filter(
          (it) => it.reference.workspaceId === workspaceId && !it.reference.deletedAt,
        );
        // Two of each title are enough to know whether a reference has a twin.
        const titles = new Map<string, ItemDetail[]>();
        for (const it of live) {
          const key = it.reference.title.toLowerCase();
          const same = titles.get(key);
          if (!same) titles.set(key, [it]);
          else if (same.length === 1) same.push(it);
        }
        return live.map((it) =>
          this.referenceRecord(
            it,
            titles.get(it.reference.title.toLowerCase())?.find((other) => other !== it),
          ),
        );
      },
      findReference: (id) => {
        const it = this.items.find((i) => i.reference.id === id && !i.reference.deletedAt);
        if (!it) return null;
        const title = it.reference.title.toLowerCase();
        const twin = this.items.find(
          (other) =>
            other !== it &&
            other.reference.workspaceId === it.reference.workspaceId &&
            !other.reference.deletedAt &&
            other.reference.title.toLowerCase() === title,
        );
        return this.referenceRecord(it, twin);
      },
      updateReference: (id, update) => {
        this.updateItem(id, update);
      },
      createReference: (workspaceId) =>
        this.createItem({
          workspaceId,
          itemType: 'journalArticle',
          title: 'Untitled',
          abstractText: null,
          publicationTitle: null,
          date: null,
          volume: null,
          issue: null,
          pages: null,
          publisher: null,
          language: null,
          doi: null,
          isbn: null,
          arxivId: null,
          pmid: null,
          url: null,
          citationKey: null,
          extraFields: null,
          status: 'to_read',
          creators: null,
          collectionIds: null,
          tags: null,
        }).reference.id,
      deleteReference: (id) => this.deleteItem(id),
      tagOptions: (workspaceId) =>
        this.tags
          .filter((t) => t.workspaceId === workspaceId && !t.deletedAt)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((t) => ({ id: t.id, name: t.name })),
      collectionOptions: (workspaceId) =>
        this.collections
          .filter((c) => c.workspaceId === workspaceId && !c.deletedAt)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((c) => ({ id: c.id, name: c.name })),
    },
  });

  /** Canvases of the browser preview. Sources are looked up in the rest of this mock. */
  readonly canvases: MockCanvasStore = new MockCanvasStore({
    reference: (id) => {
      const it = this.items.find((i) => i.reference.id === id);
      return it
        ? {
            deletedAt: it.reference.deletedAt,
            title: it.reference.title,
            date: it.reference.date,
            citationKey: it.reference.citationKey,
          }
        : null;
    },
    annotation: (id) => {
      const a = this.annotations.find((x) => x.id === id);
      if (!a) return null;
      const owner = this.items.find((i) => i.attachments.some((att) => att.id === a.attachmentId));
      return {
        deletedAt: a.deletedAt,
        referenceDeletedAt: owner?.reference.deletedAt ?? null,
        text: a.text,
        color: a.color,
        pageNumber: a.pageNumber,
        referenceId: owner?.reference.id ?? null,
        attachmentId: a.attachmentId,
      };
    },
    page: (id) => {
      const p = this.pages.find((x) => x.id === id);
      return p ? { deletedAt: p.deletedAt, title: p.title } : null;
    },
    database: (id) => this.databases.databaseState(id),
    referenceTags: (id) =>
      (this.items.find((i) => i.reference.id === id)?.tags ?? [])
        .filter((t) => !t.deletedAt)
        .map((t) => t.name),
    links: () => this.linkIndex.liveLinks(),
    relations: () => this.items.flatMap((i) => i.relations.filter((r) => !r.deletedAt)),
    collectionName: (id) => this.collections.find((c) => c.id === id && !c.deletedAt)?.name ?? null,
    collectionIds: (id, includeSubcollections) => {
      const out = [id];
      if (includeSubcollections) {
        for (let n = 0; n < out.length; n++) {
          for (const c of this.collections) {
            if (c.parentId === out[n] && !c.deletedAt && !out.includes(c.id)) out.push(c.id);
          }
        }
      }
      return out;
    },
    papersIn: (collectionIds) =>
      this.items
        .filter(
          (i) =>
            !i.reference.deletedAt &&
            i.collections.some((c) => collectionIds.includes(c.id) && !c.deletedAt),
        )
        .map((i) => ({
          id: i.reference.id,
          title: i.reference.title,
          date: i.reference.date,
          citationKey: i.reference.citationKey,
          authors: i.creators
            .filter((c) => !c.deletedAt)
            .sort((a, b) => a.position - b.position)
            .map((c) => c.literalName ?? `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim())
            .join(', '),
        }))
        .sort(
          (a, b) =>
            a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || (a.id < b.id ? -1 : 1),
        ),
    highlightsOf: (referenceId) => {
      const owner = this.items.find((i) => i.reference.id === referenceId);
      const attachmentIds = new Set(
        (owner?.attachments ?? []).filter((a) => !a.deletedAt).map((a) => a.id),
      );
      return this.annotations
        .filter((a) => attachmentIds.has(a.attachmentId) && !a.deletedAt)
        .sort((a, b) => a.pageNumber - b.pageNumber || (a.createdAt < b.createdAt ? -1 : 1))
        .map((a) => ({
          id: a.id,
          attachmentId: a.attachmentId,
          page: a.pageNumber,
          text: a.text,
          color: a.color,
          kind: a.annotationType,
        }));
    },
  });

  /** A reference as the References database sees it: tags and collections by id. */
  private referenceRecord(it: ItemDetail, twin: ItemDetail | undefined): MockReferenceRecord {
    const ref = it.reference;
    const tagIds: string[] = [];
    for (const tag of it.tags) {
      const known = this.tags.find(
        (t) =>
          t.workspaceId === ref.workspaceId &&
          !t.deletedAt &&
          t.name.toLowerCase() === tag.name.toLowerCase(),
      );
      if (known) tagIds.push(known.id);
    }
    return {
      id: ref.id,
      workspaceId: ref.workspaceId,
      itemType: ref.itemType,
      title: ref.title,
      creatorsSummary: it.creators
        .map((c) => c.literalName || `${c.firstName || ''} ${c.lastName || ''}`.trim())
        .filter(Boolean)
        .join(', '),
      date: ref.date,
      publicationTitle: ref.publicationTitle,
      doi: ref.doi,
      citationKey: ref.citationKey,
      status: ref.status || 'to_read',
      tagIds,
      collectionIds: it.collections.map((c) => c.id),
      attachmentsCount: it.attachments.length,
      verification: mockIntegrity.statusOf(it.reference.id),
      retraction: mockRetraction.noticeOf(it.reference.id),
      sourceNotes: mockSourceNotes.hasNotes(
        { id: ref.id, title: ref.title, itemType: ref.itemType, venue: ref.publicationTitle },
        twin?.reference ?? null,
      ),
      createdAt: ref.createdAt,
      updatedAt: ref.updatedAt,
    };
  }

  private linkIndex = new MockLinkIndex(() => ({
    pages: this.pages,
    items: this.items,
    cards: this.cards,
    annotations: this.annotations,
    bodies: this.pageBodies,
  }));
  private collections: Collection[] = [
    {
      id: 'col-1',
      workspaceId: MOCK_WORKSPACE_ID,
      parentId: null,
      name: 'Computer Science',
      description: 'CS and systems literature',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    },
    {
      id: 'col-2',
      workspaceId: MOCK_WORKSPACE_ID,
      parentId: 'col-1',
      name: 'Quantum Computing',
      description: 'Quantum information and surface codes',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    },
  ];

  private tags: Tag[] = [
    {
      id: 'tag-1',
      workspaceId: MOCK_WORKSPACE_ID,
      name: 'quantum',
      color: '#3b82f6',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    },
    {
      id: 'tag-2',
      workspaceId: MOCK_WORKSPACE_ID,
      name: 'error-correction',
      color: '#10b981',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    },
    {
      id: 'tag-3',
      workspaceId: MOCK_WORKSPACE_ID,
      name: 'important',
      color: '#ef4444',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    },
  ];

  private items: ItemDetail[] = [
    {
      reference: {
        id: 'item-1',
        workspaceId: MOCK_WORKSPACE_ID,
        itemType: 'journalArticle',
        title: 'Fault-Tolerant Quantum Computation with Surface Codes',
        abstractText:
          'Surface codes represent the leading family of quantum error-correcting codes with practical threshold theorems.',
        publicationTitle: 'Physical Review A',
        date: '2012',
        volume: '86',
        issue: '3',
        pages: '032324',
        publisher: 'APS',
        language: 'en',
        doi: '10.1103/PhysRevA.86.032324',
        isbn: null,
        arxivId: '1208.0928',
        pmid: null,
        url: 'https://journals.aps.org/pra/abstract/10.1103/PhysRevA.86.032324',
        citationKey: 'fowler2012surface',
        extraFields: null,
        status: 'reading',
        createdAt: '2026-11-10T10:00:00Z',
        updatedAt: '2026-11-10T10:00:00Z',
        deletedAt: null,
        hlc: '0',
      },
      creators: [
        {
          id: 'cr-1',
          workspaceId: MOCK_WORKSPACE_ID,
          referenceId: 'item-1',
          creatorType: 'author',
          firstName: 'Austin G.',
          lastName: 'Fowler',
          literalName: null,
          orcid: null,
          position: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null,
          hlc: '0',
        },
      ],
      identifiers: [
        {
          id: 'id-1',
          workspaceId: MOCK_WORKSPACE_ID,
          referenceId: 'item-1',
          identifierType: 'doi',
          value: '10.1103/PhysRevA.86.032324',
          normalizedValue: '10.1103/physreva.86.032324',
          isCanonical: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null,
          hlc: '0',
        },
      ],
      collections: [
        {
          id: 'col-2',
          workspaceId: MOCK_WORKSPACE_ID,
          parentId: 'col-1',
          name: 'Quantum Computing',
          description: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null,
          hlc: '0',
        },
      ],
      tags: [
        {
          id: 'tag-1',
          workspaceId: MOCK_WORKSPACE_ID,
          name: 'quantum',
          color: '#3b82f6',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null,
          hlc: '0',
        },
      ],
      notes: [
        {
          id: 'n-1',
          workspaceId: MOCK_WORKSPACE_ID,
          referenceId: 'item-1',
          title: 'Threshold observation',
          content: 'Error threshold is ~1% per gate under depolarizing noise.',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null,
          hlc: '0',
        },
      ],
      relations: [],
      attachments: [
        {
          id: 'att-1',
          workspaceId: MOCK_WORKSPACE_ID,
          referenceId: 'item-1',
          pageId: null,
          blobId: null,
          filename: 'surface_codes_2012.pdf',
          mimeType: 'application/pdf',
          fileSize: BigInt(2450000),
          path: '/mock/surface_codes.pdf',
          attachmentType: 'pdf',
          contentHash: 'mock-hash-1',
          source: 'imported',
          textExtractionStatus: 'done',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null,
          hlc: '0',
        },
      ],
    },
  ];

  constructor() {
    // Seed initial demo page if empty
    this.pages = [
      {
        id: 'welcome-page',
        workspaceId: MOCK_WORKSPACE_ID,
        parentPageId: null,
        title: 'Welcome to Notebarn',
        icon: '📖',
        coverUrl: null,
        isFavorite: true,
        position: 1.0,
        orderKey: 'a0',
        pageFont: 'sans',
        width: 'default',
        isLocked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        deletedAt: null,
        hlc: '0',
      },
    ];
    // `?fresh=1` starts like a brand-new install, so the first-run welcome can be tested.
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('fresh') === '1'
    ) {
      this.pages = [];
      this.collections = [];
      this.tags = [];
      this.items = [];
    }
  }

  listWorkspaces(): Workspace[] {
    return this.workspaces.filter((w) => !w.deletedAt);
  }

  createWorkspace(input: CreateWorkspaceInput): Workspace {
    const ws: Workspace = {
      id: `ws-${Date.now()}`,
      name: input.name,
      slug: input.slug || input.name.toLowerCase().replace(/\s+/g, '-'),
      icon: input.icon || '📁',
      description: input.description,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    };
    this.workspaces.push(ws);
    return ws;
  }

  getWorkspace(id: string): Workspace | null {
    return this.workspaces.find((w) => w.id === id && !w.deletedAt) || null;
  }

  updateWorkspace(id: string, input: UpdateWorkspaceInput): Workspace {
    const ws = this.workspaces.find((w) => w.id === id);
    if (!ws) throw new Error(`Workspace not found: ${id}`);
    if (input.name) ws.name = input.name;
    if (input.icon !== undefined) ws.icon = input.icon;
    if (input.description !== undefined) ws.description = input.description;
    ws.updatedAt = new Date().toISOString();
    return ws;
  }

  deleteWorkspace(id: string): void {
    const ws = this.workspaces.find((w) => w.id === id);
    if (ws) ws.deletedAt = new Date().toISOString();
  }

  markSampleRecords(workspaceId: string, records: SampleRecordInput[]): void {
    for (const r of records) {
      if (!['page', 'reference', 'collection', 'row'].includes(r.entityType)) {
        throw new Error(
          `Unknown sample record type '${r.entityType}'. Choose one of: page, reference, collection, row.`,
        );
      }
    }
    for (const r of records) {
      const key = `${workspaceId}|${r.entityType}`;
      const set = this.sampleRecords.get(key) ?? new Set<string>();
      set.add(r.entityId);
      this.sampleRecords.set(key, set);
    }
  }

  private sampleIds(workspaceId: string, type: string): string[] {
    return [...(this.sampleRecords.get(`${workspaceId}|${type}`) ?? [])];
  }

  getSampleDataSummary(workspaceId: string): SampleDataSummary {
    const livePages = this.sampleIds(workspaceId, 'page').filter((id) =>
      this.pages.some((p) => p.id === id),
    ).length;
    const liveRefs = this.sampleIds(workspaceId, 'reference').filter((id) =>
      this.items.some((it) => it.reference.id === id && !it.reference.deletedAt),
    ).length;
    const liveCollections = this.sampleIds(workspaceId, 'collection').filter((id) =>
      this.collections.some((c) => c.id === id && !c.deletedAt),
    ).length;
    return {
      pages: livePages,
      references: liveRefs,
      collections: liveCollections,
      rows: this.sampleIds(workspaceId, 'row').length,
    };
  }

  /** Removes the sample records. The preview marks references as deleted; the app removes them. */
  clearSampleData(workspaceId: string): SampleDataSummary {
    const removed = this.getSampleDataSummary(workspaceId);
    for (const id of this.sampleIds(workspaceId, 'page')) this.deletePagePermanent(id);
    for (const id of this.sampleIds(workspaceId, 'reference')) this.deleteItem(id);
    for (const id of this.sampleIds(workspaceId, 'collection')) this.deleteCollection(id);
    for (const id of this.sampleIds(workspaceId, 'row')) {
      try {
        this.databases.deleteRow(id);
      } catch {
        // Already gone.
      }
    }
    for (const type of ['page', 'reference', 'collection', 'row']) {
      this.sampleRecords.delete(`${workspaceId}|${type}`);
    }
    return removed;
  }

  getOrCreateDailyNote(
    workspaceId: string,
    date: string,
    title: string | null | undefined,
  ): DailyNoteResult {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      throw new Error('A daily note needs a date like 2026-11-20.');
    }
    const alive = (id: string | undefined) => {
      const page = id ? this.pages.find((p) => p.id === id) : undefined;
      return page && !page.deletedAt ? page : null;
    };
    const known = alive(this.dailyNotes.get(`${workspaceId}|${date}`));
    if (known) return { page: { ...known }, date, created: false };

    let parent = alive(this.dailyParents.get(workspaceId));
    if (!parent) {
      parent = this.createPage({
        workspaceId,
        parentPageId: null,
        title: 'Daily notes',
        icon: '📅',
        coverUrl: null,
        position: null,
      });
      this.dailyParents.set(workspaceId, parent.id);
    }
    const page = this.createPage({
      workspaceId,
      parentPageId: parent.id,
      title: title?.trim() || date,
      icon: '🗓️',
      coverUrl: null,
      position: null,
    });
    this.dailyNotes.set(`${workspaceId}|${date}`, page.id);
    return { page: { ...page }, date, created: true };
  }

  listDailyNoteDays(workspaceId: string, from: string, to: string): DailyNoteDay[] {
    const days: DailyNoteDay[] = [];
    for (const [key, pageId] of this.dailyNotes) {
      const [ws = '', date = ''] = key.split('|');
      const page = this.pages.find((p) => p.id === pageId);
      if (ws === workspaceId && date >= from && date <= to && page && !page.deletedAt) {
        days.push({ date, pageId });
      }
    }
    return days.sort((a, b) => a.date.localeCompare(b.date));
  }

  listPages(workspaceId: string): Page[] {
    const rowPages = this.databases.rowPageIds();
    return this.pages
      .filter((p) => p.workspaceId === workspaceId && !p.deletedAt && !rowPages.has(p.id))
      .sort((a, b) => a.position - b.position);
  }

  createPage(input: CreatePageInput): Page {
    const page: Page = {
      id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      workspaceId: input.workspaceId,
      parentPageId: input.parentPageId ?? null,
      title: input.title,
      icon: input.icon || '📄',
      coverUrl: input.coverUrl ?? null,
      isFavorite: false,
      position: input.position ?? this.pages.length + 1.0,
      orderKey: input.orderKey || 'a0',
      pageFont: input.pageFont || 'sans',
      width: input.width || 'default',
      isLocked: input.isLocked ?? false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    };
    this.pages.push(page);
    return page;
  }

  getPage(id: string): Page {
    const page = this.pages.find((p) => p.id === id);
    if (!page) throw new Error(`Page not found: ${id}`);
    return page;
  }

  updatePage(id: string, input: UpdatePageInput): Page {
    const page = this.pages.find((p) => p.id === id);
    if (!page) throw new Error(`Page not found: ${id}`);
    if (input.title !== undefined && input.title !== null) {
      page.title = input.title;
      // A row's page and the row share one title.
      this.databases.renameRowForPage(id, input.title);
    }
    if (input.parentPageId !== undefined) {
      page.parentPageId = input.parentPageId === '' ? null : input.parentPageId;
    }
    if (input.icon !== undefined) {
      page.icon = input.icon === '' ? null : input.icon;
    }
    if (input.coverUrl !== undefined) {
      page.coverUrl = input.coverUrl === '' ? null : input.coverUrl;
    }
    if (input.isFavorite !== undefined && input.isFavorite !== null) {
      page.isFavorite = input.isFavorite;
    }
    if (input.position !== undefined && input.position !== null) {
      page.position = input.position;
    }
    if (input.orderKey !== undefined && input.orderKey !== null) {
      page.orderKey = input.orderKey;
    }
    if (input.pageFont !== undefined && input.pageFont !== null) {
      page.pageFont = input.pageFont;
    }
    if (input.width !== undefined && input.width !== null) {
      page.width = input.width;
    }
    if (input.isLocked !== undefined && input.isLocked !== null) {
      page.isLocked = input.isLocked;
    }
    page.updatedAt = new Date().toISOString();
    return page;
  }

  /** Deleting a page deletes its sub-pages with it, with the same deletion time. */
  deletePage(id: string): void {
    const page = this.pages.find((p) => p.id === id);
    if (!page) return;
    const stamp = new Date().toISOString();
    const branch = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of this.pages) {
        if (!p.deletedAt && p.parentPageId && branch.has(p.parentPageId) && !branch.has(p.id)) {
          branch.add(p.id);
          grew = true;
        }
      }
    }
    for (const p of this.pages) {
      if (branch.has(p.id) && !p.deletedAt) {
        p.deletedAt = stamp;
        p.updatedAt = stamp;
      }
    }
  }

  /** Restores the page and the sub-pages that were deleted with it, not earlier deletions. */
  restorePage(id: string): Page {
    const page = this.pages.find((p) => p.id === id);
    if (!page) throw new Error(`Page not found: ${id}`);
    const stamp = page.deletedAt;
    const parent = page.parentPageId
      ? this.pages.find((p) => p.id === page.parentPageId)
      : undefined;
    if (page.parentPageId && (!parent || parent.deletedAt)) page.parentPageId = null;
    const branch = new Set([id]);
    for (let grew = true; stamp && grew; ) {
      grew = false;
      for (const p of this.pages) {
        if (
          p.deletedAt === stamp &&
          p.parentPageId &&
          branch.has(p.parentPageId) &&
          !branch.has(p.id)
        ) {
          branch.add(p.id);
          grew = true;
        }
      }
    }
    for (const p of this.pages) {
      if (branch.has(p.id)) {
        p.deletedAt = null;
        p.updatedAt = new Date().toISOString();
      }
    }
    return page;
  }

  /** Everything in the Trash of a workspace, by kind. */
  listTrashContents(workspaceId: string): TrashContents {
    const rowPages = this.databases.allRowPageIds();
    const trashedPages = this.pages.filter(
      (p) => p.workspaceId === workspaceId && p.deletedAt && !rowPages.has(p.id),
    );
    const pages: TrashedPage[] = trashedPages
      .filter((p) => {
        const parent = trashedPages.find((q) => q.id === p.parentPageId);
        return !(parent && parent.deletedAt === p.deletedAt);
      })
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''))
      .map((page) => {
        let descendants = 0;
        const frontier = [page.id];
        while (frontier.length > 0) {
          const parentId = frontier.pop();
          for (const q of trashedPages) {
            if (q.parentPageId === parentId && q.deletedAt === page.deletedAt) {
              descendants += 1;
              frontier.push(q.id);
            }
          }
        }
        return { page: { ...page }, descendants };
      });
    const references: TrashedReference[] = this.items
      .filter((it) => it.reference.workspaceId === workspaceId && it.reference.deletedAt)
      .map((it) => ({
        id: it.reference.id,
        title: it.reference.title,
        itemType: it.reference.itemType,
        deletedAt: it.reference.deletedAt ?? '',
      }))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    return {
      pages,
      references,
      rows: this.databases.listTrashedRows(workspaceId),
      databases: this.databases.listTrashedDatabases(workspaceId),
      canvases: this.canvases.listTrashedCanvases(workspaceId),
      canvasItems: this.canvases.listTrashedCanvasItems(workspaceId),
    };
  }

  restoreReference(id: string): void {
    const item = this.items.find((it) => it.reference.id === id && it.reference.deletedAt);
    if (!item) throw new Error(`Entity 'trashed reference' with ID '${id}' was not found`);
    item.reference.deletedAt = null;
  }

  /** Removes one item that is in the Trash, for good. Refuses anything that is not. */
  purgeTrashItem(kind: string, id: string): PurgeReport {
    const notTrashed = (what: string) =>
      new Error(`That ${what} is not in the Trash, so it cannot be deleted for good.`);
    if (kind === 'page') {
      const page = this.pages.find((p) => p.id === id);
      if (!page) throw new Error(`Entity 'page' with ID '${id}' was not found`);
      if (!page.deletedAt) throw notTrashed('page');
      const stamp = page.deletedAt;
      const branch = new Set([id]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const p of this.pages) {
          if (
            p.deletedAt === stamp &&
            p.parentPageId &&
            branch.has(p.parentPageId) &&
            !branch.has(p.id)
          ) {
            branch.add(p.id);
            grew = true;
          }
        }
      }
      for (const p of this.pages) {
        if (p.parentPageId && branch.has(p.parentPageId) && !branch.has(p.id))
          p.parentPageId = null;
      }
      this.pages = this.pages.filter((p) => !branch.has(p.id));
      return {
        pages: branch.size,
        references: 0,
        rows: 0,
        databases: 0,
        canvases: 0,
        canvasItems: 0,
      };
    }
    if (kind === 'reference') {
      const item = this.items.find((it) => it.reference.id === id);
      if (!item) throw new Error(`Entity 'reference' with ID '${id}' was not found`);
      if (!item.reference.deletedAt) throw notTrashed('paper');
      this.items = this.items.filter((it) => it.reference.id !== id);
      return { pages: 0, references: 1, rows: 0, databases: 0, canvases: 0, canvasItems: 0 };
    }
    if (kind === 'row') {
      this.databases.purgeRow(id);
      return { pages: 0, references: 0, rows: 1, databases: 0, canvases: 0, canvasItems: 0 };
    }
    if (kind === 'database') {
      this.databases.purgeDatabase(id);
      return { pages: 0, references: 0, rows: 0, databases: 1, canvases: 0, canvasItems: 0 };
    }
    if (kind === 'canvas') {
      this.canvases.purgeCanvas(id);
      return { pages: 0, references: 0, rows: 0, databases: 0, canvases: 1, canvasItems: 0 };
    }
    if (kind === 'canvas_items') {
      const count = this.canvases.purgeCanvasTrashEntry(id);
      return { pages: 0, references: 0, rows: 0, databases: 0, canvases: 0, canvasItems: count };
    }
    throw new Error(
      `Unknown item type '${kind}'. Choose page, reference, row, database, canvas or canvas_items.`,
    );
  }

  private trashAutoPurgeDays: number | null = 30;

  getTrashAutoPurgeDays(): number | null {
    return this.trashAutoPurgeDays;
  }

  setTrashAutoPurgeDays(days: number | null): void {
    if (days !== null && ![7, 30, 60, 90].includes(days)) {
      throw new Error(`Choose 7, 30, 60 or 90 days, or turn automatic removal off. (Got ${days}.)`);
    }
    this.trashAutoPurgeDays = days;
  }

  listTrash(workspaceId: string): Page[] {
    return this.pages
      .filter((p) => p.workspaceId === workspaceId && p.deletedAt !== null)
      .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
  }

  deletePagePermanent(id: string): void {
    this.pages = this.pages.filter((p) => p.id !== id);
  }

  savePageYjsUpdate(input: SavePageYjsUpdateInput): void {
    const list = this.pageUpdates.get(input.pageId) || [];
    list.push(input.updateBinary);
    this.pageUpdates.set(input.pageId, list);
    if (input.plainText != null) this.pageBodies.set(input.pageId, input.plainText);
    const p = this.pages.find((x) => x.id === input.pageId);
    if (p) p.updatedAt = new Date().toISOString();
  }

  getPageYjsDoc(pageId: string): PageYjsDocResponse {
    return {
      pageId,
      snapshot: this.pageSnapshots.get(pageId) || null,
      updates: this.pageUpdates.get(pageId) || [],
    };
  }

  compactPageYjsUpdates(input: CompactPageYjsUpdatesInput): void {
    this.pageSnapshots.set(input.pageId, input.docBinary);
    this.pageUpdates.set(input.pageId, []);
    if (input.plainText != null) this.pageBodies.set(input.pageId, input.plainText);
  }

  createPageVersion(input: CreatePageVersionInput): PageVersion {
    const ver: PageVersion = {
      id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      workspaceId: input.workspaceId,
      pageId: input.pageId,
      title: input.title,
      docBinary: input.docBinary,
      wordCount: input.wordCount ?? BigInt(0),
      snapshotReason: input.snapshotReason ?? 'auto',
      createdAt: new Date().toISOString(),
      hlc: '0',
    };
    this.pageVersions.unshift(ver);
    const pageVers = this.pageVersions.filter((v) => v.pageId === input.pageId);
    if (pageVers.length > 50) {
      const toRemove = new Set(pageVers.slice(50).map((v) => v.id));
      this.pageVersions = this.pageVersions.filter((v) => !toRemove.has(v.id));
    }
    return ver;
  }

  listPageVersions(pageId: string): PageVersionSummary[] {
    return this.pageVersions
      .filter((v) => v.pageId === pageId)
      .map((v) => ({
        id: v.id,
        pageId: v.pageId,
        title: v.title,
        wordCount: v.wordCount,
        snapshotReason: v.snapshotReason,
        createdAt: v.createdAt,
      }));
  }

  getPageVersion(versionId: string): PageVersion {
    const ver = this.pageVersions.find((v) => v.id === versionId);
    if (!ver) throw new Error(`Version not found: ${versionId}`);
    return ver;
  }

  restorePageVersion(versionId: string): Page {
    const ver = this.getPageVersion(versionId);
    this.pageSnapshots.set(ver.pageId, ver.docBinary);
    this.pageUpdates.set(ver.pageId, []);
    const page = this.getPage(ver.pageId);
    page.title = ver.title;
    page.updatedAt = new Date().toISOString();
    return page;
  }

  duplicatePage(pageId: string, targetParentPageId?: string | null): Page {
    const source = this.getPage(pageId);
    const newPage = this.createPage({
      workspaceId: source.workspaceId,
      parentPageId: targetParentPageId !== undefined ? targetParentPageId : source.parentPageId,
      title: `${source.title} (Copy)`,
      icon: source.icon,
      coverUrl: source.coverUrl,
      position: source.position + 1.0,
      orderKey: `${source.orderKey}i`,
      pageFont: source.pageFont,
      width: source.width,
      isLocked: source.isLocked,
    });
    const snap = this.pageSnapshots.get(pageId);
    if (snap) this.pageSnapshots.set(newPage.id, [...snap]);
    const upds = this.pageUpdates.get(pageId);
    if (upds)
      this.pageUpdates.set(
        newPage.id,
        upds.map((u) => [...u]),
      );
    return newPage;
  }

  createPageFromTemplate(input: CreatePageFromTemplateInput): Page {
    return this.createPage({
      workspaceId: input.workspaceId,
      parentPageId: input.parentPageId,
      title: input.title || 'Template Page',
      icon: '📄',
      coverUrl: undefined,
      position: undefined,
      orderKey: undefined,
      pageFont: 'sans',
      width: 'default',
      isLocked: false,
    });
  }

  getAppInfo(): AppInfo {
    return {
      name: 'Notebarn',
      version: '0.1.0',
      dbVersion: BigInt(1),
      os: 'web',
    };
  }

  listBackups(): BackupInfo[] {
    return [
      {
        filename: 'notebarn_auto_20261112_010000_000.db',
        createdAt: '2026-11-12T01:00:00Z',
        sizeBytes: BigInt(1024 * 64),
        kind: 'automatic',
      },
    ];
  }

  /** The mock keeps no files, so its snapshot and a pretend megabyte of PDF copies. */
  backupSpace(): number {
    return this.listBackups().reduce((sum, b) => sum + Number(b.sizeBytes), 1024 * 1024);
  }

  // Items
  listItems(workspaceId: string): ItemSummary[] {
    return this.items
      .filter((it) => it.reference.workspaceId === workspaceId && !it.reference.deletedAt)
      .map((it) => {
        const creatorsSummary = it.creators
          .map((c) => c.literalName || `${c.firstName || ''} ${c.lastName || ''}`.trim())
          .filter(Boolean)
          .join(', ');
        return {
          id: it.reference.id,
          workspaceId: it.reference.workspaceId,
          itemType: it.reference.itemType,
          title: it.reference.title,
          creatorsSummary,
          date: it.reference.date,
          publicationTitle: it.reference.publicationTitle,
          citationKey: it.reference.citationKey,
          doi: it.reference.doi,
          status: it.reference.status || 'to_read',
          tags: it.tags.map((t) => t.name),
          collectionIds: it.collections.map((c) => c.id),
          attachmentsCount: BigInt(it.attachments.length),
          createdAt: it.reference.createdAt,
          updatedAt: it.reference.updatedAt,
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getItem(id: string): ItemDetail {
    const item = this.items.find((it) => it.reference.id === id && !it.reference.deletedAt);
    if (!item) throw new Error(`Item not found: ${id}`);
    return structuredClone(item);
  }

  createItem(input: CreateItemInput): ItemDetail {
    const id = `item-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const creators: Creator[] = (input.creators || []).map((c, i) => ({
      id: `cr-${Date.now()}-${i}`,
      workspaceId: input.workspaceId,
      referenceId: id,
      creatorType: c.creatorType,
      firstName: c.firstName,
      lastName: c.lastName,
      literalName: c.literalName,
      orcid: c.orcid,
      position: c.position ?? i,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: '0',
    }));

    const tags: Tag[] = (input.tags || []).map((tName, i) => {
      let existing = this.tags.find(
        (t) => t.workspaceId === input.workspaceId && t.name.toLowerCase() === tName.toLowerCase(),
      );
      if (!existing) {
        existing = {
          id: `tag-${Date.now()}-${i}`,
          workspaceId: input.workspaceId,
          name: tName.trim(),
          color: '#3b82f6',
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          hlc: '0',
        };
        this.tags.push(existing);
      }
      return existing;
    });

    const collections: Collection[] = (input.collectionIds || [])
      .map((cid) => this.collections.find((c) => c.id === cid && !c.deletedAt))
      .filter((c): c is Collection => Boolean(c));

    const item: ItemDetail = {
      reference: {
        id,
        workspaceId: input.workspaceId,
        itemType: input.itemType,
        title: input.title,
        abstractText: input.abstractText,
        publicationTitle: input.publicationTitle,
        date: input.date,
        volume: input.volume,
        issue: input.issue,
        pages: input.pages,
        publisher: input.publisher,
        language: input.language,
        doi: input.doi,
        isbn: input.isbn,
        arxivId: input.arxivId,
        pmid: input.pmid,
        url: input.url,
        citationKey: input.citationKey,
        extraFields: input.extraFields,
        status: input.status || 'to_read',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        hlc: '0',
      },
      creators,
      identifiers: [],
      collections,
      tags,
      notes: [],
      relations: [],
      attachments: [],
    };

    this.items.push(item);
    return item;
  }

  updateItem(id: string, input: Partial<UpdateItemInput>): ItemDetail {
    const item = this.items.find((it) => it.reference.id === id && !it.reference.deletedAt);
    if (!item) throw new Error(`Item not found: ${id}`);
    const now = new Date().toISOString();

    if (input.title !== undefined && input.title !== null) item.reference.title = input.title;
    if (input.itemType !== undefined && input.itemType !== null)
      item.reference.itemType = input.itemType;
    if (input.abstractText !== undefined) item.reference.abstractText = input.abstractText;
    if (input.publicationTitle !== undefined)
      item.reference.publicationTitle = input.publicationTitle;
    if (input.date !== undefined) item.reference.date = input.date;
    if (input.volume !== undefined) item.reference.volume = input.volume;
    if (input.issue !== undefined) item.reference.issue = input.issue;
    if (input.pages !== undefined) item.reference.pages = input.pages;
    if (input.publisher !== undefined) item.reference.publisher = input.publisher;
    if (input.language !== undefined) item.reference.language = input.language;
    if (input.doi !== undefined) item.reference.doi = input.doi;
    if (input.isbn !== undefined) item.reference.isbn = input.isbn;
    if (input.arxivId !== undefined) item.reference.arxivId = input.arxivId;
    if (input.pmid !== undefined) item.reference.pmid = input.pmid;
    if (input.url !== undefined) item.reference.url = input.url;
    if (input.citationKey !== undefined) item.reference.citationKey = input.citationKey;
    if (input.extraFields !== undefined) item.reference.extraFields = input.extraFields;
    if (input.status !== undefined && input.status !== null) item.reference.status = input.status;
    item.reference.updatedAt = now;

    return item;
  }

  deleteItem(id: string): void {
    const item = this.items.find((it) => it.reference.id === id);
    if (item) {
      item.reference.deletedAt = new Date().toISOString();
      item.reference.updatedAt = new Date().toISOString();
    }
  }

  addCreator(referenceId: string, input: AddCreatorInput): Creator {
    const item = this.items.find((it) => it.reference.id === referenceId);
    if (!item) throw new Error(`Item not found: ${referenceId}`);
    const creator: Creator = {
      id: `cr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      workspaceId: item.reference.workspaceId,
      referenceId,
      creatorType: input.creatorType,
      firstName: input.firstName,
      lastName: input.lastName,
      literalName: input.literalName,
      orcid: input.orcid,
      position: input.position ?? item.creators.length,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    };
    item.creators.push(creator);
    return creator;
  }

  removeCreator(creatorId: string): void {
    for (const item of this.items) {
      item.creators = item.creators.filter((c) => c.id !== creatorId);
    }
  }

  // Collections
  listCollections(workspaceId: string): CollectionWithCount[] {
    return this.collections
      .filter((c) => c.workspaceId === workspaceId && !c.deletedAt)
      .map((c) => {
        const count = this.items.filter(
          (it) =>
            it.reference.workspaceId === workspaceId &&
            !it.reference.deletedAt &&
            it.collections.some((col) => col.id === c.id),
        ).length;
        return {
          id: c.id,
          workspaceId: c.workspaceId,
          parentId: c.parentId,
          name: c.name,
          description: c.description,
          itemCount: BigInt(count),
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  createCollection(workspaceId: string, name: string, parentId?: string | null): Collection {
    const id = `col-${Date.now()}`;
    const now = new Date().toISOString();
    const col: Collection = {
      id,
      workspaceId,
      parentId: parentId || null,
      name: name.trim(),
      description: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: '0',
    };
    this.collections.push(col);
    return col;
  }

  updateCollection(id: string, name?: string | null, parentId?: string | null): Collection {
    const col = this.collections.find((c) => c.id === id);
    if (!col) throw new Error(`Collection not found: ${id}`);
    if (name) col.name = name.trim();
    if (parentId !== undefined) col.parentId = parentId;
    col.updatedAt = new Date().toISOString();
    return col;
  }

  deleteCollection(id: string): void {
    const col = this.collections.find((c) => c.id === id);
    if (col) col.deletedAt = new Date().toISOString();
  }

  // Tags
  listTags(workspaceId: string): TagWithCount[] {
    return this.tags
      .filter((t) => t.workspaceId === workspaceId && !t.deletedAt)
      .map((t) => {
        const count = this.items.filter(
          (it) =>
            it.reference.workspaceId === workspaceId &&
            !it.reference.deletedAt &&
            it.tags.some((tag) => tag.name.toLowerCase() === t.name.toLowerCase()),
        ).length;
        return {
          id: t.id,
          workspaceId: t.workspaceId,
          name: t.name,
          color: t.color,
          itemCount: BigInt(count),
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  createTag(workspaceId: string, name: string, color?: string | null): Tag {
    const existing = this.tags.find(
      (t) => t.workspaceId === workspaceId && t.name.toLowerCase() === name.trim().toLowerCase(),
    );
    if (existing) {
      existing.deletedAt = null;
      if (color !== undefined) existing.color = color;
      return existing;
    }
    const tag: Tag = {
      id: `tag-${Date.now()}`,
      workspaceId,
      name: name.trim(),
      color: color || '#3b82f6',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    };
    this.tags.push(tag);
    return tag;
  }

  deleteTag(id: string): void {
    const tag = this.tags.find((t) => t.id === id);
    if (tag) tag.deletedAt = new Date().toISOString();
  }

  // Attachments
  importPdf(input: ImportPdfInput): ItemDetail {
    const problem = checkPdfBytes(input.bytes);
    if (problem) throw new Error(problem);
    const filename = input.filename.split(/[\\/]/).pop()?.trim() || 'document.pdf';
    const item = this.createItem({
      workspaceId: input.workspaceId,
      itemType: 'preprint',
      title: input.title.trim() || titleFromFilename(filename),
      abstractText: null,
      publicationTitle: null,
      date: null,
      volume: null,
      issue: null,
      pages: null,
      publisher: null,
      language: null,
      doi: null,
      isbn: null,
      arxivId: null,
      pmid: null,
      url: null,
      citationKey: null,
      extraFields: null,
      status: 'to_read',
      creators: null,
      collectionIds: null,
      tags: ['pdf'],
    });
    const now = new Date().toISOString();
    item.attachments.push({
      id: `att-${Date.now()}`,
      workspaceId: input.workspaceId,
      referenceId: item.reference.id,
      pageId: null,
      blobId: `blob-${Date.now()}`,
      filename,
      mimeType: 'application/pdf',
      fileSize: BigInt(input.bytes.length),
      path: `files/mock/${filename}`,
      attachmentType: 'pdf',
      contentHash: null,
      source: 'copied',
      textExtractionStatus: 'pending',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: '0',
    });
    return structuredClone(item);
  }

  deleteAttachment(id: string): void {
    for (const item of this.items) {
      item.attachments = item.attachments.filter((a) => a.id !== id);
    }
  }

  checkAttachmentStatus(attachmentId: string): AttachmentStatus {
    for (const item of this.items) {
      const att = item.attachments.find((a) => a.id === attachmentId);
      if (att) {
        return {
          attachmentId: att.id,
          filename: att.filename,
          existsOnDisk: true,
          isMissing: false,
          storagePath: att.path,
          fileSize: att.fileSize,
          contentHash: att.contentHash,
          source: att.source,
          textExtractionStatus: att.textExtractionStatus,
        };
      }
    }
    return {
      attachmentId,
      filename: 'unknown.pdf',
      existsOnDisk: false,
      isMissing: true,
      storagePath: null,
      fileSize: BigInt(0),
      contentHash: null,
      source: 'copied',
      textExtractionStatus: 'pending',
    };
  }

  async getAttachmentBytes(_attachmentId: string): Promise<Uint8Array> {
    try {
      const response = await fetch('/fixtures/doc-300-pages.pdf');
      const buf = await response.arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      return new Uint8Array();
    }
  }

  getAttachmentPath(_attachmentId: string): string {
    return '/fixtures/doc-300-pages.pdf';
  }

  private annotations: Annotation[] = [];

  createAnnotation(input: CreateAnnotationInput): Annotation {
    const ann: Annotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      workspaceId: input.workspaceId,
      attachmentId: input.attachmentId,
      pageNumber: input.pageNumber,
      annotationType: input.annotationType,
      text: input.text ?? null,
      comment: input.comment ?? null,
      color: input.color ?? null,
      positionData: input.positionData ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    };
    this.annotations.push(ann);
    return ann;
  }

  listAnnotations(attachmentId: string): Annotation[] {
    return this.annotations.filter((a) => a.attachmentId === attachmentId && !a.deletedAt);
  }

  /** The highlight a study card is made from, for the browser mock of study. */
  studyHighlight(id: string) {
    const found = this.annotations.find((a) => a.id === id && !a.deletedAt);
    if (!found) return null;
    const owner = this.items.find((i) =>
      i.attachments.some((att) => att.id === found.attachmentId),
    );
    return {
      text: found.text,
      pageNumber: found.pageNumber,
      referenceId: owner?.reference.id ?? null,
      attachmentId: found.attachmentId,
      title: owner?.reference.title ?? null,
    };
  }

  /** The text of a paper's pages, for the browser mock of card generation. */
  studyPaperPages(referenceId: string): { pageNumber: number; text: string }[] | null {
    const owner = this.items.find((i) => i.reference.id === referenceId);
    if (!owner) return null;
    const pages = this.annotations
      .filter((a) => !a.deletedAt && owner.attachments.some((att) => att.id === a.attachmentId))
      .filter((a) => a.text?.trim())
      .map((a) => ({ pageNumber: a.pageNumber, text: a.text ?? '' }));
    return pages.length > 0 ? pages : null;
  }

  getAnnotation(id: string): Annotation {
    const found = this.annotations.find((a) => a.id === id && !a.deletedAt);
    if (!found) throw new Error('Annotation not found');
    return found;
  }

  updateAnnotation(id: string, input: UpdateAnnotationInput): Annotation {
    const found = this.annotations.find((a) => a.id === id && !a.deletedAt);
    if (!found) throw new Error('Annotation not found');
    if (input.comment !== undefined) found.comment = input.comment;
    if (input.color !== undefined) found.color = input.color;
    if (input.positionData !== undefined) found.positionData = input.positionData;
    found.updatedAt = new Date().toISOString();
    return found;
  }

  deleteAnnotation(id: string): void {
    const found = this.annotations.find((a) => a.id === id);
    if (found) {
      found.deletedAt = new Date().toISOString();
    }
  }

  private cards: HighlightCard[] = [];

  createCard(input: CreateHighlightCardInput): HighlightCard {
    const isSourceMissing = input.annotationId
      ? !this.annotations.some((a) => a.id === input.annotationId && !a.deletedAt)
      : false;

    const card: HighlightCard = {
      id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      workspaceId: input.workspaceId,
      referenceId: input.referenceId ?? null,
      attachmentId: input.attachmentId ?? null,
      pageId: input.pageId ?? null,
      annotationId: input.annotationId ?? null,
      pageNumber: input.pageNumber,
      quote: input.quote,
      comment: input.comment ?? null,
      color: input.color ?? null,
      citationChip: input.citationChip ?? null,
      tags: input.tags ?? null,
      isSourceMissing,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hlc: '0',
    };
    this.cards.push(card);
    return card;
  }

  listCards(referenceId?: string, pageId?: string): HighlightCard[] {
    return this.cards
      .filter((c) => {
        if (c.deletedAt) return false;
        if (referenceId && c.referenceId !== referenceId) return false;
        if (pageId && c.pageId !== pageId) return false;
        return true;
      })
      .map((c) => {
        const isSourceMissing = c.annotationId
          ? !this.annotations.some((a) => a.id === c.annotationId && !a.deletedAt)
          : false;
        return { ...c, isSourceMissing };
      });
  }

  getCard(id: string): HighlightCard {
    const found = this.cards.find((c) => c.id === id && !c.deletedAt);
    if (!found) throw new Error('HighlightCard not found');
    const isSourceMissing = found.annotationId
      ? !this.annotations.some((a) => a.id === found.annotationId && !a.deletedAt)
      : false;
    return { ...found, isSourceMissing };
  }

  deleteCard(id: string): void {
    const found = this.cards.find((c) => c.id === id && !c.deletedAt);
    if (found) {
      found.deletedAt = new Date().toISOString();
    }
  }

  listAllAnnotations(): LibraryHighlightItem[] {
    return this.annotations
      .filter((a) => !a.deletedAt)
      .map((a) => {
        const item = this.items.find((it) =>
          it.attachments.some((att) => att.id === a.attachmentId),
        );
        const card = this.cards.find((c) => c.annotationId === a.id && !c.deletedAt);
        return {
          id: a.id,
          annotationId: a.id,
          workspaceId: a.workspaceId,
          referenceId: item ? item.reference.id : null,
          referenceTitle: item ? item.reference.title : null,
          citationKey: item ? item.reference.citationKey : null,
          attachmentId: a.attachmentId,
          pageNumber: a.pageNumber,
          annotationType: a.annotationType,
          text: a.text,
          comment: a.comment,
          color: a.color,
          positionData: a.positionData,
          tags: item ? item.tags.map((t) => t.name).join(',') : null,
          cardId: card ? card.id : null,
          createdAt: a.createdAt,
        };
      });
  }

  private bgJobs: BackgroundJob[] = [];

  enqueuePdfJob(
    workspaceId: string,
    jobType: string,
    entityId: string,
    priority: number,
    payloadJson: string,
  ): BackgroundJob {
    const now = new Date().toISOString();
    const job: BackgroundJob = {
      id: `job-${Date.now()}`,
      workspaceId,
      jobType,
      entityId,
      priority,
      status: 'queued',
      progress: 0.0,
      attempts: 0,
      maxAttempts: 3,
      errorMessage: null,
      payloadJson,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
    };
    this.bgJobs.push(job);
    return job;
  }

  listBackgroundJobs(
    workspaceId: string,
    statusFilter?: string | null,
    limit = 50,
  ): BackgroundJob[] {
    return this.bgJobs
      .filter((j) => j.workspaceId === workspaceId && (!statusFilter || j.status === statusFilter))
      .slice(0, limit);
  }

  getBackgroundJob(jobId: string): BackgroundJob {
    const job = this.bgJobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Job not found');
    return job;
  }

  cancelBackgroundJob(jobId: string): void {
    const job = this.bgJobs.find((j) => j.id === jobId);
    if (job) job.status = 'cancelled';
  }

  retryBackgroundJob(jobId: string): void {
    const job = this.bgJobs.find((j) => j.id === jobId);
    if (job) {
      job.status = 'queued';
      job.attempts = 0;
      job.errorMessage = null;
    }
  }

  processNextPdfJob(): BackgroundJob | null {
    const job = this.bgJobs.find((j) => j.status === 'queued');
    if (!job) return null;
    job.status = 'completed';
    job.progress = 1.0;
    job.completedAt = new Date().toISOString();
    return job;
  }

  resumeInterruptedJobs(): number {
    let count = 0;
    for (const job of this.bgJobs) {
      if (job.status === 'running') {
        job.status = 'queued';
        job.progress = 0;
        count++;
      }
    }
    return count;
  }

  searchPdfPages(_workspaceId: string, query: string, _limit = 20): PdfSearchHit[] {
    if (!query.trim()) return [];
    return [
      {
        attachmentId: 'att-1',
        referenceId: 'ref-1',
        referenceTitle: 'Sample Reference',
        filename: 'monograph.pdf',
        pageNumber: 1,
        snippet: `...matching <b>${query}</b> in document text...`,
      },
    ];
  }

  getOcrConfig(): OcrConfig {
    return {
      languagePack: 'eng',
      available: true,
    };
  }

  saveOcrConfig(_config: OcrConfig): void {}

  getAvailableOcrLanguages(): string[] {
    return ['eng', 'deu', 'fra', 'spa'];
  }

  runOcrForAttachment(_attachmentId: string): void {}

  private watchedConfig: WatchedFolderConfig = {
    folders: [],
    enabled: false,
  };

  private unmatchedList: UnmatchedPdf[] = [];

  getWatchedFolderConfig(): WatchedFolderConfig {
    return { ...this.watchedConfig };
  }

  scanWatchedFolders(_workspaceId: string): ScanSummary {
    return {
      discovered: 0,
      matched: 0,
      unmatched: 0,
      duplicates: 0,
    };
  }

  listUnmatchedPdfs(workspaceId: string): UnmatchedPdf[] {
    return this.unmatchedList.filter(
      (u) => u.workspaceId === workspaceId && u.status === 'pending',
    );
  }

  matchUnmatchedPdf(unmatchedId: string, referenceId: string): Attachment {
    const item = this.items.find((it) => it.reference.id === referenceId);
    const unmatched = this.unmatchedList.find((u) => u.id === unmatchedId);
    const now = new Date().toISOString();
    const att: Attachment = {
      id: `att-${Date.now()}`,
      workspaceId: item ? item.reference.workspaceId : MOCK_WORKSPACE_ID,
      referenceId,
      pageId: null,
      blobId: unmatched?.blobId || null,
      filename: unmatched?.filename || 'document.pdf',
      mimeType: 'application/pdf',
      fileSize: BigInt(unmatched?.fileSize || 102400),
      path: unmatched?.originalPath || null,
      attachmentType: 'pdf',
      contentHash: unmatched?.contentHash || null,
      source: 'imported',
      textExtractionStatus: 'completed',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: '0',
    };
    if (item) item.attachments.push(att);
    if (unmatched) unmatched.status = 'matched';
    return att;
  }

  createReferenceFromUnmatchedPdf(unmatchedId: string): Reference {
    const unmatched = this.unmatchedList.find((u) => u.id === unmatchedId);
    const now = new Date().toISOString();
    const ref: Reference = {
      id: `ref-${Date.now()}`,
      workspaceId: unmatched?.workspaceId || MOCK_WORKSPACE_ID,
      itemType: 'journalArticle',
      title: unmatched?.titleCandidate || unmatched?.filename || 'New Reference',
      abstractText: null,
      publicationTitle: null,
      date: null,
      volume: null,
      issue: null,
      pages: null,
      publisher: null,
      language: null,
      doi: unmatched?.doiCandidate || null,
      isbn: null,
      arxivId: null,
      pmid: null,
      url: null,
      citationKey: null,
      extraFields: '{}',
      status: 'to_read',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: '0',
    };
    this.items.push({
      reference: ref,
      creators: [],
      collections: [],
      tags: [],
      attachments: [],
      notes: [],
      relations: [],
      identifiers: [],
    });
    if (unmatched) unmatched.status = 'matched';
    return ref;
  }

  dismissUnmatchedPdf(unmatchedId: string): void {
    const unmatched = this.unmatchedList.find((u) => u.id === unmatchedId);
    if (unmatched) unmatched.status = 'dismissed';
  }

  proxyConfig: InstitutionalProxyConfig = {
    proxyUrl: '',
    enabled: false,
  };

  findOpenAccessPdf(_workspaceId: string, referenceId: string): OpenAccessPdfResult {
    const item = this.items.find((it) => it.reference.id === referenceId);
    const doi = item?.reference.doi || '10.1038/nature12373';
    return {
      referenceId,
      doi,
      isOa: true,
      pdfUrl: 'https://example.com/open-access-article.pdf',
      landingPageUrl: `https://doi.org/${doi}`,
      hostType: 'publisher',
      license: 'cc-by',
      version: 'publishedVersion',
    };
  }

  downloadOpenAccessPdf(workspaceId: string, referenceId: string, _pdfUrl: string): Attachment {
    const item = this.items.find((it) => it.reference.id === referenceId);
    const now = new Date().toISOString();
    const att: Attachment = {
      id: `att-oa-${Date.now()}`,
      workspaceId,
      referenceId,
      pageId: null,
      blobId: 'mock-blob-oa',
      filename: `${item?.reference.title || 'article'}.pdf`,
      mimeType: 'application/pdf',
      fileSize: 204800n,
      path: `files/oa/${referenceId}.pdf`,
      attachmentType: 'pdf',
      contentHash: 'hash-oa-12345',
      source: 'downloaded',
      textExtractionStatus: 'completed',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: '0',
    };
    if (item) {
      item.attachments.push(att);
    }
    return att;
  }

  getInstitutionalProxyConfig(): InstitutionalProxyConfig {
    return { ...this.proxyConfig };
  }

  saveInstitutionalProxyConfig(config: InstitutionalProxyConfig): void {
    this.proxyConfig = { ...config };
  }

  formatProxiedUrl(targetUrl: string): string {
    if (!this.proxyConfig.enabled || !this.proxyConfig.proxyUrl) {
      return targetUrl;
    }
    const pat = this.proxyConfig.proxyUrl;
    if (pat.includes('%s')) return pat.replace('%s', targetUrl);
    if (pat.includes('{url}')) return pat.replace('{url}', targetUrl);
    return `${pat}${targetUrl}`;
  }

  // Notes
  addNote(input: AddNoteInput): ReferenceNote {
    const item = this.items.find((it) => it.reference.id === input.referenceId);
    if (!item) throw new Error('Item not found');
    const now = new Date().toISOString();
    const note: ReferenceNote = {
      id: `note-${Date.now()}`,
      workspaceId: input.workspaceId,
      referenceId: input.referenceId,
      title: input.title,
      content: input.content,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: '0',
    };
    item.notes.push(note);
    return note;
  }

  deleteNote(id: string): void {
    for (const item of this.items) {
      item.notes = item.notes.filter((n) => n.id !== id);
    }
  }

  // Bulk Actions
  bulkUpdateStatus(itemIds: string[], status: string): void {
    for (const id of itemIds) {
      const it = this.items.find((i) => i.reference.id === id);
      if (it) it.reference.status = status;
    }
  }

  bulkDeleteItems(itemIds: string[]): void {
    for (const id of itemIds) {
      const it = this.items.find((i) => i.reference.id === id);
      if (it) it.reference.deletedAt = new Date().toISOString();
    }
  }

  bulkAddCollection(itemIds: string[], collectionId: string): void {
    const col = this.collections.find((c) => c.id === collectionId);
    if (!col) return;
    for (const id of itemIds) {
      const it = this.items.find((i) => i.reference.id === id);
      if (it && !it.collections.some((c) => c.id === collectionId)) {
        it.collections.push(col);
      }
    }
  }

  bulkRemoveCollection(itemIds: string[], collectionId: string): void {
    for (const id of itemIds) {
      const it = this.items.find((i) => i.reference.id === id);
      if (it) {
        it.collections = it.collections.filter((c) => c.id !== collectionId);
      }
    }
  }

  bulkAddTag(itemIds: string[], tagName: string): void {
    const trimmed = tagName.trim();
    if (!trimmed) return;
    for (const id of itemIds) {
      const it = this.items.find((i) => i.reference.id === id);
      if (it && !it.tags.some((t) => t.name.toLowerCase() === trimmed.toLowerCase())) {
        it.tags.push({
          id: `tag-${Date.now()}`,
          workspaceId: it.reference.workspaceId,
          name: trimmed,
          color: '#3b82f6',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null,
          hlc: '0',
        });
      }
    }
  }

  bulkRemoveTag(itemIds: string[], tagName: string): void {
    const trimmed = tagName.trim().toLowerCase();
    for (const id of itemIds) {
      const it = this.items.find((i) => i.reference.id === id);
      if (it) {
        it.tags = it.tags.filter((t) => t.name.toLowerCase() !== trimmed);
      }
    }
  }

  // Identifiers & Resolvers mock
  async resolveIdentifier(rawInput: string): Promise<ResolvedMetadata> {
    const trimmed = rawInput.trim();
    return {
      itemType: 'journalArticle',
      title: `Resolved paper: ${trimmed}`,
      publicationTitle: 'Journal of Testing',
      date: '2024',
      volume: '10',
      issue: '2',
      pages: '100-110',
      publisher: 'Mock Publisher',
      language: 'en',
      doi: trimmed.startsWith('10.') ? trimmed : '10.1000/182',
      isbn: null,
      arxivId: null,
      pmid: null,
      url: `https://doi.org/${trimmed}`,
      abstractText: 'This is a mock resolved abstract from the browser test environment.',
      openAccessPdfUrl: 'https://example.com/mock.pdf',
      issns: [],
      creators: [
        {
          creatorType: 'author',
          firstName: 'Jane',
          lastName: 'Doe',
          literalName: null,
          orcid: null,
          position: 0,
        },
      ],
      provenance: { title: 'crossref', date: 'crossref' },
      providersContacted: [
        {
          provider: 'crossref',
          status: 'success',
          latencyMs: BigInt(45),
          error: null,
        },
      ],
    };
  }

  async addItemByIdentifier(workspaceId: string, rawInput: string): Promise<AddItemResult> {
    const meta = await this.resolveIdentifier(rawInput);
    const item = this.createItem({
      workspaceId,
      itemType: meta.itemType,
      title: meta.title,
      abstractText: meta.abstractText,
      publicationTitle: meta.publicationTitle,
      date: meta.date,
      volume: meta.volume,
      issue: meta.issue,
      pages: meta.pages,
      publisher: meta.publisher,
      language: meta.language,
      doi: meta.doi,
      isbn: meta.isbn,
      arxivId: meta.arxivId,
      pmid: meta.pmid,
      url: meta.url,
      citationKey: null,
      extraFields: null,
      status: 'to_read',
      creators: meta.creators,
      collectionIds: null,
      tags: ['imported'],
    });
    return {
      item,
      status: 'resolved',
      message: 'Item resolved successfully',
      jobId: null,
      metadata: meta,
    };
  }

  previewImport(format: string, _contentOrPath: string): ImportPreview {
    return {
      format,
      totalItems: 3,
      creatorsCount: 5,
      collectionsCount: 1,
      tagsCount: 4,
      attachmentsCount: 1,
      notesCount: 1,
      sampleTitles: ['Sample Paper Title 1', 'Sample Paper Title 2', 'Sample Paper Title 3'],
      warnings: [],
      unmappedFields: [],
    };
  }

  executeImport(_workspaceId: string, format: string, _contentOrPath: string): ImportReport {
    return {
      format,
      totalFound: 3,
      importedItems: 3,
      skippedItems: 0,
      importedCreators: 5,
      importedCollections: 1,
      importedTags: 4,
      importedAttachments: 1,
      importedNotes: 1,
      importedAnnotations: 0,
      warnings: [],
      unmappedFields: [],
      reportNoteId: 'mock-report-id',
      durationMs: BigInt(45),
    };
  }

  exportLibrary(
    _workspaceId: string,
    format: string,
    _itemIds?: string[],
    _collectionId?: string,
  ): string {
    if (format === 'bibtex') {
      return '@article{mock2024title,\n  title = {Sample Paper Title},\n  year = {2024}\n}\n';
    }
    if (format === 'ris') {
      return 'TY  - JOUR\nTI  - Sample Paper Title\nPY  - 2024\nER  - \n';
    }
    if (format === 'csl-json') {
      return '[{"id":"mock-1","type":"article-journal","title":"Sample Paper Title"}]';
    }
    if (format === 'csv') {
      return 'id,citation_key,item_type,title\nmock-1,mock2024title,journalArticle,Sample Paper Title\n';
    }
    return '# Sample Paper Title\n';
  }

  exportWholeLibrary(_destination: string): LibraryExportSummary {
    return { references: 3, attachments: 1, files: 1, missingFiles: 0 };
  }

  // Search & Indexing
  private savedSearches: SavedSearch[] = [];
  private recentSearches: RecentSearch[] = [];

  syncPageLinks(input: SyncPageLinksInput): SyncPageLinksResult {
    return this.linkIndex.sync(input);
  }

  getBacklinks(targetId: string, targetType: string): Backlink[] {
    return this.linkIndex.getBacklinks(targetId, targetType);
  }

  listBrokenLinks(workspaceId: string, sourcePageId: string | null): BrokenLink[] {
    return this.linkIndex.listBroken(workspaceId, sourcePageId);
  }

  scanUnlinkedMentions(pageId: string): UnlinkedMention[] {
    return this.linkIndex.scanUnlinkedMentions(pageId);
  }

  getGraphData(workspaceId: string): GraphData {
    return this.linkIndex.graph(workspaceId);
  }

  searchUnified(input: SearchQueryInput): SearchResponse {
    const raw = (input.rawQuery || '').toLowerCase().trim();
    const scopes = input.scopes || ['library', 'pdf_text', 'highlight', 'note', 'page'];
    const results: SearchResultItem[] = [];

    if (scopes.includes('library')) {
      for (const item of this.items) {
        if (item.reference.workspaceId !== input.workspaceId || item.reference.deletedAt) continue;
        const matchesQuery =
          !raw ||
          item.reference.title.toLowerCase().includes(raw) ||
          item.reference.abstractText?.toLowerCase().includes(raw) ||
          item.creators.some((c) =>
            (c.lastName || c.literalName || '').toLowerCase().includes(raw),
          ) ||
          item.tags.some((t) => t.name.toLowerCase().includes(raw));

        if (matchesQuery) {
          results.push({
            id: item.reference.id,
            entityType: 'library',
            title: item.reference.title,
            subtitle: `${item.reference.date?.slice(0, 4) || ''} · ${item.reference.itemType}`,
            snippet: raw ? `...matching <b>${raw}</b> in reference...` : null,
            pageNumber: null,
            referenceId: item.reference.id,
            attachmentId: null,
            annotationId: null,
            score: -1.0,
            date: item.reference.date,
            tags: item.tags.map((t) => t.name),
            matchedBy: 'words',
          });
        }
      }
    }

    if (scopes.includes('pdf_text') && raw) {
      results.push({
        id: 'mock-pdf-1:1',
        entityType: 'pdf_text',
        title: 'Quantum computing paper',
        subtitle: 'Page 1',
        snippet: `...matching <b>${raw}</b> in PDF text layer...`,
        pageNumber: 1,
        referenceId: 'item-1',
        attachmentId: 'att-1',
        annotationId: null,
        score: -0.8,
        date: new Date().toISOString(),
        tags: [],
        matchedBy: 'words',
      });
    }

    if (scopes.includes('highlight') && raw) {
      for (const ann of this.annotations) {
        if (ann.deletedAt) continue;
        const haystack = `${ann.text ?? ''} ${ann.comment ?? ''}`.toLowerCase();
        if (!haystack.includes(raw)) continue;
        const owner = this.items.find((it) =>
          it.attachments.some((a) => a.id === ann.attachmentId),
        );
        results.push({
          id: ann.id,
          entityType: 'highlight',
          title: ann.text ?? ann.comment ?? 'Highlight',
          subtitle: `Page ${ann.pageNumber} · Highlight`,
          snippet: ann.text,
          pageNumber: ann.pageNumber,
          referenceId: owner?.reference.id ?? null,
          attachmentId: ann.attachmentId,
          annotationId: ann.id,
          score: -0.9,
          date: ann.createdAt,
          tags: [],
          matchedBy: 'words',
        });
      }
      results.push({
        id: 'hl-mock-1',
        entityType: 'highlight',
        title: 'Error threshold observation',
        subtitle: 'Page 1 · Highlight',
        snippet: `...highlight containing <b>${raw}</b>...`,
        pageNumber: 1,
        referenceId: 'item-1',
        attachmentId: 'att-1',
        annotationId: 'ann-1',
        score: -0.7,
        date: new Date().toISOString(),
        tags: [],
        matchedBy: 'words',
      });
    }

    if (scopes.includes('note') && raw) {
      results.push({
        id: 'note-mock-1',
        entityType: 'note',
        title: 'Experimental Setup Note',
        subtitle: 'Note on Quantum computing paper',
        snippet: `...note discussing <b>${raw}</b>...`,
        pageNumber: null,
        referenceId: 'item-1',
        attachmentId: null,
        annotationId: null,
        score: -0.6,
        date: new Date().toISOString(),
        tags: [],
        matchedBy: 'words',
      });
    }

    if (scopes.includes('page') && raw) {
      for (const page of this.pages) {
        if (page.workspaceId === input.workspaceId && !page.deletedAt) {
          if (page.title.toLowerCase().includes(raw)) {
            results.push({
              id: page.id,
              entityType: 'page',
              title: page.title,
              subtitle: 'Page',
              snippet: `Page title matches <b>${raw}</b>`,
              pageNumber: null,
              referenceId: null,
              attachmentId: null,
              annotationId: null,
              score: -0.5,
              date: page.updatedAt,
              tags: [],
              matchedBy: 'words',
            });
          }
        }
      }
    }

    return {
      results,
      totalCount: results.length,
      executionTimeMs: 1.5,
    };
  }

  listSavedSearches(workspaceId: string): SavedSearch[] {
    return this.savedSearches
      .filter((s) => s.workspaceId === workspaceId)
      .map((s) => ({
        ...s,
        count: this.searchUnified({
          workspaceId,
          rawQuery: s.query,
          scopes: s.scopes,
          filters: s.filters,
          limit: 1,
          offset: 0,
        }).totalCount,
      }));
  }

  createSavedSearch(input: CreateSavedSearchInput): SavedSearch {
    const now = new Date().toISOString();
    const item: SavedSearch = {
      id: `saved-search-${Date.now()}`,
      workspaceId: input.workspaceId,
      name: input.name,
      query: input.query,
      scopes: input.scopes,
      filters: input.filters || {
        collectionId: null,
        tag: null,
        yearMin: null,
        yearMax: null,
        author: null,
        itemType: null,
        status: null,
      },
      count: 0,
      createdAt: now,
      updatedAt: now,
    };
    item.count = this.searchUnified({
      workspaceId: input.workspaceId,
      rawQuery: item.query,
      scopes: item.scopes,
      filters: item.filters,
      limit: 1,
      offset: 0,
    }).totalCount;
    this.savedSearches.push(item);
    return item;
  }

  updateSavedSearch(input: UpdateSavedSearchInput): SavedSearch {
    const item = this.savedSearches.find((s) => s.id === input.id);
    if (!item) throw new Error('Saved search not found');
    if (input.name !== null && input.name !== undefined) item.name = input.name;
    if (input.query !== null && input.query !== undefined) item.query = input.query;
    if (input.scopes) item.scopes = input.scopes;
    if (input.filters) item.filters = input.filters;
    item.updatedAt = new Date().toISOString();
    return item;
  }

  deleteSavedSearch(_workspaceId: string, id: string): void {
    this.savedSearches = this.savedSearches.filter((s) => s.id !== id);
  }

  listRecentSearches(workspaceId: string, limit = 15): RecentSearch[] {
    return this.recentSearches.filter((s) => s.workspaceId === workspaceId).slice(0, limit);
  }

  recordRecentSearch(
    workspaceId: string,
    query: string,
    scopes?: SearchScope[],
    filters?: SearchFilters,
  ): RecentSearch {
    this.recentSearches = this.recentSearches.filter(
      (s) => !(s.workspaceId === workspaceId && s.query === query),
    );
    const item: RecentSearch = {
      id: `rec-${Date.now()}`,
      workspaceId,
      query,
      scopes: scopes || ['library', 'pdf_text', 'highlight', 'note', 'page'],
      filters: filters || {
        collectionId: null,
        tag: null,
        yearMin: null,
        yearMax: null,
        author: null,
        itemType: null,
        status: null,
      },
      usedAt: new Date().toISOString(),
    };
    this.recentSearches.unshift(item);
    return item;
  }

  clearRecentSearches(workspaceId: string): void {
    this.recentSearches = this.recentSearches.filter((s) => s.workspaceId !== workspaceId);
  }

  checkSearchIntegrity(_workspaceId: string): SearchIntegrityReport {
    return {
      ok: true,
      referenceCount: BigInt(this.items.length),
      pdfPageCount: BigInt(1),
      annotationCount: BigInt(1),
      noteCount: BigInt(1),
      pageCount: BigInt(this.pages.length),
      errors: [],
      semanticChunkCount: this.semanticAvailable ? 1240 : null,
    };
  }

  rebuildSearchIndex(workspaceId: string): RebuildIndexReport {
    const job = this.enqueuePdfJob(workspaceId, 'embed_rebuild', 'all', 5, '{}');
    return {
      ok: true,
      referencesIndexed: BigInt(this.items.length),
      pdfPagesIndexed: BigInt(1),
      annotationsIndexed: BigInt(1),
      notesIndexed: BigInt(1),
      pagesIndexed: BigInt(this.pages.length),
      elapsedMs: 3.2,
      semanticJobId: job.id,
    };
  }

  backgroundPaused = false;
  backgroundNoticeSeen = false;
  ocrStatus: OcrStatus = { waiting: 0, running: 0, done: 0 };
  semanticAvailable = true;

  getBackgroundWorkStatus(): BackgroundWorkStatus {
    return {
      paused: this.backgroundPaused,
      queued: this.bgJobs.filter((j) => j.status === 'queued').length,
      running: this.bgJobs.filter((j) => j.status === 'running').length,
      failed: this.bgJobs.filter((j) => j.status === 'failed').length,
      noticeSeen: this.backgroundNoticeSeen,
      ocr: this.ocrStatus,
    };
  }

  setBackgroundWorkPaused(paused: boolean): BackgroundWorkStatus {
    this.backgroundPaused = paused;
    return this.getBackgroundWorkStatus();
  }

  getSearchIndexStatus(): SearchIndexStatus {
    const rebuild =
      this.bgJobs.find(
        (j) => j.jobType === 'embed_rebuild' && (j.status === 'queued' || j.status === 'running'),
      ) ?? null;
    return {
      semantic: {
        available: this.semanticAvailable,
        checking: false,
        message: this.semanticAvailable
          ? null
          : 'Search by meaning is not available. Reinstall Notebarn to repair it.',
        modelName: 'BAAI/bge-small-en-v1.5',
        chunkCount: this.semanticAvailable ? 1240 : 0,
        sourceCount: this.semanticAvailable ? 86 : 0,
        lastUpdated: this.semanticAvailable ? '2026-12-01T10:30:00.000Z' : null,
      },
      worker: this.getBackgroundWorkStatus(),
      rebuildJob: rebuild,
    };
  }

  connectorPort = 23120;
  connectorPaired = false;

  getConnectorStatus(): ConnectorStatus {
    return {
      isRunning: true,
      port: this.connectorPort,
      isPaired: this.connectorPaired,
    };
  }

  generateConnectorToken(): string {
    this.connectorPaired = true;
    return 'nb_test_token_8f3a9b2c1d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0';
  }

  revokeConnectorToken(): void {
    this.connectorPaired = false;
  }

  duplicateDismissals: DuplicateDismissal[] = [];
  mergeLogs: MergeLogEntry[] = [];

  toSummary(it: ItemDetail): ItemSummary {
    const creatorsSummary = it.creators
      .map((c) => c.literalName || `${c.firstName || ''} ${c.lastName || ''}`.trim())
      .filter(Boolean)
      .join(', ');
    return {
      id: it.reference.id,
      workspaceId: it.reference.workspaceId,
      itemType: it.reference.itemType,
      title: it.reference.title,
      creatorsSummary,
      date: it.reference.date,
      publicationTitle: it.reference.publicationTitle,
      citationKey: it.reference.citationKey,
      doi: it.reference.doi,
      status: it.reference.status || 'to_read',
      tags: it.tags.map((t) => t.name),
      collectionIds: it.collections.map((c) => c.id),
      attachmentsCount: BigInt(it.attachments.length),
      createdAt: it.reference.createdAt,
      updatedAt: it.reference.updatedAt,
    };
  }

  detectDuplicates(workspaceId: string, minConfidence = 0.7): DuplicateGroup[] {
    const active = this.items.filter(
      (it) => it.reference.workspaceId === workspaceId && !it.reference.deletedAt,
    );
    const groups: DuplicateGroup[] = [];
    const dismissals = new Set(
      this.duplicateDismissals
        .filter((d) => d.workspaceId === workspaceId)
        .map((d) =>
          d.referenceAId < d.referenceBId
            ? `${d.referenceAId}:${d.referenceBId}`
            : `${d.referenceBId}:${d.referenceAId}`,
        ),
    );

    // 1. Identifiers match
    const idMap = new Map<string, string[]>();
    for (const it of active) {
      for (const ident of it.identifiers) {
        if (!ident.normalizedValue) continue;
        const key = `${ident.identifierType}:${ident.normalizedValue}`;
        const arr = idMap.get(key) || [];
        arr.push(it.reference.id);
        idMap.set(key, arr);
      }
      if (it.reference.doi) {
        const key = `doi:${it.reference.doi.toLowerCase().trim()}`;
        const arr = idMap.get(key) || [];
        if (!arr.includes(it.reference.id)) arr.push(it.reference.id);
        idMap.set(key, arr);
      }
    }

    const seenPairs = new Set<string>();
    for (const [key, refIds] of idMap.entries()) {
      if (refIds.length >= 2) {
        for (let i = 0; i < refIds.length; i++) {
          for (let j = i + 1; j < refIds.length; j++) {
            const a = refIds[i];
            const b = refIds[j];
            if (!a || !b) continue;
            const pairKey = a < b ? `${a}:${b}` : `${b}:${a}`;
            if (dismissals.has(pairKey) || seenPairs.has(pairKey)) continue;
            seenPairs.add(pairKey);
            const sumA = this.toSummary(this.getItem(a));
            const sumB = this.toSummary(this.getItem(b));
            groups.push({
              id: `dup-${pairKey}`,
              items: [sumA, sumB],
              confidence: 1.0,
              matchType: 'identifier',
              matchDetails: `Shared ${key.toUpperCase()}`,
            });
          }
        }
      }
    }

    // 2. Title + Author + Year matching
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        if (!a || !b) continue;
        const pairKey =
          a.reference.id < b.reference.id
            ? `${a.reference.id}:${b.reference.id}`
            : `${b.reference.id}:${a.reference.id}`;
        if (dismissals.has(pairKey) || seenPairs.has(pairKey)) continue;

        const normA = (a.reference.title || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const normB = (b.reference.title || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!normA || !normB) continue;

        if (normA === normB) {
          seenPairs.add(pairKey);
          groups.push({
            id: `dup-${pairKey}`,
            items: [this.toSummary(a), this.toSummary(b)],
            confidence: 0.95,
            matchType: 'title_author_year',
            matchDetails: 'Identical title',
          });
        }
      }
    }

    return groups.filter((g) => g.confidence >= minConfidence);
  }

  dismissDuplicate(input: DismissDuplicateInput): void {
    // biome-ignore lint/complexity/useMathMinMax: comparison of string IDs
    const a = input.referenceAId < input.referenceBId ? input.referenceAId : input.referenceBId;
    // biome-ignore lint/complexity/useMathMinMax: comparison of string IDs
    const b = input.referenceAId < input.referenceBId ? input.referenceBId : input.referenceAId;
    this.duplicateDismissals.push({
      id: `dismiss-${Date.now()}`,
      workspaceId: input.workspaceId,
      referenceAId: a,
      referenceBId: b,
      createdAt: new Date().toISOString(),
      hlc: `${Date.now()}:0`,
    });
  }

  listDuplicateDismissals(workspaceId: string): DuplicateDismissal[] {
    return this.duplicateDismissals.filter((d) => d.workspaceId === workspaceId);
  }

  mergeReferences(input: MergeReferencesInput): MergeResult {
    const primary = this.items.find((it) => it.reference.id === input.primaryReferenceId);
    const secondary = this.items.find((it) => it.reference.id === input.secondaryReferenceId);
    if (!primary || !secondary) throw new Error('References not found');

    const logId = `merge-${Date.now()}`;
    const now = new Date().toISOString();
    const hlc = `${Date.now()}:0`;

    const snapshot = structuredClone(secondary);
    this.mergeLogs.push({
      id: logId,
      workspaceId: input.workspaceId,
      primaryReferenceId: input.primaryReferenceId,
      mergedReferenceId: input.secondaryReferenceId,
      mergedSnapshotJson: JSON.stringify(snapshot),
      fieldChoicesJson: JSON.stringify(input.fieldChoices),
      mergedAt: now,
      hlc,
    });

    // Re-parent attachments, notes, collections, tags
    for (const att of secondary.attachments) {
      att.referenceId = primary.reference.id;
      if (!primary.attachments.some((x) => x.id === att.id)) {
        primary.attachments.push(att);
      }
    }
    for (const n of secondary.notes) {
      n.referenceId = primary.reference.id;
      if (!primary.notes.some((x) => x.id === n.id)) {
        primary.notes.push(n);
      }
    }
    for (const t of secondary.tags) {
      if (!primary.tags.some((x) => x.id === t.id)) {
        primary.tags.push(t);
      }
    }
    for (const c of secondary.collections) {
      if (!primary.collections.some((x) => x.id === c.id)) {
        primary.collections.push(c);
      }
    }

    // Apply field choices
    const fc = input.fieldChoices;
    if (fc.title) primary.reference.title = fc.title;
    if (fc.itemType) primary.reference.itemType = fc.itemType;
    if (fc.abstractText) primary.reference.abstractText = fc.abstractText;
    if (fc.publicationTitle) primary.reference.publicationTitle = fc.publicationTitle;
    if (fc.date) primary.reference.date = fc.date;
    if (fc.doi) primary.reference.doi = fc.doi;
    if (fc.isbn) primary.reference.isbn = fc.isbn;
    if (fc.arxivId) primary.reference.arxivId = fc.arxivId;
    if (fc.pmid) primary.reference.pmid = fc.pmid;
    if (fc.url) primary.reference.url = fc.url;
    primary.reference.updatedAt = now;

    // Soft delete secondary
    secondary.reference.deletedAt = now;

    return {
      mergeLogId: logId,
      primaryItem: structuredClone(primary),
    };
  }

  undoMerge(workspaceId: string, mergeLogId: string): ItemDetail {
    const idx = this.mergeLogs.findIndex(
      (m) => m.id === mergeLogId && m.workspaceId === workspaceId,
    );
    if (idx === -1) throw new Error('Merge log not found');
    const log = this.mergeLogs[idx];
    if (!log) throw new Error('Merge log not found');
    this.mergeLogs.splice(idx, 1);

    const secondarySnapshot: ItemDetail = JSON.parse(log.mergedSnapshotJson);
    const primary = this.items.find((it) => it.reference.id === log.primaryReferenceId);
    const secondary = this.items.find((it) => it.reference.id === log.mergedReferenceId);

    if (secondary) {
      secondary.reference.deletedAt = null;
    }
    if (primary) {
      primary.attachments = primary.attachments.filter(
        (a) => !secondarySnapshot.attachments.some((sa) => sa.id === a.id),
      );
      primary.notes = primary.notes.filter(
        (n) => !secondarySnapshot.notes.some((sn) => sn.id === n.id),
      );
      return structuredClone(primary);
    }
    return structuredClone(secondarySnapshot);
  }

  listMergeLogs(workspaceId: string): MergeLogEntry[] {
    return this.mergeLogs.filter((m) => m.workspaceId === workspaceId);
  }
}

// Single store instance across all module evaluations in the browser
const globalObj =
  typeof window !== 'undefined'
    ? (window as unknown as {
        __notebarn_mock_store__?: BrowserMockStore;
        __notebarn_ipc?: unknown;
      })
    : (globalThis as unknown as {
        __notebarn_mock_store__?: BrowserMockStore;
        __notebarn_ipc?: unknown;
      });
if (!globalObj.__notebarn_mock_store__) {
  globalObj.__notebarn_mock_store__ = new BrowserMockStore();
}
const mockStore: BrowserMockStore = globalObj.__notebarn_mock_store__;

const mockRetraction = createMockRetraction({
  workspaceId: MOCK_WORKSPACE_ID,
  references: (workspaceId) =>
    mockStore.listItems(workspaceId).map((i) => ({ id: i.id, title: i.title, doi: i.doi })),
  reference: (id) => {
    try {
      const r = mockStore.getItem(id).reference;
      return { id: r.id, workspaceId: r.workspaceId, title: r.title, doi: r.doi };
    } catch {
      return null;
    }
  },
  citingPages: (referenceId) =>
    mockStore
      .getBacklinks(referenceId, 'reference')
      .filter((b) => b.linkType === 'citation' && b.sourceType === 'page')
      .map((b) => ({ id: b.sourceId, title: b.sourceTitle })),
});

const mockDiscovery = createMockDiscovery({
  library: (workspaceId) =>
    mockStore.listItems(workspaceId).map((i) => ({ id: i.id, title: i.title, doi: i.doi })),
  reference: (id) => {
    try {
      const r = mockStore.getItem(id).reference;
      return { id: r.id, title: r.title, doi: r.doi };
    } catch {
      return null;
    }
  },
  add: (workspaceId, work) => {
    const existing = mockStore
      .listItems(workspaceId)
      .find((i) => i.doi && work.doi && i.doi.toLowerCase() === work.doi);
    if (existing) return { id: existing.id, existed: true };
    const created = mockStore.createItem({
      workspaceId,
      itemType: 'journalArticle',
      title: work.title,
      abstractText: null,
      publicationTitle: work.venue ?? null,
      date: work.year ? String(work.year) : null,
      volume: null,
      issue: null,
      pages: null,
      publisher: null,
      language: null,
      doi: work.doi ?? null,
      isbn: null,
      arxivId: null,
      pmid: null,
      url: null,
      citationKey: null,
      extraFields: null,
      status: 'to_read',
      creators: null,
      collectionIds: null,
      tags: null,
    });
    return { id: created.reference.id, existed: false };
  },
});

const mockFollows = createMockFollows();

const mockSourceNotes = createMockSourceNotes({
  reference: (id) => {
    try {
      const r = mockStore.getItem(id).reference;
      return { id: r.id, title: r.title, itemType: r.itemType, venue: r.publicationTitle };
    } catch {
      return null;
    }
  },
  idForDoi: (doi) => mockStore.listItems(MOCK_WORKSPACE_ID).find((i) => i.doi === doi)?.id ?? null,
  otherWithTitle: (id, title) =>
    mockStore
      .listItems(MOCK_WORKSPACE_ID)
      .find((i) => i.id !== id && i.title.toLowerCase() === title.toLowerCase()) ?? null,
});

const mockCitations = createCitationMock();
const mockManuscript = createManuscriptMock();

const mockChecklist = createMockChecklist({
  reference: (workspaceId, id) => {
    try {
      const { reference: r, creators } = mockStore.getItem(id);
      if (r.workspaceId !== workspaceId) return null;
      const verification = mockIntegrity.get(id);
      return {
        id: r.id,
        workId: r.id,
        checkState: !verification
          ? 'unchecked'
          : verification.status === 'verified'
            ? 'verified'
            : verification.status === 'could_not_check' || verification.outOfDate
              ? 'unchecked'
              : verification.dismissed
                ? 'accepted'
                : verification.status === 'details_differ'
                  ? 'altered'
                  : 'not_found',
        retracted: mockRetraction.noticeOf(id) === 'retraction',
        itemType: r.itemType,
        title: r.title,
        creators: creators
          .filter((c) => c.creatorType === 'author' || c.creatorType === 'editor')
          .map((c) => ({ family: c.lastName, given: c.firstName, literal: c.literalName })),
        publicationTitle: r.publicationTitle,
        date: r.date,
        volume: r.volume,
        issue: r.issue,
        pages: r.pages,
        publisher: r.publisher,
        doi: r.doi,
        url: r.url,
        arxivId: r.arxivId,
      };
    } catch {
      return null;
    }
  },
  collection: (workspaceId, id) => {
    if (!mockStore.listCollections(workspaceId).some((c) => c.id === id)) return null;
    return mockStore
      .listItems(workspaceId)
      .filter((item) => mockStore.getItem(item.id).collections.some((c) => c.id === id))
      .map((item) => ({ id: item.id, title: item.title }));
  },
});

const mockIntegrity = createMockIntegrity({
  reference: (id) => {
    try {
      const item = mockStore.getItem(id);
      const r = item.reference;
      const first = item.creators.find((c) => c.creatorType === 'author');
      return {
        id: r.id,
        workspaceId: r.workspaceId,
        title: r.title,
        itemType: r.itemType,
        year: r.date ? (r.date.match(/\d{4}/)?.[0] ?? null) : null,
        venue: r.publicationTitle,
        doi: r.doi,
        volume: r.volume,
        issue: r.issue,
        pages: r.pages,
        extraFields: r.extraFields,
        firstAuthor: first ? (first.literalName ?? first.lastName) : null,
      };
    } catch {
      return null;
    }
  },
  setReference: (id, patch) => {
    mockStore.updateItem(id, {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.year !== undefined ? { date: patch.year } : {}),
      ...(patch.venue !== undefined ? { publicationTitle: patch.venue } : {}),
      ...(patch.doi !== undefined ? { doi: patch.doi } : {}),
      ...(patch.extraFields !== undefined ? { extraFields: patch.extraFields } : {}),
    });
  },
});

/** What the browser mock of the matrix fill reads and writes of the mock database. */
function matrixHost(): MatrixHost {
  const databases = mockStore.databases;
  return {
    properties: (databaseId) => databases.listProperties(databaseId),
    rows: (databaseId) =>
      databases
        .queryRows(databaseId, { sorts: [], aggregates: [], limit: 1000 })
        .rows.map((row) => ({
          id: row.id,
          values: JSON.parse(row.valuesJson) as Record<string, unknown>,
        })),
    setValue: (rowId, propertyId, value) => {
      databases.updateRow(rowId, { values: { [propertyId]: value } });
    },
  };
}

/** What the browser mock of find and collect reads and writes of the mock database and library. */
function collectHost(): CollectHost {
  const databases = mockStore.databases;
  return {
    createTable: (workspaceId, name) => {
      const database = databases.createDatabase({ workspaceId, name });
      const columns: Record<string, string> = {};
      const title = databases.listProperties(database.id).find((p) => p.propertyType === 'title');
      if (title) {
        databases.updateProperty(title.id, { name: 'Title' });
        columns.Title = title.id;
      }
      const wanted: [string, string][] = [
        ['Authors', 'text'],
        ['Year', 'number'],
        ['Venue', 'text'],
        ['DOI', 'text'],
        ['Source', 'text'],
        ['Why suggested', 'text'],
        ['Status', 'text'],
        ['In library', 'checkbox'],
      ];
      for (const [propertyName, propertyType] of wanted) {
        columns[propertyName] = databases.createProperty({
          databaseId: database.id,
          name: propertyName,
          propertyType,
        }).id;
      }
      return { databaseId: database.id, columns };
    },
    addRow: (databaseId, values) => databases.createRow({ databaseId, values }).id,
    rows: (databaseId) =>
      databases
        .queryRows(databaseId, { sorts: [], aggregates: [], limit: 1000 })
        .rows.map((row) => ({
          id: row.id,
          values: JSON.parse(row.valuesJson) as Record<string, unknown>,
        })),
    setRow: (rowId, values) => {
      databases.updateRow(rowId, { values });
    },
    library: (workspaceId) =>
      mockStore.listItems(workspaceId).map((i) => ({ id: i.id, title: i.title, doi: i.doi })),
    addToLibrary: (workspaceId, candidate) =>
      mockStore.createItem({
        workspaceId,
        itemType: 'journalArticle',
        title: candidate.title,
        abstractText: null,
        publicationTitle: candidate.venue || null,
        date: candidate.year ? String(candidate.year) : null,
        volume: null,
        issue: null,
        pages: null,
        publisher: null,
        language: null,
        doi: candidate.doi,
        isbn: null,
        arxivId: null,
        pmid: null,
        url: null,
        citationKey: null,
        extraFields: null,
        status: null,
        creators: null,
        collectionIds: null,
        tags: null,
      }).reference.id,
  };
}

mockStudy.attach({ highlight: (id) => mockStore.studyHighlight(id) });

export const ipc = {
  // Study (prompt 6.7). Works on every plan, offline and with no account.
  async createStudyDeck(workspaceId: string, name: string): Promise<StudyDeck> {
    if (isTauriEnvironment()) {
      return invoke<StudyDeck>(IPC_COMMANDS.CREATE_STUDY_DECK, { workspaceId, name });
    }
    return mockStudy.createDeck(workspaceId, name);
  },

  async listStudyDecks(workspaceId: string, dueBefore: string): Promise<StudyDeck[]> {
    if (isTauriEnvironment()) {
      return invoke<StudyDeck[]>(IPC_COMMANDS.LIST_STUDY_DECKS, { workspaceId, dueBefore });
    }
    return mockStudy.listDecks(workspaceId, dueBefore);
  },

  async renameStudyDeck(deckId: string, name: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.RENAME_STUDY_DECK, { deckId, name });
    }
    mockStudy.renameDeck(deckId, name);
  },

  async deleteStudyDeck(deckId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_STUDY_DECK, { deckId });
    }
    mockStudy.deleteDeck(deckId);
  },

  async createStudyCard(
    workspaceId: string,
    deckId: string,
    front: string,
    back: string,
  ): Promise<StudyCard> {
    if (isTauriEnvironment()) {
      return invoke<StudyCard>(IPC_COMMANDS.CREATE_STUDY_CARD, {
        workspaceId,
        deckId,
        front,
        back,
      });
    }
    return mockStudy.createCard(workspaceId, deckId, front, back);
  },

  /** "Make a card": the person writes the question and the highlight's words are the answer. */
  async makeCardFromHighlight(
    workspaceId: string,
    annotationId: string,
    front: string,
    deckId: string | null,
  ): Promise<StudyCard> {
    if (isTauriEnvironment()) {
      return invoke<StudyCard>(IPC_COMMANDS.MAKE_CARD_FROM_HIGHLIGHT, {
        workspaceId,
        annotationId,
        front,
        deckId,
      });
    }
    return mockStudy.makeCardFromHighlight(workspaceId, annotationId, front, deckId);
  },

  async listStudyCards(deckId: string): Promise<StudyCard[]> {
    if (isTauriEnvironment()) {
      return invoke<StudyCard[]>(IPC_COMMANDS.LIST_STUDY_CARDS, { deckId });
    }
    return mockStudy.listCards(deckId);
  },

  async updateStudyCard(cardId: string, front: string, back: string): Promise<StudyCard> {
    if (isTauriEnvironment()) {
      return invoke<StudyCard>(IPC_COMMANDS.UPDATE_STUDY_CARD, { cardId, front, back });
    }
    return mockStudy.updateCard(cardId, front, back);
  },

  async setStudyCardState(cardId: string, state: CardState): Promise<StudyCard> {
    if (isTauriEnvironment()) {
      return invoke<StudyCard>(IPC_COMMANDS.SET_STUDY_CARD_STATE, { cardId, state });
    }
    return mockStudy.setCardState(cardId, state);
  },

  async deleteStudyCard(cardId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_STUDY_CARD, { cardId });
    }
    mockStudy.deleteCard(cardId);
  },

  async listDueStudyCards(
    workspaceId: string,
    dueBefore: string,
    deckId: string | null,
  ): Promise<DueCards> {
    if (isTauriEnvironment()) {
      return invoke<DueCards>(IPC_COMMANDS.LIST_DUE_STUDY_CARDS, {
        workspaceId,
        dueBefore,
        deckId,
      });
    }
    return mockStudy.listDue(workspaceId, dueBefore, deckId);
  },

  async reviewStudyCard(
    cardId: string,
    grade: number,
    answerGiven: string | null,
  ): Promise<ReviewResult> {
    if (isTauriEnvironment()) {
      return invoke<ReviewResult>(IPC_COMMANDS.REVIEW_STUDY_CARD, { cardId, grade, answerGiven });
    }
    return mockStudy.review(cardId, grade, answerGiven);
  },

  // ---- AI ----------------------------------------------------------------------------------

  /** Everything the AI tab shows. Reads the keychain and the library; sends nothing. */
  async getAiSettings(workspaceId: string): Promise<AiSettingsView> {
    if (isTauriEnvironment()) {
      return invoke<AiSettingsView>(IPC_COMMANDS.GET_AI_SETTINGS, { workspaceId });
    }
    return mockAi.getSettings(workspaceId);
  },

  /** "Use AI in Notebarn": off switches AI off completely. */
  async setAiAppEnabled(enabled: boolean): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SET_AI_APP_ENABLED, { enabled });
    }
    return mockAi.setAppEnabled(enabled);
  },

  async setWorkspaceAiSettings(
    workspaceId: string,
    patch: WorkspaceAiPatch,
  ): Promise<AiWorkspaceSettings> {
    if (isTauriEnvironment()) {
      return invoke<AiWorkspaceSettings>(IPC_COMMANDS.SET_WORKSPACE_AI_SETTINGS, {
        workspaceId,
        patch,
      });
    }
    return mockAi.setWorkspaceSettings(workspaceId, patch);
  },

  /** Saves the OpenAI key to the system's password manager. It is never returned. */
  async saveOpenAiKey(key: string): Promise<KeyStatus> {
    if (isTauriEnvironment()) {
      return invoke<KeyStatus>(IPC_COMMANDS.SAVE_OPENAI_KEY, { key });
    }
    return mockAi.saveKey(key);
  },

  async deleteOpenAiKey(): Promise<KeyStatus> {
    if (isTauriEnvironment()) {
      return invoke<KeyStatus>(IPC_COMMANDS.DELETE_OPENAI_KEY);
    }
    return mockAi.deleteKey();
  },

  /** Sends only the key to OpenAI, to list models. No content. */
  async testOpenAiKey(): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.TEST_OPENAI_KEY);
    }
    return mockAi.testKey();
  },

  /** Marks an item "No AI" or allows AI again. `name` is only used by the browser mock. */
  async setAiExclusion(
    workspaceId: string,
    entityType: EntityKind,
    entityId: string,
    flagged: boolean,
    name?: string,
  ): Promise<ExclusionState> {
    if (isTauriEnvironment()) {
      return invoke<ExclusionState>(IPC_COMMANDS.SET_AI_EXCLUSION, {
        workspaceId,
        entityType,
        entityId,
        flagged,
      });
    }
    return mockAi.setExclusion(workspaceId, entityType, entityId, flagged, name);
  },

  async listAiExclusions(workspaceId: string): Promise<ExclusionEntry[]> {
    if (isTauriEnvironment()) {
      return invoke<ExclusionEntry[]>(IPC_COMMANDS.LIST_AI_EXCLUSIONS, { workspaceId });
    }
    return mockAi.listExclusions();
  },

  /** Whether an item is marked No AI, or covered by a flag on something it sits inside. */
  async getAiExclusionState(entityType: EntityKind, entityId: string): Promise<ExclusionState> {
    if (isTauriEnvironment()) {
      return invoke<ExclusionState>(IPC_COMMANDS.GET_AI_EXCLUSION_STATE, {
        entityType,
        entityId,
      });
    }
    return mockAi.exclusionState(entityType, entityId);
  },

  /** A small request that shows AI end to end. Returns a preview to confirm, or the answer. */
  async runAiSample(
    workspaceId: string,
    words: string,
    sources: SourceRef[] = [],
    target: TargetRef | null = null,
  ): Promise<StartOutcome> {
    if (isTauriEnvironment()) {
      return invoke<StartOutcome>(IPC_COMMANDS.RUN_AI_SAMPLE, {
        workspaceId,
        words,
        sources,
        target,
      });
    }
    return mockAi.runSample(workspaceId, words, sources, target);
  },

  /** The person approved the preview: sends exactly what it showed. */
  async confirmAiPreview(previewId: string, dontAskAgain: boolean): Promise<AiResult> {
    if (isTauriEnvironment()) {
      return invoke<AiResult>(IPC_COMMANDS.CONFIRM_AI_PREVIEW, { previewId, dontAskAgain });
    }
    return mockAi.confirm(previewId, dontAskAgain);
  },

  async cancelAiPreview(previewId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.CANCEL_AI_PREVIEW, { previewId });
    }
    mockAiMatrix.cancelPreview(previewId);
    return mockAi.cancel(previewId);
  },

  /**
   * Ask your sources. Searches this computer first; the answer is ready, or a preview must be
   * approved before anything is sent. `threadId` continues a conversation in its own scope.
   */
  async askSources(
    workspaceId: string,
    scope: ChatScope,
    question: string,
    threadId: string | null = null,
  ): Promise<ChatOutcome> {
    if (isTauriEnvironment()) {
      return invoke<ChatOutcome>(IPC_COMMANDS.ASK_SOURCES, {
        workspaceId,
        threadId,
        scope,
        question,
      });
    }
    return mockAiChat.ask(workspaceId, scope, question, threadId);
  },

  /** The person approved the preview of a question: sends exactly what it showed. */
  async confirmAiChat(previewId: string, dontAskAgain: boolean): Promise<ChatOutcome> {
    if (isTauriEnvironment()) {
      return invoke<ChatOutcome>(IPC_COMMANDS.CONFIRM_AI_CHAT, { previewId, dontAskAgain });
    }
    return mockAiChat.confirm(previewId, dontAskAgain);
  },

  /**
   * A summary, the main claims, the methods or a glossary of one paper. A long paper is read in
   * parts: ask for part 0, then each next part, each with its own preview.
   */
  async runReadingHelp(
    workspaceId: string,
    attachmentId: string,
    task: ReadingTask,
    part = 0,
    firstPage: number | null = null,
    lastPage: number | null = null,
  ): Promise<ReadingOutcome> {
    if (isTauriEnvironment()) {
      return invoke<ReadingOutcome>(IPC_COMMANDS.RUN_READING_HELP, {
        workspaceId,
        attachmentId,
        task,
        part,
        firstPage,
        lastPage,
      });
    }
    return mockAiReading.run(workspaceId, attachmentId, task, part, firstPage, lastPage);
  },

  /** Explains a selection from the reader or the editor. The preview shows the text around it. */
  async explainSelection(
    workspaceId: string,
    source: ExplainSource,
    selection: string,
  ): Promise<ReadingOutcome> {
    if (isTauriEnvironment()) {
      return invoke<ReadingOutcome>(IPC_COMMANDS.EXPLAIN_SELECTION, {
        workspaceId,
        source,
        selection,
      });
    }
    return mockAiReading.explain(workspaceId, source, selection);
  },

  /** Reads the reference list at the end of a paper into entries (AI; the free route is
   * `findCitedReferences`). */
  async extractCitedReferences(workspaceId: string, attachmentId: string): Promise<ReadingOutcome> {
    if (isTauriEnvironment()) {
      return invoke<ReadingOutcome>(IPC_COMMANDS.EXTRACT_CITED_REFERENCES, {
        workspaceId,
        attachmentId,
      });
    }
    return mockAiReading.extract(workspaceId, attachmentId);
  },

  /** The person approved the preview of reading help: sends exactly what it showed. */
  async confirmReadingHelp(previewId: string, dontAskAgain: boolean): Promise<ReadingOutcome> {
    if (isTauriEnvironment()) {
      return invoke<ReadingOutcome>(IPC_COMMANDS.CONFIRM_READING_HELP, {
        previewId,
        dontAskAgain,
      });
    }
    return mockAiReading.confirm(previewId, dontAskAgain);
  },

  /**
   * Rewrites, shortens, changes the tone of, outlines or translates words from a page, as a
   * suggestion. The words carry a marker such as `⟦c1⟧` for each citation; `placeholders` lists
   * them. Nothing is applied: the person accepts or discards the suggestion.
   */
  async runWritingAction(
    workspaceId: string,
    pageId: string,
    action: WritingAction,
    option: string | null,
    scope: WritingScope,
    text: string,
    placeholders: string[],
  ): Promise<WritingOutcome> {
    if (isTauriEnvironment()) {
      return invoke<WritingOutcome>(IPC_COMMANDS.RUN_WRITING_ACTION, {
        workspaceId,
        pageId,
        action,
        option,
        scope,
        text,
        placeholders,
      });
    }
    return mockAiWriting.run(workspaceId, pageId, action, option, scope, text, placeholders);
  },

  /** The person approved the preview of a writing action: sends exactly what it showed. */
  async confirmWritingAction(previewId: string, dontAskAgain: boolean): Promise<WritingOutcome> {
    if (isTauriEnvironment()) {
      return invoke<WritingOutcome>(IPC_COMMANDS.CONFIRM_WRITING_ACTION, {
        previewId,
        dontAskAgain,
      });
    }
    return mockAiWriting.confirm(previewId, dontAskAgain);
  },

  /**
   * Asks the AI for flashcards or quiz questions from highlights or a paper's pages. They are saved
   * as drafts the person checks first. Needs a plan; hand-made cards never do.
   */
  async generateStudyCards(
    workspaceId: string,
    deckId: string,
    source: StudySource,
    format: StudyFormat,
    count: number,
  ): Promise<GenerateOutcome> {
    if (isTauriEnvironment()) {
      return invoke<GenerateOutcome>(IPC_COMMANDS.GENERATE_STUDY_CARDS, {
        workspaceId,
        deckId,
        source,
        format,
        count,
      });
    }
    return mockAiStudy.generate(workspaceId, deckId, source, format, count, {
      highlight: (id) => mockStore.studyHighlight(id),
      paperPages: (referenceId) => mockStore.studyPaperPages(referenceId),
    });
  },

  /** The person approved the preview of a card generation: sends exactly what it showed. */
  async confirmStudyGeneration(previewId: string, dontAskAgain: boolean): Promise<GenerateOutcome> {
    if (isTauriEnvironment()) {
      return invoke<GenerateOutcome>(IPC_COMMANDS.CONFIRM_STUDY_GENERATION, {
        previewId,
        dontAskAgain,
      });
    }
    return mockAiStudy.confirm(previewId, dontAskAgain);
  },

  // Find and collect (prompt 6.8). The AI part needs a plan; adding to the library does not.

  /**
   * Starts a run that searches OpenAlex and proposes papers in a table. With nothing sent yet it
   * returns one preview for the whole run; approve it with `confirmCollectRun`. A workspace that
   * chose "Don't ask again" starts the run straight away. Nothing is added to the library.
   */
  async startCollectRun(
    workspaceId: string,
    prompt: string,
    seedReferenceIds: string[],
  ): Promise<CollectOutcome> {
    if (isTauriEnvironment()) {
      return invoke<CollectOutcome>(IPC_COMMANDS.START_COLLECT_RUN, {
        workspaceId,
        prompt,
        seedReferenceIds,
      });
    }
    return mockAiCollect.start(workspaceId, prompt, seedReferenceIds, collectHost());
  },

  /** The person approved the run's preview: starts the background run. */
  async confirmCollectRun(previewId: string, dontAskAgain: boolean): Promise<CollectStarted> {
    if (isTauriEnvironment()) {
      return invoke<CollectStarted>(IPC_COMMANDS.CONFIRM_COLLECT_RUN, { previewId, dontAskAgain });
    }
    return mockAiCollect.confirm(previewId, dontAskAgain);
  },

  /** How a run is going. Stop it with `cancelBackgroundJob`. */
  async getCollectStatus(runId: string): Promise<CollectStatus> {
    if (isTauriEnvironment()) {
      return invoke<CollectStatus>(IPC_COMMANDS.GET_COLLECT_STATUS, { runId });
    }
    return mockAiCollect.status(runId);
  },

  /** The runs of a workspace, newest first. */
  async listCollectRuns(workspaceId: string): Promise<CollectStatus[]> {
    if (isTauriEnvironment()) {
      return invoke<CollectStatus[]>(IPC_COMMANDS.LIST_COLLECT_RUNS, { workspaceId });
    }
    return mockAiCollect.list(workspaceId);
  },

  /** Adds the chosen candidates to the library. Not an AI action: no plan is needed. */
  async addCollectCandidates(
    workspaceId: string,
    databaseId: string,
    rowIds: string[],
  ): Promise<AddedCandidate[]> {
    const added = isTauriEnvironment()
      ? await invoke<AddedCandidate[]>(IPC_COMMANDS.ADD_COLLECT_CANDIDATES, {
          workspaceId,
          databaseId,
          rowIds,
        })
      : await mockAiCollect.add(workspaceId, databaseId, rowIds);
    notifyReferencesChanged();
    notifyDatabaseChanged(databaseId);
    return added;
  },

  /** Marks candidates "Dismissed". Nothing is deleted. */
  async dismissCollectCandidates(databaseId: string, rowIds: string[]): Promise<number> {
    const changed = isTauriEnvironment()
      ? await invoke<number>(IPC_COMMANDS.DISMISS_COLLECT_CANDIDATES, { databaseId, rowIds })
      : await mockAiCollect.dismiss(databaseId, rowIds);
    notifyDatabaseChanged(databaseId);
    return changed;
  },

  /** What a fill would do, worked out on this computer. Nothing is sent and no plan is needed. */
  async previewMatrixPlan(
    workspaceId: string,
    databaseId: string,
    propertyIds: string[],
    rowIds: string[] | null,
    replace: CellRef[],
  ): Promise<FillPlan> {
    if (isTauriEnvironment()) {
      return invoke<FillPlan>(IPC_COMMANDS.PREVIEW_MATRIX_PLAN, {
        workspaceId,
        databaseId,
        propertyIds,
        rowIds,
        replace,
      });
    }
    return mockAiMatrix.previewPlan(databaseId, propertyIds, rowIds, replace, matrixHost());
  },

  /**
   * Plans filling matrix columns from the papers' own pages. With nothing sent yet it returns the
   * plan and one preview for the whole batch; approve it with `confirmMatrixFill`. A workspace
   * that chose "Don't ask again" starts the background job straight away.
   */
  async planMatrixFill(
    workspaceId: string,
    databaseId: string,
    propertyIds: string[],
    rowIds: string[] | null,
    replace: CellRef[],
  ): Promise<FillOutcome> {
    if (isTauriEnvironment()) {
      return invoke<FillOutcome>(IPC_COMMANDS.PLAN_MATRIX_FILL, {
        workspaceId,
        databaseId,
        propertyIds,
        rowIds,
        replace,
      });
    }
    return mockAiMatrix.plan(workspaceId, databaseId, propertyIds, rowIds, replace, matrixHost());
  },

  /** The person approved the batch preview: starts the background job and returns its id. */
  async confirmMatrixFill(previewId: string, dontAskAgain: boolean): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.CONFIRM_MATRIX_FILL, { previewId, dontAskAgain });
    }
    return mockAiMatrix.confirm(previewId, dontAskAgain);
  },

  /** How a fill is going, paper by paper. Cancel it with `cancelBackgroundJob`. */
  async getMatrixFillStatus(jobId: string): Promise<FillStatus> {
    if (isTauriEnvironment()) {
      return invoke<FillStatus>(IPC_COMMANDS.GET_MATRIX_FILL_STATUS, { jobId });
    }
    return mockAiMatrix.status(jobId);
  },

  /** Where each AI-filled cell of a matrix was read from. */
  async listCellProvenance(databaseId: string): Promise<CellProvenance[]> {
    if (isTauriEnvironment()) {
      return invoke<CellProvenance[]>(IPC_COMMANDS.LIST_CELL_PROVENANCE, { databaseId });
    }
    return mockAiMatrix.list(databaseId, matrixHost());
  },

  /** Confirms a cell, or takes the confirmation back. */
  async setCellProvenanceState(id: string, state: ProvenanceState): Promise<CellProvenance> {
    if (isTauriEnvironment()) {
      return invoke<CellProvenance>(IPC_COMMANDS.SET_CELL_PROVENANCE_STATE, { id, state });
    }
    return mockAiMatrix.setState(id, state);
  },

  /** Confirms every AI-filled cell of a row that still holds the AI's value. */
  async confirmRowProvenance(databaseId: string, rowId: string): Promise<CellProvenance[]> {
    if (isTauriEnvironment()) {
      return invoke<CellProvenance[]>(IPC_COMMANDS.CONFIRM_ROW_PROVENANCE, { rowId });
    }
    return mockAiMatrix.confirmRow(rowId, matrixHost(), databaseId);
  },

  /** Takes an AI fill back. Returns what the cell holds now, or null when it was left alone. */
  async undoAiFill(databaseId: string, id: string): Promise<{ restored: unknown } | null> {
    const result = isTauriEnvironment()
      ? await invoke<unknown>(IPC_COMMANDS.UNDO_AI_FILL, { id })
      : await mockAiMatrix.undoFill(id, matrixHost(), databaseId);
    notifyDatabaseChanged(databaseId);
    return result === undefined ? null : { restored: result };
  },

  /**
   * What discovery would ask, and what it costs, before anything is sent. A pure calculation on
   * this computer: no request is made.
   */
  async discoveryPlan(kind: DiscoveryPlanKind, items: number): Promise<DiscoveryPlan> {
    if (isTauriEnvironment()) {
      return invoke<DiscoveryPlan>(IPC_COMMANDS.DISCOVERY_PLAN, { kind, items });
    }
    return mockDiscovery.plan(kind, items);
  },

  /** One list of the explorer, asked for when the person opens it or presses Refresh. */
  async discoveryExplore(
    workspaceId: string,
    target: DiscoveryTarget,
    section: DiscoverySection,
    options: { page?: number; sort?: DiscoveryCitedBySort; refresh?: boolean } = {},
  ): Promise<DiscoveryAnswer> {
    if (isTauriEnvironment()) {
      return invoke<DiscoveryAnswer>(IPC_COMMANDS.DISCOVERY_EXPLORE, {
        workspaceId,
        target,
        section,
        page: options.page,
        sort: options.sort,
        refresh: options.refresh,
      });
    }
    return mockDiscovery.explore(
      workspaceId,
      target,
      section,
      options.page,
      options.sort,
      options.refresh,
    );
  },

  /** Adds a discovered work to the library and writes how it relates to the paper it came from. */
  async discoveryAddWork(
    workspaceId: string,
    seedReferenceId: string | null,
    direction: DiscoveryDirection,
    work: DiscoveryWork,
  ): Promise<AddCitedResult> {
    if (isTauriEnvironment()) {
      return invoke<AddCitedResult>(IPC_COMMANDS.DISCOVERY_ADD_WORK, {
        workspaceId,
        seedReferenceId,
        direction,
        work,
      });
    }
    return mockDiscovery.addWork(workspaceId, seedReferenceId, direction, work);
  },

  /** "Find related to these": works connected to the most of up to 30 chosen papers. */
  async discoveryFindRelated(
    workspaceId: string,
    referenceIds: string[],
    refresh = false,
  ): Promise<SeedExpansion> {
    if (isTauriEnvironment()) {
      return invoke<SeedExpansion>(IPC_COMMANDS.DISCOVERY_FIND_RELATED, {
        workspaceId,
        referenceIds,
        refresh,
      });
    }
    return mockDiscovery.findRelated(workspaceId, referenceIds, refresh);
  },

  async discoveryDismissCandidate(workspaceId: string, openalexId: string): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.DISCOVERY_DISMISS_CANDIDATE, { workspaceId, openalexId });
    }
    return mockDiscovery.dismiss(workspaceId, openalexId);
  },

  async discoveryUndoDismiss(dismissalId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DISCOVERY_UNDO_DISMISS, { dismissalId });
    }
    mockDiscovery.undoDismiss(dismissalId);
  },

  /** Queues "Missing from my library" after the person confirmed the plan. */
  async discoveryStartMissing(
    workspaceId: string,
    collectionId: string | null,
    threshold?: number,
  ): Promise<BackgroundJob> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundJob>(IPC_COMMANDS.DISCOVERY_START_MISSING, {
        workspaceId,
        collectionId,
        threshold,
      });
    }
    const id = mockDiscovery.startMissing(workspaceId, collectionId, threshold);
    return mockStore.enqueuePdfJob(workspaceId, 'discover_missing', id, 0, '{}');
  },

  /** The last "Missing from my library" report with its date. No request is made. */
  async discoveryMissingReport(
    workspaceId: string,
    collectionId: string | null,
  ): Promise<MissingReport | null> {
    if (isTauriEnvironment()) {
      return invoke<MissingReport | null>(IPC_COMMANDS.DISCOVERY_MISSING_REPORT, {
        workspaceId,
        collectionId,
      });
    }
    return mockDiscovery.missingReport();
  },

  async followCreate(input: NewFollow): Promise<Follow> {
    if (isTauriEnvironment()) return invoke<Follow>(IPC_COMMANDS.FOLLOW_CREATE, { input });
    return mockFollows.create(input);
  },

  async followList(workspaceId: string): Promise<Follow[]> {
    if (isTauriEnvironment()) return invoke<Follow[]>(IPC_COMMANDS.FOLLOW_LIST, { workspaceId });
    return mockFollows.list(workspaceId);
  },

  async followSetEnabled(id: string, enabled: boolean): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.FOLLOW_SET_ENABLED, { id, enabled });
    }
    mockFollows.setEnabled(id, enabled);
  },

  /** Deletes a follow and its unsaved items. Returns how many items went with it. */
  async followDelete(id: string): Promise<number> {
    if (isTauriEnvironment()) return invoke<number>(IPC_COMMANDS.FOLLOW_DELETE, { id });
    return mockFollows.remove(id);
  },

  async followScheduleGet(): Promise<FollowSchedule> {
    if (isTauriEnvironment()) return invoke<FollowSchedule>(IPC_COMMANDS.FOLLOW_SCHEDULE_GET);
    return mockFollows.getSchedule();
  },

  /** Turns "Check my follows while Notebarn is open" on or off, and records the offer as answered. */
  async followScheduleSet(
    enabled: boolean,
    systemNotifications?: boolean,
  ): Promise<FollowSchedule> {
    if (isTauriEnvironment()) {
      return invoke<FollowSchedule>(IPC_COMMANDS.FOLLOW_SCHEDULE_SET, {
        enabled,
        systemNotifications,
      });
    }
    return mockFollows.setSchedule(enabled, systemNotifications);
  },

  /** "Check now": a person's action, whatever the switch and the schedule say. */
  async followCheckNow(workspaceId: string, followId?: string | null): Promise<FollowRunSummary> {
    if (isTauriEnvironment()) {
      return invoke<FollowRunSummary>(IPC_COMMANDS.FOLLOW_CHECK_NOW, {
        workspaceId,
        followId: followId ?? null,
      });
    }
    return mockFollows.checkNow(workspaceId, followId);
  },

  /** What the follows found. Read from this computer: it works offline. */
  async feedList(workspaceId: string, filter?: FeedFilter): Promise<FeedItem[]> {
    if (isTauriEnvironment()) {
      return invoke<FeedItem[]>(IPC_COMMANDS.FEED_LIST, { workspaceId, filter });
    }
    return mockFollows.feed(workspaceId, filter);
  },

  async feedNewCount(workspaceId: string): Promise<number> {
    if (isTauriEnvironment()) return invoke<number>(IPC_COMMANDS.FEED_NEW_COUNT, { workspaceId });
    return mockFollows.newCount(workspaceId);
  },

  async feedSetState(itemId: string, state: FeedItemState): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.FEED_SET_STATE, { itemId, state });
    }
    mockFollows.setState(itemId, state);
  },

  async feedMarkAllSeen(workspaceId: string): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.FEED_MARK_ALL_SEEN, { workspaceId });
    }
    return mockFollows.markAllSeen(workspaceId);
  },

  /** Authors OpenAlex lists for a name. One search request; the dialog says so first. */
  async followSearchAuthors(name: string): Promise<AuthorChoice[]> {
    if (isTauriEnvironment()) {
      return invoke<AuthorChoice[]>(IPC_COMMANDS.FOLLOW_SEARCH_AUTHORS, { name });
    }
    return mockFollows.searchAuthors(name);
  },

  async followSearchTopics(words: string): Promise<TopicChoice[]> {
    if (isTauriEnvironment()) {
      return invoke<TopicChoice[]>(IPC_COMMANDS.FOLLOW_SEARCH_TOPICS, { words });
    }
    return mockFollows.searchTopics(words);
  },

  /** OpenAlex's id for a paper of the library: one request at most, a saved answer if there is one. */
  async followResolvePaper(referenceId: string): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.FOLLOW_RESOLVE_PAPER, { referenceId });
    }
    return mockFollows.resolvePaper(referenceId);
  },

  /** The follows as the text of a small JSON file, for the screen to save. */
  async followsExport(workspaceId: string): Promise<string> {
    if (isTauriEnvironment()) return invoke<string>(IPC_COMMANDS.FOLLOWS_EXPORT, { workspaceId });
    return mockFollows.exportJson(workspaceId);
  },

  async followsImport(workspaceId: string, content: string): Promise<FollowImportResult> {
    if (isTauriEnvironment()) {
      return invoke<FollowImportResult>(IPC_COMMANDS.FOLLOWS_IMPORT, { workspaceId, content });
    }
    return mockFollows.importJson(workspaceId, content);
  },

  /** What a paper cites that the library does not have, from OpenAlex. Free: no plan, no AI. */
  async findCitedReferences(referenceId: string): Promise<CitedLookup> {
    if (isTauriEnvironment()) {
      return invoke<CitedLookup>(IPC_COMMANDS.FIND_CITED_REFERENCES, { referenceId });
    }
    return mockAiReading.findCited(referenceId);
  },

  /** Compares entries read from a paper's own list with the library. Local: no request. */
  async compareListedReferences(
    workspaceId: string,
    entries: ListedReference[],
  ): Promise<CitedLookup> {
    if (isTauriEnvironment()) {
      return invoke<CitedLookup>(IPC_COMMANDS.COMPARE_LISTED_REFERENCES, {
        workspaceId,
        entries,
      });
    }
    return mockAiReading.compareListed(entries);
  },

  /** Adds a cited work to the library, unless it is already there. */
  async addCitedReference(workspaceId: string, work: CitedWork): Promise<AddCitedResult> {
    if (isTauriEnvironment()) {
      return invoke<AddCitedResult>(IPC_COMMANDS.ADD_CITED_REFERENCE, { workspaceId, work });
    }
    return mockAiReading.addCited(work);
  },

  /** The conversations, newest first. Read from this computer; nothing is sent. */
  async listAiThreads(workspaceId: string): Promise<ThreadSummary[]> {
    if (isTauriEnvironment()) {
      return invoke<ThreadSummary[]>(IPC_COMMANDS.LIST_AI_THREADS, { workspaceId });
    }
    return mockAiChat.list(workspaceId);
  },

  async getAiThread(threadId: string): Promise<ChatThread> {
    if (isTauriEnvironment()) {
      return invoke<ChatThread>(IPC_COMMANDS.GET_AI_THREAD, { threadId });
    }
    return mockAiChat.get(threadId);
  },

  async renameAiThread(threadId: string, title: string): Promise<ThreadSummary> {
    if (isTauriEnvironment()) {
      return invoke<ThreadSummary>(IPC_COMMANDS.RENAME_AI_THREAD, { threadId, title });
    }
    return mockAiChat.rename(threadId, title);
  },

  async deleteAiThread(threadId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_AI_THREAD, { threadId });
    }
    return mockAiChat.remove(threadId);
  },

  /** Deletes every conversation in the workspace. Returns how many there were. */
  async deleteAllAiThreads(workspaceId: string): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.DELETE_ALL_AI_THREADS, { workspaceId });
    }
    return mockAiChat.removeAll(workspaceId);
  },

  /** The conversations that sent something now marked No AI. */
  async listFlaggedAiThreads(workspaceId: string): Promise<ThreadSummary[]> {
    if (isTauriEnvironment()) {
      return invoke<ThreadSummary[]>(IPC_COMMANDS.LIST_FLAGGED_AI_THREADS, { workspaceId });
    }
    return mockAiChat.listFlagged(workspaceId);
  },

  /** Deletes the conversations that sent something now marked No AI. Returns how many. */
  async deleteFlaggedAiThreads(workspaceId: string): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.DELETE_FLAGGED_AI_THREADS, { workspaceId });
    }
    return mockAiChat.removeFlagged(workspaceId);
  },

  async listWorkspaces(): Promise<Workspace[]> {
    if (isTauriEnvironment()) {
      return invoke<Workspace[]>(IPC_COMMANDS.LIST_WORKSPACES);
    }
    return mockStore.listWorkspaces();
  },

  async createWorkspace(input: CreateWorkspaceInput): Promise<Workspace> {
    if (isTauriEnvironment()) {
      return invoke<Workspace>(IPC_COMMANDS.CREATE_WORKSPACE, { input });
    }
    return mockStore.createWorkspace(input);
  },

  async getWorkspace(id: string): Promise<Workspace> {
    if (isTauriEnvironment()) {
      return invoke<Workspace>(IPC_COMMANDS.GET_WORKSPACE, { id });
    }
    const ws = mockStore.getWorkspace(id);
    if (!ws) throw new Error('Workspace not found');
    return ws;
  },

  async updateWorkspace(id: string, input: UpdateWorkspaceInput): Promise<Workspace> {
    if (isTauriEnvironment()) {
      return invoke<Workspace>(IPC_COMMANDS.UPDATE_WORKSPACE, { id, input });
    }
    return mockStore.updateWorkspace(id, input);
  },

  async deleteWorkspace(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_WORKSPACE, { id });
    }
    return mockStore.deleteWorkspace(id);
  },

  async listPages(workspaceId: string): Promise<Page[]> {
    if (isTauriEnvironment()) {
      return invoke<Page[]>(IPC_COMMANDS.LIST_PAGES, { workspaceId });
    }
    return mockStore.listPages(workspaceId);
  },

  async createPage(input: CreatePageInput): Promise<Page> {
    if (isTauriEnvironment()) {
      return invoke<Page>(IPC_COMMANDS.CREATE_PAGE, { input });
    }
    return mockStore.createPage(input);
  },

  async getPage(id: string): Promise<Page> {
    if (isTauriEnvironment()) {
      return invoke<Page>(IPC_COMMANDS.GET_PAGE, { id });
    }
    return mockStore.getPage(id);
  },

  async updatePage(id: string, input: UpdatePageInput): Promise<Page> {
    if (isTauriEnvironment()) {
      return invoke<Page>(IPC_COMMANDS.UPDATE_PAGE, { id, input });
    }
    return mockStore.updatePage(id, input);
  },

  async deletePage(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_PAGE, { id });
    }
    return mockStore.deletePage(id);
  },

  async restorePage(id: string): Promise<Page> {
    if (isTauriEnvironment()) {
      return invoke<Page>(IPC_COMMANDS.RESTORE_PAGE, { id });
    }
    return mockStore.restorePage(id);
  },

  async listTrash(workspaceId: string): Promise<Page[]> {
    if (isTauriEnvironment()) {
      return invoke<Page[]>(IPC_COMMANDS.LIST_TRASH, { workspaceId });
    }
    return mockStore.listTrash(workspaceId);
  },

  async deletePagePermanent(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_PAGE_PERMANENT, { id });
    }
    return mockStore.deletePagePermanent(id);
  },

  async savePageYjsUpdate(input: SavePageYjsUpdateInput): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SAVE_PAGE_YJS_UPDATE, { input });
    }
    return mockStore.savePageYjsUpdate(input);
  },

  async getPageYjsDoc(pageId: string): Promise<PageYjsDocResponse> {
    if (isTauriEnvironment()) {
      return invoke<PageYjsDocResponse>(IPC_COMMANDS.GET_PAGE_YJS_DOC, { pageId });
    }
    return mockStore.getPageYjsDoc(pageId);
  },

  async compactPageYjsUpdates(input: CompactPageYjsUpdatesInput): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.COMPACT_PAGE_YJS_UPDATES, { input });
    }
    return mockStore.compactPageYjsUpdates(input);
  },

  async createPageVersion(input: CreatePageVersionInput): Promise<PageVersion> {
    if (isTauriEnvironment()) {
      return invoke<PageVersion>(IPC_COMMANDS.CREATE_PAGE_VERSION, { input });
    }
    return mockStore.createPageVersion(input);
  },

  async listPageVersions(pageId: string): Promise<PageVersionSummary[]> {
    if (isTauriEnvironment()) {
      return invoke<PageVersionSummary[]>(IPC_COMMANDS.LIST_PAGE_VERSIONS, { pageId });
    }
    return mockStore.listPageVersions(pageId);
  },

  async getPageVersion(versionId: string): Promise<PageVersion> {
    if (isTauriEnvironment()) {
      return invoke<PageVersion>(IPC_COMMANDS.GET_PAGE_VERSION, { versionId });
    }
    return mockStore.getPageVersion(versionId);
  },

  async restorePageVersion(versionId: string): Promise<Page> {
    if (isTauriEnvironment()) {
      return invoke<Page>(IPC_COMMANDS.RESTORE_PAGE_VERSION, { versionId });
    }
    return mockStore.restorePageVersion(versionId);
  },

  async duplicatePage(pageId: string, targetParentPageId?: string | null): Promise<Page> {
    if (isTauriEnvironment()) {
      return invoke<Page>(IPC_COMMANDS.DUPLICATE_PAGE, { pageId, targetParentPageId });
    }
    return mockStore.duplicatePage(pageId, targetParentPageId);
  },

  async createPageFromTemplate(input: CreatePageFromTemplateInput): Promise<Page> {
    if (isTauriEnvironment()) {
      return invoke<Page>(IPC_COMMANDS.CREATE_PAGE_FROM_TEMPLATE, { input });
    }
    return mockStore.createPageFromTemplate(input);
  },

  /** Opens the system's file dialog. `null` when the person closes it without choosing. */
  async choosePath(purpose: PathPurpose): Promise<string | null> {
    if (isTauriEnvironment()) {
      return invoke<string | null>(IPC_COMMANDS.CHOOSE_PATH, { purpose });
    }
    // The browser build has no file system. Tests may say what the person "chose".
    const pick = (window as unknown as { __notebarnPick?: (p: PathPurpose) => string | null })
      .__notebarnPick;
    return pick ? pick(purpose) : `/mock/${purpose}`;
  },

  async openExternalLink(url: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.OPEN_EXTERNAL_LINK, { url });
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  async getAppInfo(): Promise<AppInfo> {
    if (isTauriEnvironment()) {
      return invoke<AppInfo>(IPC_COMMANDS.GET_APP_INFO);
    }
    return mockStore.getAppInfo();
  },

  async listBackups(): Promise<BackupInfo[]> {
    if (isTauriEnvironment()) {
      return invoke<BackupInfo[]>(IPC_COMMANDS.LIST_BACKUPS);
    }
    return mockStore.listBackups();
  },

  /** Bytes the backups folder takes, snapshots and file copies together. */
  async backupSpace(): Promise<number> {
    if (isTauriEnvironment()) return invoke<number>(IPC_COMMANDS.BACKUP_SPACE);
    return mockStore.backupSpace();
  },

  async backupNow(): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.BACKUP_NOW);
  },

  /** Restarts the app, which puts the backup back before opening the library. */
  async restoreFromBackup(backupFilename: string): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke<void>(IPC_COMMANDS.RESTORE_FROM_BACKUP, { backupFilename });
      return;
    }
    window.__notebarnRestored = backupFilename;
  },

  /** Why the library was not opened, or null when it was. The browser preview can pretend. */
  async recoveryStatus(): Promise<RecoveryReason | null> {
    if (isTauriEnvironment()) {
      return invoke<RecoveryReason | null>(IPC_COMMANDS.RECOVERY_STATUS);
    }
    return window.__notebarnRecovery ?? null;
  },

  async startNewLibrary(): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.START_NEW_LIBRARY);
  },

  /** What a restore did at this start, once. */
  async takeRestoreNotice(): Promise<RestoreNotice | null> {
    if (isTauriEnvironment()) {
      return invoke<RestoreNotice | null>(IPC_COMMANDS.TAKE_RESTORE_NOTICE);
    }
    return null;
  },

  // Updates (stage O7). Rust sends nothing unless update checks are on.
  async getUpdateStatus(): Promise<UpdateStatus> {
    if (isTauriEnvironment()) return invoke<UpdateStatus>(IPC_COMMANDS.GET_UPDATE_STATUS);
    return updateMock.status();
  },
  async setUpdateSettings(settings: UpdateSettings): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SET_UPDATE_SETTINGS, { settings });
    }
    updateMock.save(settings);
  },
  async checkForUpdate(): Promise<UpdateOffer | null> {
    if (isTauriEnvironment()) return invoke<UpdateOffer | null>(IPC_COMMANDS.CHECK_FOR_UPDATE);
    return updateMock.check();
  },
  async installUpdate(): Promise<void> {
    if (isTauriEnvironment()) return invoke<void>(IPC_COMMANDS.INSTALL_UPDATE);
    updateMock.install();
  },
  async confirmAppStarted(): Promise<void> {
    if (isTauriEnvironment()) return invoke<void>(IPC_COMMANDS.CONFIRM_APP_STARTED);
  },
  async takeUpdateNotice(): Promise<UpdateNotice | null> {
    if (isTauriEnvironment()) {
      return invoke<UpdateNotice | null>(IPC_COMMANDS.TAKE_UPDATE_NOTICE);
    }
    return updateMock.takeNotice();
  },

  // Library Items
  async listItems(workspaceId: string): Promise<ItemSummary[]> {
    if (isTauriEnvironment()) {
      return invoke<ItemSummary[]>(IPC_COMMANDS.LIST_ITEMS, { workspaceId });
    }
    return mockStore.listItems(workspaceId);
  },

  async getItem(id: string): Promise<ItemDetail> {
    if (isTauriEnvironment()) {
      return invoke<ItemDetail>(IPC_COMMANDS.GET_ITEM, { id });
    }
    return mockStore.getItem(id);
  },

  async createItem(input: CreateItemInput): Promise<ItemDetail> {
    if (isTauriEnvironment()) {
      return invoke<ItemDetail>(IPC_COMMANDS.CREATE_ITEM, { input });
    }
    return mockStore.createItem(input);
  },

  async updateItem(id: string, input: Partial<UpdateItemInput>): Promise<ItemDetail> {
    const result = isTauriEnvironment()
      ? await invoke<ItemDetail>(IPC_COMMANDS.UPDATE_ITEM, { id, input })
      : await mockStore.updateItem(id, input);
    notifyReferencesChanged();
    return result;
  },

  async deleteItem(id: string): Promise<void> {
    const result = isTauriEnvironment()
      ? await invoke<void>(IPC_COMMANDS.DELETE_ITEM, { id })
      : await mockStore.deleteItem(id);
    notifyReferencesChanged();
    return result;
  },

  async addCreator(referenceId: string, input: AddCreatorInput): Promise<Creator> {
    const result = isTauriEnvironment()
      ? await invoke<Creator>(IPC_COMMANDS.ADD_CREATOR, { referenceId, input })
      : await mockStore.addCreator(referenceId, input);
    notifyReferencesChanged();
    return result;
  },

  async removeCreator(creatorId: string): Promise<void> {
    const result = isTauriEnvironment()
      ? await invoke<void>(IPC_COMMANDS.REMOVE_CREATOR, { creatorId })
      : await mockStore.removeCreator(creatorId);
    notifyReferencesChanged();
    return result;
  },

  // Collections
  async listCollections(workspaceId: string): Promise<CollectionWithCount[]> {
    if (isTauriEnvironment()) {
      return invoke<CollectionWithCount[]>(IPC_COMMANDS.LIST_COLLECTIONS, { workspaceId });
    }
    return mockStore.listCollections(workspaceId);
  },

  async createCollection(
    workspaceId: string,
    name: string,
    parentId?: string | null,
  ): Promise<Collection> {
    if (isTauriEnvironment()) {
      return invoke<Collection>(IPC_COMMANDS.CREATE_COLLECTION, {
        workspaceId,
        name,
        parentId: parentId || null,
      });
    }
    return mockStore.createCollection(workspaceId, name, parentId);
  },

  async updateCollection(
    id: string,
    name?: string | null,
    parentId?: string | null,
  ): Promise<Collection> {
    if (isTauriEnvironment()) {
      return invoke<Collection>(IPC_COMMANDS.UPDATE_COLLECTION, {
        id,
        name: name || null,
        parentId: parentId !== undefined ? parentId : null,
      });
    }
    return mockStore.updateCollection(id, name, parentId);
  },

  async deleteCollection(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_COLLECTION, { id });
    }
    return mockStore.deleteCollection(id);
  },

  // Tags
  async listTags(workspaceId: string): Promise<TagWithCount[]> {
    if (isTauriEnvironment()) {
      return invoke<TagWithCount[]>(IPC_COMMANDS.LIST_TAGS, { workspaceId });
    }
    return mockStore.listTags(workspaceId);
  },

  async createTag(workspaceId: string, name: string, color?: string | null): Promise<Tag> {
    if (isTauriEnvironment()) {
      return invoke<Tag>(IPC_COMMANDS.CREATE_TAG, {
        workspaceId,
        name,
        color: color || null,
      });
    }
    return mockStore.createTag(workspaceId, name, color);
  },

  async deleteTag(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_TAG, { id });
    }
    return mockStore.deleteTag(id);
  },

  // Attachments
  // Sends the PDF's bytes as the raw request body: a JSON array of numbers would be several times
  // the file's size. The other fields travel form-encoded in one header.
  async importPdf(input: ImportPdfInput): Promise<ItemDetail> {
    if (isTauriEnvironment()) {
      const meta = new URLSearchParams({
        workspaceId: input.workspaceId,
        title: input.title,
        filename: input.filename,
      }).toString();
      const item = await invoke<ItemDetail>(IPC_COMMANDS.IMPORT_PDF, input.bytes, {
        headers: { 'x-notebarn-import': meta },
      });
      notifyLibraryGrew();
      return item;
    }
    const item = mockStore.importPdf(input);
    notifyLibraryGrew();
    return item;
  },

  async deleteAttachment(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_ATTACHMENT, { id });
    }
    return mockStore.deleteAttachment(id);
  },

  async checkAttachmentStatus(attachmentId: string): Promise<AttachmentStatus> {
    if (isTauriEnvironment()) {
      return invoke<AttachmentStatus>(IPC_COMMANDS.CHECK_ATTACHMENT_STATUS, { attachmentId });
    }
    return mockStore.checkAttachmentStatus(attachmentId);
  },

  async getAttachmentBytes(attachmentId: string): Promise<Uint8Array> {
    if (isTauriEnvironment()) {
      const bytes = await invoke<number[]>(IPC_COMMANDS.GET_ATTACHMENT_BYTES, { attachmentId });
      return new Uint8Array(bytes);
    }
    return mockStore.getAttachmentBytes(attachmentId);
  },

  async getAttachmentPath(attachmentId: string): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.GET_ATTACHMENT_PATH, { attachmentId });
    }
    return mockStore.getAttachmentPath(attachmentId);
  },

  // Annotations
  async createAnnotation(input: CreateAnnotationInput): Promise<Annotation> {
    if (isTauriEnvironment()) {
      return invoke<Annotation>(IPC_COMMANDS.CREATE_ANNOTATION, { input });
    }
    return mockStore.createAnnotation(input);
  },

  async listAnnotations(attachmentId: string): Promise<Annotation[]> {
    if (isTauriEnvironment()) {
      return invoke<Annotation[]>(IPC_COMMANDS.LIST_ANNOTATIONS, { attachmentId });
    }
    return mockStore.listAnnotations(attachmentId);
  },

  async getAnnotation(id: string): Promise<Annotation> {
    if (isTauriEnvironment()) {
      return invoke<Annotation>(IPC_COMMANDS.GET_ANNOTATION, { id });
    }
    return mockStore.getAnnotation(id);
  },

  async updateAnnotation(id: string, input: UpdateAnnotationInput): Promise<Annotation> {
    const result = isTauriEnvironment()
      ? await invoke<Annotation>(IPC_COMMANDS.UPDATE_ANNOTATION, { id, input })
      : await mockStore.updateAnnotation(id, input);
    notifyAnnotationsChanged();
    return result;
  },

  async deleteAnnotation(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke<void>(IPC_COMMANDS.DELETE_ANNOTATION, { id });
    } else {
      await mockStore.deleteAnnotation(id);
    }
    notifyAnnotationsChanged();
  },

  // Highlight Cards
  async createCard(input: CreateHighlightCardInput): Promise<HighlightCard> {
    if (isTauriEnvironment()) {
      return invoke<HighlightCard>(IPC_COMMANDS.CREATE_CARD, { input });
    }
    return mockStore.createCard(input);
  },

  async listCards(referenceId?: string, pageId?: string): Promise<HighlightCard[]> {
    if (isTauriEnvironment()) {
      return invoke<HighlightCard[]>(IPC_COMMANDS.LIST_CARDS, { referenceId, pageId });
    }
    return mockStore.listCards(referenceId, pageId);
  },

  async getCard(id: string): Promise<HighlightCard> {
    if (isTauriEnvironment()) {
      return invoke<HighlightCard>(IPC_COMMANDS.GET_CARD, { id });
    }
    return mockStore.getCard(id);
  },

  async deleteCard(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_CARD, { id });
    }
    return mockStore.deleteCard(id);
  },

  async listAllAnnotations(): Promise<LibraryHighlightItem[]> {
    if (isTauriEnvironment()) {
      return invoke<LibraryHighlightItem[]>(IPC_COMMANDS.LIST_ALL_ANNOTATIONS);
    }
    return mockStore.listAllAnnotations();
  },

  // Notes
  async addNote(input: AddNoteInput): Promise<ReferenceNote> {
    if (isTauriEnvironment()) {
      return invoke<ReferenceNote>(IPC_COMMANDS.ADD_NOTE, { input });
    }
    return mockStore.addNote(input);
  },

  async deleteNote(id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_NOTE, { id });
    }
    return mockStore.deleteNote(id);
  },

  // Bulk actions
  async bulkUpdateStatus(itemIds: string[], status: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.BULK_UPDATE_STATUS, { itemIds, status });
    }
    return mockStore.bulkUpdateStatus(itemIds, status);
  },

  async bulkDeleteItems(itemIds: string[]): Promise<void> {
    const result = isTauriEnvironment()
      ? await invoke<void>(IPC_COMMANDS.BULK_DELETE_ITEMS, { itemIds })
      : await mockStore.bulkDeleteItems(itemIds);
    notifyReferencesChanged();
    return result;
  },

  async bulkAddCollection(itemIds: string[], collectionId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.BULK_ADD_COLLECTION, { itemIds, collectionId });
    }
    return mockStore.bulkAddCollection(itemIds, collectionId);
  },

  async bulkRemoveCollection(itemIds: string[], collectionId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.BULK_REMOVE_COLLECTION, { itemIds, collectionId });
    }
    return mockStore.bulkRemoveCollection(itemIds, collectionId);
  },

  async bulkAddTag(itemIds: string[], tagName: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.BULK_ADD_TAG, { itemIds, tagName });
    }
    return mockStore.bulkAddTag(itemIds, tagName);
  },

  async bulkRemoveTag(itemIds: string[], tagName: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.BULK_REMOVE_TAG, { itemIds, tagName });
    }
    return mockStore.bulkRemoveTag(itemIds, tagName);
  },

  // Resolvers & Quick Add
  async resolveIdentifier(
    rawInput: string,
    customSettings?: ResolverSettings,
  ): Promise<ResolvedMetadata> {
    if (isTauriEnvironment()) {
      return invoke<ResolvedMetadata>(IPC_COMMANDS.RESOLVE_IDENTIFIER, {
        rawInput,
        customSettings,
      });
    }
    return mockStore.resolveIdentifier(rawInput);
  },

  async addItemByIdentifier(
    workspaceId: string,
    rawInput: string,
    customSettings?: ResolverSettings,
  ): Promise<AddItemResult> {
    if (isTauriEnvironment()) {
      return invoke<AddItemResult>(IPC_COMMANDS.ADD_ITEM_BY_IDENTIFIER, {
        workspaceId,
        rawInput,
        customSettings,
      });
    }
    return mockStore.addItemByIdentifier(workspaceId, rawInput);
  },

  // Online lookups and reference verification
  async getResolverSettings(): Promise<ResolverSettings> {
    if (isTauriEnvironment()) {
      return invoke<ResolverSettings>(IPC_COMMANDS.GET_RESOLVER_SETTINGS);
    }
    return mockIntegrity.getResolverSettings();
  },

  async saveResolverSettings(settings: ResolverSettings): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SAVE_RESOLVER_SETTINGS, { settings });
    }
    mockIntegrity.saveResolverSettings(settings);
  },

  async listNetworkHosts(): Promise<NetHost[]> {
    if (isTauriEnvironment()) return invoke<NetHost[]>(IPC_COMMANDS.LIST_NETWORK_HOSTS);
    return mockIntegrity.listNetworkHosts();
  },

  async getOpenAlexKeyStatus(): Promise<OpenAlexKeyStatus> {
    if (isTauriEnvironment()) {
      return invoke<OpenAlexKeyStatus>(IPC_COMMANDS.GET_OPENALEX_KEY_STATUS);
    }
    return mockIntegrity.getOpenAlexKeyStatus();
  },

  async saveOpenAlexKey(key: string): Promise<OpenAlexKeyStatus> {
    if (isTauriEnvironment()) {
      return invoke<OpenAlexKeyStatus>(IPC_COMMANDS.SAVE_OPENALEX_KEY, { key });
    }
    return mockIntegrity.saveOpenAlexKey(key);
  },

  async deleteOpenAlexKey(): Promise<OpenAlexKeyStatus> {
    if (isTauriEnvironment()) return invoke<OpenAlexKeyStatus>(IPC_COMMANDS.DELETE_OPENALEX_KEY);
    return mockIntegrity.deleteOpenAlexKey();
  },

  async getOpenAlexBudget(): Promise<BudgetState> {
    if (isTauriEnvironment()) return invoke<BudgetState>(IPC_COMMANDS.GET_OPENALEX_BUDGET);
    return mockIntegrity.getOpenAlexBudget();
  },

  async getIntegrityMaturity(): Promise<MaturityView[]> {
    if (isTauriEnvironment()) {
      return invoke<MaturityView[]>(IPC_COMMANDS.GET_INTEGRITY_MATURITY);
    }
    return mockIntegrity.getIntegrityMaturity();
  },

  async planVerification(
    referenceIds: string[],
    openalexSearchCap?: number,
  ): Promise<VerificationPlan> {
    if (isTauriEnvironment()) {
      return invoke<VerificationPlan>(IPC_COMMANDS.PLAN_VERIFICATION, {
        referenceIds,
        openalexSearchCap,
      });
    }
    return mockIntegrity.planVerification(referenceIds, openalexSearchCap);
  },

  /** Queues the check. The results arrive as the background job saves them. */
  async startVerification(
    workspaceId: string,
    referenceIds: string[],
    openalexSearchCap?: number,
  ): Promise<BackgroundJob> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundJob>(IPC_COMMANDS.START_VERIFICATION, {
        workspaceId,
        referenceIds,
        openalexSearchCap,
      });
    }
    const job = mockStore.enqueuePdfJob(workspaceId, 'verify_reference', workspaceId, 5, '{}');
    window.setTimeout(() => {
      const own = mockStore.getBackgroundJob(job.id);
      if (own.status === 'cancelled') return;
      mockIntegrity.check(referenceIds);
      own.status = 'completed';
      own.progress = 1;
      own.completedAt = new Date().toISOString();
      notifyDatabaseChanged(null);
    }, 250);
    return job;
  },

  async getVerification(referenceId: string): Promise<StoredVerification | null> {
    if (isTauriEnvironment()) {
      return invoke<StoredVerification | null>(IPC_COMMANDS.GET_VERIFICATION, { referenceId });
    }
    return mockIntegrity.get(referenceId);
  },

  async listVerifications(workspaceId: string): Promise<StoredVerification[]> {
    if (isTauriEnvironment()) {
      return invoke<StoredVerification[]>(IPC_COMMANDS.LIST_VERIFICATIONS, { workspaceId });
    }
    return mockIntegrity.list(workspaceId);
  },

  async dismissVerification(
    referenceId: string,
    reasonCode: string,
    reasonText?: string,
  ): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.DISMISS_VERIFICATION, {
        referenceId,
        reasonCode,
        reasonText,
      });
    }
    return mockIntegrity.dismiss(referenceId, reasonCode);
  },

  async undoVerificationDismissal(dismissalId: string): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke<void>(IPC_COMMANDS.UNDO_VERIFICATION_DISMISSAL, { dismissalId });
    } else if (
      !mockSourceNotes.undoDismissal(dismissalId) &&
      !mockChecklist.undoDismissal(dismissalId)
    ) {
      mockIntegrity.undoDismissal(dismissalId);
    }
    notifyDatabaseChanged(null);
  },

  async setDismissalReason(
    dismissalId: string,
    reasonCode: string,
    reasonText?: string,
  ): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SET_DISMISSAL_REASON, {
        dismissalId,
        reasonCode,
        reasonText,
      });
    }
  },

  // Manuscripts. The app writes the files in Rust; the browser mock reports what they would hold.
  async getManuscript(workspaceId: string, pageId: string): Promise<ManuscriptSettings | null> {
    if (isTauriEnvironment()) {
      return invoke<ManuscriptSettings | null>(IPC_COMMANDS.GET_MANUSCRIPT, {
        workspaceId,
        pageId,
      });
    }
    return mockManuscript.get(pageId);
  },

  async saveManuscript(
    workspaceId: string,
    pageId: string,
    manuscript: ManuscriptSettings,
  ): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SAVE_MANUSCRIPT, { workspaceId, pageId, manuscript });
    }
    mockManuscript.save(pageId, manuscript);
  },

  async exportManuscript(request: ExportRequest): Promise<ExportOutcome> {
    if (isTauriEnvironment()) {
      return invoke<ExportOutcome>(IPC_COMMANDS.EXPORT_MANUSCRIPT, { request });
    }
    const present = new Set<string>();
    await Promise.all(
      request.sections
        .flatMap((s) => citedIds(s.doc as DocNode))
        .map(async (id) => {
          try {
            await this.getItem(id);
            present.add(id);
          } catch {
            // Not in the library.
          }
        }),
    );
    return mockManuscript.export(request, (id) => present.has(id));
  },

  // Citations. The app formats them in Rust from CSL style files; the browser mock is a stand-in.
  async listCitationStyles(): Promise<StyleInfo[]> {
    if (isTauriEnvironment()) return invoke<StyleInfo[]>(IPC_COMMANDS.LIST_CITATION_STYLES);
    return mockCitations.list();
  },

  async renderCitations(request: RenderCitationsRequest): Promise<RenderedCitations> {
    if (isTauriEnvironment()) {
      return invoke<RenderedCitations>(IPC_COMMANDS.RENDER_CITATIONS, { request });
    }
    const ids = new Set([
      ...request.clusters.flatMap((c) => c.items.map((i) => i.referenceId)),
      ...request.uncited,
    ]);
    const sources = new Map<string, CitationSource>();
    await Promise.all(
      [...ids].map(async (id) => {
        try {
          sources.set(id, toCitationSource(await this.getItem(id)));
        } catch {
          // Not in the library: the result lists it as missing.
        }
      }),
    );
    return mockCitations.render(request, sources);
  },

  async previewCitationStyle(styleId: string, locale: string | null): Promise<RenderedCitations> {
    if (isTauriEnvironment()) {
      return invoke<RenderedCitations>(IPC_COMMANDS.PREVIEW_CITATION_STYLE, { styleId, locale });
    }
    return mockCitations.preview(styleId);
  },

  async importCitationStyle(xml: string): Promise<StyleInfo> {
    if (isTauriEnvironment()) {
      return invoke<StyleInfo>(IPC_COMMANDS.IMPORT_CITATION_STYLE, { xml });
    }
    return mockCitations.import(xml);
  },

  async removeCitationStyle(styleId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.REMOVE_CITATION_STYLE, { styleId });
    }
    mockCitations.remove(styleId);
  },

  async ensureCitationKeys(
    workspaceId: string,
    referenceIds: string[],
  ): Promise<Record<string, string>> {
    if (isTauriEnvironment()) {
      return invoke<Record<string, string>>(IPC_COMMANDS.ENSURE_CITATION_KEYS, {
        workspaceId,
        referenceIds,
      });
    }
    const keys: Record<string, string> = {};
    for (const id of referenceIds) {
      const key = (await this.getItem(id).catch(() => null))?.reference.citationKey;
      if (key) keys[id] = key;
    }
    return keys;
  },

  async findByCitationKey(workspaceId: string, prefix: string): Promise<CitationKeyMatch[]> {
    if (isTauriEnvironment()) {
      return invoke<CitationKeyMatch[]>(IPC_COMMANDS.FIND_BY_CITATION_KEY, {
        workspaceId,
        prefix,
      });
    }
    const wanted = prefix.trim().toLowerCase();
    if (!wanted) return [];
    return (await this.listItems(workspaceId))
      .filter((i) => i.citationKey?.toLowerCase().startsWith(wanted))
      .slice(0, 8)
      .map((i) => ({ referenceId: i.id, citationKey: i.citationKey ?? '' }));
  },

  // Pre-submission checklist
  async getChecklistData(
    workspaceId: string,
    referenceIds: string[],
    readingListId: string | null,
  ): Promise<ChecklistData> {
    if (isTauriEnvironment()) {
      return invoke<ChecklistData>(IPC_COMMANDS.GET_CHECKLIST_DATA, {
        workspaceId,
        referenceIds,
        readingListId,
      });
    }
    return mockChecklist.data(workspaceId, referenceIds, readingListId);
  },

  async getChecklistPageSettings(
    workspaceId: string,
    pageId: string,
  ): Promise<ChecklistPageSettings> {
    if (isTauriEnvironment()) {
      return invoke<ChecklistPageSettings>(IPC_COMMANDS.GET_CHECKLIST_PAGE_SETTINGS, {
        workspaceId,
        pageId,
      });
    }
    return mockChecklist.pageSettings(pageId);
  },

  async saveChecklistPageSettings(
    workspaceId: string,
    pageId: string,
    settings: ChecklistPageSettings,
  ): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SAVE_CHECKLIST_PAGE_SETTINGS, {
        workspaceId,
        pageId,
        settings,
      });
    }
    mockChecklist.savePageSettings(pageId, settings);
  },

  async listChecklistDismissals(
    workspaceId: string,
    pageIds: string[],
  ): Promise<ChecklistDismissal[]> {
    if (isTauriEnvironment()) {
      return invoke<ChecklistDismissal[]>(IPC_COMMANDS.LIST_CHECKLIST_DISMISSALS, {
        workspaceId,
        pageIds,
      });
    }
    return mockChecklist.dismissals(pageIds);
  },

  async dismissChecklistItem(
    workspaceId: string,
    pageId: string,
    fingerprint: string,
  ): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.DISMISS_CHECKLIST_ITEM, {
        workspaceId,
        pageId,
        fingerprint,
      });
    }
    return mockChecklist.dismiss(pageId, fingerprint);
  },

  async getLinkResults(workspaceId: string, inputs: LinkInput[]): Promise<LinkResult[]> {
    if (isTauriEnvironment()) {
      return invoke<LinkResult[]>(IPC_COMMANDS.GET_LINK_RESULTS, { workspaceId, inputs });
    }
    return mockChecklist.results(inputs);
  },

  async planLinkCheck(
    workspaceId: string,
    inputs: LinkInput[],
    alsoWeb: boolean,
  ): Promise<LinkPlan> {
    if (isTauriEnvironment()) {
      return invoke<LinkPlan>(IPC_COMMANDS.PLAN_LINK_CHECK, { workspaceId, inputs, alsoWeb });
    }
    return mockChecklist.plan(inputs, alsoWeb);
  },

  async startLinkCheck(
    workspaceId: string,
    inputs: LinkInput[],
    alsoWeb: boolean,
  ): Promise<BackgroundJob> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundJob>(IPC_COMMANDS.START_LINK_CHECK, {
        workspaceId,
        inputs,
        alsoWeb,
      });
    }
    const job = mockStore.enqueuePdfJob(workspaceId, 'check_links', workspaceId, 5, '{}');
    window.setTimeout(() => {
      const own = mockStore.getBackgroundJob(job.id);
      if (own.status === 'cancelled') return;
      mockChecklist.check(inputs, alsoWeb);
      own.status = 'completed';
      own.progress = 1;
      own.completedAt = new Date().toISOString();
    }, 250);
    return job;
  },

  // Source notes and journal lists
  async listJournalLists(): Promise<JournalList[]> {
    if (isTauriEnvironment()) return invoke<JournalList[]>(IPC_COMMANDS.LIST_JOURNAL_LISTS);
    return mockSourceNotes.lists();
  },

  async planDoajDownload(): Promise<DoajDownloadPlan> {
    if (isTauriEnvironment()) return invoke<DoajDownloadPlan>(IPC_COMMANDS.PLAN_DOAJ_DOWNLOAD);
    return mockSourceNotes.planDoaj();
  },

  async downloadDoajList(): Promise<JournalList> {
    const list = isTauriEnvironment()
      ? await invoke<JournalList>(IPC_COMMANDS.DOWNLOAD_DOAJ_LIST)
      : mockSourceNotes.downloadDoaj();
    notifyDatabaseChanged(null);
    return list;
  },

  async importJournalList(input: {
    name: string;
    sourceUrl: string;
    listDate: string;
    content: string;
  }): Promise<ImportedJournalList> {
    const result = isTauriEnvironment()
      ? await invoke<ImportedJournalList>(IPC_COMMANDS.IMPORT_JOURNAL_LIST, input)
      : mockSourceNotes.importList(input);
    notifyDatabaseChanged(null);
    return result;
  },

  async removeJournalList(listId: string): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke<void>(IPC_COMMANDS.REMOVE_JOURNAL_LIST, { listId });
    } else {
      mockSourceNotes.removeList(listId);
    }
    notifyDatabaseChanged(null);
  },

  async getSourceNotes(referenceId: string): Promise<SourceNotes> {
    if (isTauriEnvironment()) {
      return invoke<SourceNotes>(IPC_COMMANDS.GET_SOURCE_NOTES, { referenceId });
    }
    return mockSourceNotes.view(referenceId);
  },

  /** Works the notes out again for the Library column. Makes no request. */
  async refreshSourceNotes(workspaceId: string): Promise<void> {
    if (isTauriEnvironment()) {
      const changed = await invoke<number>(IPC_COMMANDS.REFRESH_SOURCE_NOTES, { workspaceId });
      if (changed > 0) notifyDatabaseChanged(null);
    }
  },

  async lookForPublishedVersion(referenceId: string): Promise<PublishedLookup> {
    if (isTauriEnvironment()) {
      return invoke<PublishedLookup>(IPC_COMMANDS.LOOK_FOR_PUBLISHED_VERSION, { referenceId });
    }
    return mockSourceNotes.lookForPublished(referenceId);
  },

  async linkPreprintVersions(preprintId: string, publishedId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.LINK_PREPRINT_VERSIONS, { preprintId, publishedId });
    }
    mockSourceNotes.link(preprintId, publishedId);
  },

  async unlinkPreprintVersions(preprintId: string, publishedId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.UNLINK_PREPRINT_VERSIONS, { preprintId, publishedId });
    }
    mockSourceNotes.unlink(preprintId, publishedId);
  },

  async dismissSourceNote(referenceId: string, kind: SourceNoteKind, key: string): Promise<string> {
    const id = isTauriEnvironment()
      ? await invoke<string>(IPC_COMMANDS.DISMISS_SOURCE_NOTE, { referenceId, kind, key })
      : mockSourceNotes.dismiss(referenceId, kind, key);
    notifyDatabaseChanged(null);
    return id;
  },

  async acceptVerificationValue(referenceId: string, field: CompareField): Promise<AcceptReceipt> {
    if (isTauriEnvironment()) {
      return invoke<AcceptReceipt>(IPC_COMMANDS.ACCEPT_VERIFICATION_VALUE, { referenceId, field });
    }
    return mockIntegrity.acceptValue(referenceId, field);
  },

  async undoAcceptVerificationValue(receipt: AcceptReceipt): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.UNDO_ACCEPT_VERIFICATION_VALUE, { receipt });
    }
    mockIntegrity.undoAcceptValue(receipt);
  },

  // Retraction notices
  async getRetractionStatus(): Promise<RetractionStatus> {
    if (isTauriEnvironment()) return invoke<RetractionStatus>(IPC_COMMANDS.GET_RETRACTION_STATUS);
    return mockRetraction.getStatus();
  },

  async planRetractionDownload(): Promise<RetractionDownloadPlan> {
    if (isTauriEnvironment()) {
      return invoke<RetractionDownloadPlan>(IPC_COMMANDS.PLAN_RETRACTION_DOWNLOAD);
    }
    return mockRetraction.planDownload();
  },

  async downloadRetractionList(): Promise<RetractionRunSummary> {
    if (isTauriEnvironment()) {
      return invoke<RetractionRunSummary>(IPC_COMMANDS.DOWNLOAD_RETRACTION_LIST);
    }
    return mockRetraction.download();
  },

  async matchRetractionsNow(): Promise<RetractionRunSummary> {
    if (isTauriEnvironment()) {
      return invoke<RetractionRunSummary>(IPC_COMMANDS.MATCH_RETRACTIONS_NOW);
    }
    return mockRetraction.match();
  },

  async removeRetractionList(): Promise<void> {
    if (isTauriEnvironment()) return invoke<void>(IPC_COMMANDS.REMOVE_RETRACTION_LIST);
    mockRetraction.remove();
  },

  async setRetractionSchedule(
    interval: RetractionInterval,
    systemNotifications: boolean,
  ): Promise<RetractionStatus> {
    if (isTauriEnvironment()) {
      return invoke<RetractionStatus>(IPC_COMMANDS.SET_RETRACTION_SCHEDULE, {
        interval,
        systemNotifications,
      });
    }
    return mockRetraction.setSchedule(interval, systemNotifications);
  },

  async declineRetractionOffer(): Promise<void> {
    if (isTauriEnvironment()) return invoke<void>(IPC_COMMANDS.DECLINE_RETRACTION_OFFER);
    mockRetraction.declineOffer();
  },

  async checkPaperForRetraction(referenceId: string): Promise<LiveCheckResult> {
    if (isTauriEnvironment()) {
      return invoke<LiveCheckResult>(IPC_COMMANDS.CHECK_PAPER_FOR_RETRACTION, { referenceId });
    }
    return mockRetraction.checkPaper(referenceId);
  },

  async listRetractionAlerts(referenceId: string): Promise<RetractionAlertView[]> {
    if (isTauriEnvironment()) {
      return invoke<RetractionAlertView[]>(IPC_COMMANDS.LIST_RETRACTION_ALERTS, { referenceId });
    }
    return mockRetraction.listAlerts(referenceId);
  },

  async listOpenRetractionNotices(workspaceId: string): Promise<Record<string, NoticeNature>> {
    if (isTauriEnvironment()) {
      return invoke<Record<string, NoticeNature>>(IPC_COMMANDS.LIST_OPEN_RETRACTION_NOTICES, {
        workspaceId,
      });
    }
    return mockRetraction.listOpen(workspaceId);
  },

  async markRetractionAlertsSeen(referenceId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.MARK_RETRACTION_ALERTS_SEEN, { referenceId });
    }
    mockRetraction.markSeen(referenceId);
  },

  async dismissRetractionAlert(
    alertId: string,
    reasonCode: string,
    reasonText?: string,
  ): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.DISMISS_RETRACTION_ALERT, {
        alertId,
        reasonCode,
        reasonText: reasonText ?? null,
      });
    }
    return mockRetraction.dismiss(alertId, reasonCode);
  },

  async undoRetractionDismissal(alertId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.UNDO_RETRACTION_DISMISSAL, { alertId });
    }
    mockRetraction.undoDismissal(alertId);
  },

  // Notification centre
  async listNotifications(workspaceId: string): Promise<AppNotification[]> {
    if (isTauriEnvironment()) {
      return invoke<AppNotification[]>(IPC_COMMANDS.LIST_NOTIFICATIONS, { workspaceId });
    }
    return mockRetraction.listNotifications(workspaceId);
  },

  async countUnreadNotifications(workspaceId: string): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.COUNT_UNREAD_NOTIFICATIONS, { workspaceId });
    }
    return mockRetraction.countUnread(workspaceId);
  },

  async markNotificationRead(id: string, read: boolean): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.MARK_NOTIFICATION_READ, { id, read });
    }
    mockRetraction.markRead(id, read);
  },

  async markAllNotificationsRead(workspaceId: string): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.MARK_ALL_NOTIFICATIONS_READ, { workspaceId });
    }
    return mockRetraction.markAllRead(workspaceId);
  },

  async dismissNotification(id: string): Promise<void> {
    if (isTauriEnvironment()) return invoke<void>(IPC_COMMANDS.DISMISS_NOTIFICATION, { id });
    mockRetraction.dismissNotification(id);
  },

  async previewImport(
    format: string,
    contentOrPath: string,
    fromFile: boolean,
  ): Promise<ImportPreview> {
    if (isTauriEnvironment()) {
      return invoke<ImportPreview>(IPC_COMMANDS.PREVIEW_IMPORT, {
        format,
        contentOrPath,
        fromFile,
      });
    }
    return mockStore.previewImport(format, contentOrPath);
  },

  async executeImport(
    workspaceId: string,
    format: string,
    contentOrPath: string,
    fromFile: boolean,
  ): Promise<ImportReport> {
    if (isTauriEnvironment()) {
      return invoke<ImportReport>(IPC_COMMANDS.EXECUTE_IMPORT, {
        workspaceId,
        format,
        contentOrPath,
        fromFile,
      });
    }
    return mockStore.executeImport(workspaceId, format, contentOrPath);
  },

  async exportLibrary(
    workspaceId: string,
    format: string,
    itemIds?: string[],
    collectionId?: string,
  ): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.EXPORT_LIBRARY, {
        workspaceId,
        format,
        itemIds,
        collectionId,
      });
    }
    return mockStore.exportLibrary(workspaceId, format, itemIds, collectionId);
  },

  async exportWholeLibrary(destination: string): Promise<LibraryExportSummary> {
    if (isTauriEnvironment()) {
      return invoke<LibraryExportSummary>(IPC_COMMANDS.EXPORT_WHOLE_LIBRARY, { destination });
    }
    return mockStore.exportWholeLibrary(destination);
  },

  /** Restarts the app once the export has been checked. */
  async importWholeLibrary(source: string): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke(IPC_COMMANDS.IMPORT_WHOLE_LIBRARY, { source });
      return;
    }
    window.__notebarnImported = source;
  },

  // Background Job Queue & PDF Search
  async enqueuePdfJob(
    workspaceId: string,
    jobType: string,
    entityId: string,
    priority = 0,
    payloadJson = '{}',
  ): Promise<BackgroundJob> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundJob>(IPC_COMMANDS.ENQUEUE_PDF_JOB, {
        workspaceId,
        jobType,
        entityId,
        priority,
        payloadJson,
      });
    }
    return mockStore.enqueuePdfJob(workspaceId, jobType, entityId, priority, payloadJson);
  },

  async listBackgroundJobs(
    workspaceId: string,
    statusFilter?: string | null,
    limit = 50,
  ): Promise<BackgroundJob[]> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundJob[]>(IPC_COMMANDS.LIST_BACKGROUND_JOBS, {
        workspaceId,
        statusFilter,
        limit,
      });
    }
    return mockStore.listBackgroundJobs(workspaceId, statusFilter, limit);
  },

  async getBackgroundJob(jobId: string): Promise<BackgroundJob> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundJob>(IPC_COMMANDS.GET_BACKGROUND_JOB, { jobId });
    }
    return mockStore.getBackgroundJob(jobId);
  },

  async cancelBackgroundJob(jobId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.CANCEL_BACKGROUND_JOB, { jobId });
    }
    mockAiMatrix.cancelJob(jobId);
    mockAiCollect.cancelRun(jobId);
    return mockStore.cancelBackgroundJob(jobId);
  },

  async retryBackgroundJob(jobId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.RETRY_BACKGROUND_JOB, { jobId });
    }
    return mockStore.retryBackgroundJob(jobId);
  },

  async processNextPdfJob(): Promise<BackgroundJob | null> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundJob | null>(IPC_COMMANDS.PROCESS_NEXT_PDF_JOB);
    }
    return mockStore.processNextPdfJob();
  },

  async resumeInterruptedJobs(): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.RESUME_INTERRUPTED_JOBS);
    }
    return mockStore.resumeInterruptedJobs();
  },

  async searchPdfPages(workspaceId: string, query: string, limit = 20): Promise<PdfSearchHit[]> {
    if (isTauriEnvironment()) {
      return invoke<PdfSearchHit[]>(IPC_COMMANDS.SEARCH_PDF_PAGES, {
        workspaceId,
        query,
        limit,
      });
    }
    return mockStore.searchPdfPages(workspaceId, query, limit);
  },

  async getPageThumbnail(contentHash: string, pageNumber: number): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.GET_PAGE_THUMBNAIL, {
        contentHash,
        pageNumber,
      });
    }
    return `data:image/png;base64,mockThumbnail-${contentHash}-${pageNumber}`;
  },

  async getOcrConfig(): Promise<OcrConfig> {
    if (isTauriEnvironment()) {
      return invoke<OcrConfig>(IPC_COMMANDS.GET_OCR_CONFIG);
    }
    return mockStore.getOcrConfig();
  },

  async saveOcrConfig(config: OcrConfig): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SAVE_OCR_CONFIG, { config });
    }
    return mockStore.saveOcrConfig(config);
  },

  async getAvailableOcrLanguages(): Promise<string[]> {
    if (isTauriEnvironment()) {
      return invoke<string[]>(IPC_COMMANDS.GET_AVAILABLE_OCR_LANGUAGES);
    }
    return mockStore.getAvailableOcrLanguages();
  },

  async runOcrForAttachment(attachmentId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.RUN_OCR_FOR_ATTACHMENT, { attachmentId });
    }
    return mockStore.runOcrForAttachment(attachmentId);
  },

  async getWatchedFolderConfig(): Promise<WatchedFolderConfig> {
    if (isTauriEnvironment()) {
      return invoke<WatchedFolderConfig>(IPC_COMMANDS.GET_WATCHED_FOLDER_CONFIG);
    }
    return mockStore.getWatchedFolderConfig();
  },

  async scanWatchedFolders(workspaceId: string): Promise<ScanSummary> {
    if (isTauriEnvironment()) {
      return invoke<ScanSummary>(IPC_COMMANDS.SCAN_WATCHED_FOLDERS, { workspaceId });
    }
    return mockStore.scanWatchedFolders(workspaceId);
  },

  async listUnmatchedPdfs(workspaceId: string): Promise<UnmatchedPdf[]> {
    if (isTauriEnvironment()) {
      return invoke<UnmatchedPdf[]>(IPC_COMMANDS.LIST_UNMATCHED_PDFS, { workspaceId });
    }
    return mockStore.listUnmatchedPdfs(workspaceId);
  },

  async matchUnmatchedPdf(unmatchedId: string, referenceId: string): Promise<Attachment> {
    if (isTauriEnvironment()) {
      return invoke<Attachment>(IPC_COMMANDS.MATCH_UNMATCHED_PDF, { unmatchedId, referenceId });
    }
    return mockStore.matchUnmatchedPdf(unmatchedId, referenceId);
  },

  async createReferenceFromUnmatchedPdf(unmatchedId: string): Promise<Reference> {
    if (isTauriEnvironment()) {
      return invoke<Reference>(IPC_COMMANDS.CREATE_REFERENCE_FROM_UNMATCHED_PDF, { unmatchedId });
    }
    return mockStore.createReferenceFromUnmatchedPdf(unmatchedId);
  },

  async dismissUnmatchedPdf(unmatchedId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DISMISS_UNMATCHED_PDF, { unmatchedId });
    }
    return mockStore.dismissUnmatchedPdf(unmatchedId);
  },

  async findOpenAccessPdf(workspaceId: string, referenceId: string): Promise<OpenAccessPdfResult> {
    if (isTauriEnvironment()) {
      return invoke<OpenAccessPdfResult>(IPC_COMMANDS.FIND_OPEN_ACCESS_PDF, {
        workspaceId,
        referenceId,
      });
    }
    return mockStore.findOpenAccessPdf(workspaceId, referenceId);
  },

  async downloadOpenAccessPdf(
    workspaceId: string,
    referenceId: string,
    pdfUrl: string,
  ): Promise<Attachment> {
    if (isTauriEnvironment()) {
      return invoke<Attachment>(IPC_COMMANDS.DOWNLOAD_OPEN_ACCESS_PDF, {
        workspaceId,
        referenceId,
        pdfUrl,
      });
    }
    return mockStore.downloadOpenAccessPdf(workspaceId, referenceId, pdfUrl);
  },

  async getInstitutionalProxyConfig(): Promise<InstitutionalProxyConfig> {
    if (isTauriEnvironment()) {
      return invoke<InstitutionalProxyConfig>(IPC_COMMANDS.GET_INSTITUTIONAL_PROXY_CONFIG);
    }
    return mockStore.getInstitutionalProxyConfig();
  },

  async saveInstitutionalProxyConfig(config: InstitutionalProxyConfig): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.SAVE_INSTITUTIONAL_PROXY_CONFIG, { config });
    }
    return mockStore.saveInstitutionalProxyConfig(config);
  },

  async formatProxiedUrl(targetUrl: string): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.FORMAT_PROXIED_URL, { targetUrl });
    }
    return mockStore.formatProxiedUrl(targetUrl);
  },

  // Unified Search, Saved Searches, & Maintenance
  async syncPageLinks(input: SyncPageLinksInput): Promise<SyncPageLinksResult> {
    const result = isTauriEnvironment()
      ? await invoke<SyncPageLinksResult>(IPC_COMMANDS.SYNC_PAGE_LINKS, { input })
      : mockStore.syncPageLinks(input);
    notifyLinksChanged();
    return result;
  },

  async getBacklinks(targetId: string, targetType: string): Promise<Backlink[]> {
    if (isTauriEnvironment()) {
      return invoke<Backlink[]>(IPC_COMMANDS.GET_BACKLINKS, { targetId, targetType });
    }
    return mockStore.getBacklinks(targetId, targetType);
  },

  async listBrokenLinks(workspaceId: string, sourcePageId?: string): Promise<BrokenLink[]> {
    if (isTauriEnvironment()) {
      return invoke<BrokenLink[]>(IPC_COMMANDS.LIST_BROKEN_LINKS, {
        workspaceId,
        sourcePageId: sourcePageId ?? null,
      });
    }
    return mockStore.listBrokenLinks(workspaceId, sourcePageId ?? null);
  },

  async scanUnlinkedMentions(pageId: string): Promise<UnlinkedMention[]> {
    if (isTauriEnvironment()) {
      return invoke<UnlinkedMention[]>(IPC_COMMANDS.SCAN_UNLINKED_MENTIONS, { pageId });
    }
    return mockStore.scanUnlinkedMentions(pageId);
  },

  async getGraphData(workspaceId: string): Promise<GraphData> {
    if (isTauriEnvironment()) {
      return invoke<GraphData>(IPC_COMMANDS.GET_GRAPH_DATA, { workspaceId });
    }
    return mockStore.getGraphData(workspaceId);
  },

  async searchUnified(input: SearchQueryInput): Promise<SearchResponse> {
    if (isTauriEnvironment()) {
      return invoke<SearchResponse>(IPC_COMMANDS.SEARCH_UNIFIED, { input });
    }
    return mockStore.searchUnified(input);
  },

  async listSavedSearches(workspaceId: string): Promise<SavedSearch[]> {
    if (isTauriEnvironment()) {
      return invoke<SavedSearch[]>(IPC_COMMANDS.LIST_SAVED_SEARCHES, { workspaceId });
    }
    return mockStore.listSavedSearches(workspaceId);
  },

  async createSavedSearch(input: CreateSavedSearchInput): Promise<SavedSearch> {
    if (isTauriEnvironment()) {
      return invoke<SavedSearch>(IPC_COMMANDS.CREATE_SAVED_SEARCH, { input });
    }
    return mockStore.createSavedSearch(input);
  },

  async updateSavedSearch(input: UpdateSavedSearchInput): Promise<SavedSearch> {
    if (isTauriEnvironment()) {
      return invoke<SavedSearch>(IPC_COMMANDS.UPDATE_SAVED_SEARCH, { input });
    }
    return mockStore.updateSavedSearch(input);
  },

  async deleteSavedSearch(workspaceId: string, id: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DELETE_SAVED_SEARCH, { workspaceId, id });
    }
    return mockStore.deleteSavedSearch(workspaceId, id);
  },

  async listRecentSearches(workspaceId: string, limit?: number): Promise<RecentSearch[]> {
    if (isTauriEnvironment()) {
      return invoke<RecentSearch[]>(IPC_COMMANDS.LIST_RECENT_SEARCHES, { workspaceId, limit });
    }
    return mockStore.listRecentSearches(workspaceId, limit);
  },

  async recordRecentSearch(
    workspaceId: string,
    query: string,
    scopes?: SearchScope[],
    filters?: SearchFilters,
  ): Promise<RecentSearch> {
    if (isTauriEnvironment()) {
      return invoke<RecentSearch>(IPC_COMMANDS.RECORD_RECENT_SEARCH, {
        workspaceId,
        query,
        scopes,
        filters,
      });
    }
    return mockStore.recordRecentSearch(workspaceId, query, scopes, filters);
  },

  async clearRecentSearches(workspaceId: string): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.CLEAR_RECENT_SEARCHES, { workspaceId });
    }
    return mockStore.clearRecentSearches(workspaceId);
  },

  async checkSearchIntegrity(workspaceId: string): Promise<SearchIntegrityReport> {
    if (isTauriEnvironment()) {
      return invoke<SearchIntegrityReport>(IPC_COMMANDS.CHECK_SEARCH_INTEGRITY, { workspaceId });
    }
    return mockStore.checkSearchIntegrity(workspaceId);
  },

  async getSearchIndexStatus(): Promise<SearchIndexStatus> {
    if (isTauriEnvironment()) {
      return invoke<SearchIndexStatus>(IPC_COMMANDS.GET_SEARCH_INDEX_STATUS);
    }
    return mockStore.getSearchIndexStatus();
  },

  async setBackgroundWorkPaused(paused: boolean): Promise<BackgroundWorkStatus> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundWorkStatus>(IPC_COMMANDS.SET_BACKGROUND_WORK_PAUSED, { paused });
    }
    return mockStore.setBackgroundWorkPaused(paused);
  },

  async getBackgroundWorkStatus(): Promise<BackgroundWorkStatus> {
    if (isTauriEnvironment()) {
      return invoke<BackgroundWorkStatus>(IPC_COMMANDS.GET_BACKGROUND_WORK_STATUS);
    }
    return mockStore.getBackgroundWorkStatus();
  },

  async dismissBackgroundWorkNotice(): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DISMISS_BACKGROUND_WORK_NOTICE);
    }
    mockStore.backgroundNoticeSeen = true;
  },

  async rebuildSearchIndex(workspaceId: string): Promise<RebuildIndexReport> {
    if (isTauriEnvironment()) {
      return invoke<RebuildIndexReport>(IPC_COMMANDS.REBUILD_SEARCH_INDEX, { workspaceId });
    }
    return mockStore.rebuildSearchIndex(workspaceId);
  },

  async getConnectorStatus(): Promise<ConnectorStatus> {
    if (isTauriEnvironment()) {
      return invoke<ConnectorStatus>(IPC_COMMANDS.GET_CONNECTOR_STATUS);
    }
    return mockStore.getConnectorStatus();
  },

  async generateConnectorToken(): Promise<string> {
    if (isTauriEnvironment()) {
      return invoke<string>(IPC_COMMANDS.GENERATE_CONNECTOR_TOKEN);
    }
    return mockStore.generateConnectorToken();
  },

  async revokeConnectorToken(): Promise<void> {
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.REVOKE_CONNECTOR_TOKEN);
    }
    return mockStore.revokeConnectorToken();
  },

  async detectDuplicates(workspaceId: string, minConfidence?: number): Promise<DuplicateGroup[]> {
    if (isTauriEnvironment()) {
      return invoke<DuplicateGroup[]>(IPC_COMMANDS.DETECT_DUPLICATES, {
        workspaceId,
        minConfidence,
      });
    }
    return mockStore.detectDuplicates(workspaceId, minConfidence);
  },

  async dismissDuplicate(
    workspaceId: string,
    referenceAId: string,
    referenceBId: string,
  ): Promise<void> {
    const input: DismissDuplicateInput = { workspaceId, referenceAId, referenceBId };
    if (isTauriEnvironment()) {
      return invoke<void>(IPC_COMMANDS.DISMISS_DUPLICATE, { input });
    }
    return mockStore.dismissDuplicate(input);
  },

  async listDuplicateDismissals(workspaceId: string): Promise<DuplicateDismissal[]> {
    if (isTauriEnvironment()) {
      return invoke<DuplicateDismissal[]>(IPC_COMMANDS.LIST_DUPLICATE_DISMISSALS, {
        workspaceId,
      });
    }
    return mockStore.listDuplicateDismissals(workspaceId);
  },

  async mergeReferences(input: MergeReferencesInput): Promise<MergeResult> {
    const result = isTauriEnvironment()
      ? await invoke<MergeResult>(IPC_COMMANDS.MERGE_REFERENCES, { input })
      : await mockStore.mergeReferences(input);
    notifyReferencesChanged();
    return result;
  },

  async undoMerge(workspaceId: string, mergeLogId: string): Promise<ItemDetail> {
    const result = isTauriEnvironment()
      ? await invoke<ItemDetail>(IPC_COMMANDS.UNDO_MERGE, { workspaceId, mergeLogId })
      : await mockStore.undoMerge(workspaceId, mergeLogId);
    notifyReferencesChanged();
    return result;
  },

  async listMergeLogs(workspaceId: string): Promise<MergeLogEntry[]> {
    if (isTauriEnvironment()) {
      return invoke<MergeLogEntry[]>(IPC_COMMANDS.LIST_MERGE_LOGS, { workspaceId });
    }
    return mockStore.listMergeLogs(workspaceId);
  },

  // Databases, properties, rows, views and the query engine

  async createDatabase(input: CreateDatabaseInput): Promise<Database> {
    const result = isTauriEnvironment()
      ? await invoke<Database>(IPC_COMMANDS.CREATE_DATABASE, { input })
      : mockStore.databases.createDatabase(input);
    notifyDatabaseChanged(null);
    return result;
  },

  async getDatabase(databaseId: string): Promise<Database> {
    if (isTauriEnvironment()) return invoke<Database>(IPC_COMMANDS.GET_DATABASE, { databaseId });
    return mockStore.databases.getDatabase(databaseId);
  },

  /**
   * Creates a literature-review matrix. With a collection it gets a row for each paper in it;
   * without one it is an empty matrix to fill in.
   */
  async createLiteratureReview(
    workspaceId: string,
    collectionId: string | null,
  ): Promise<LiteratureReview> {
    const result = isTauriEnvironment()
      ? await invoke<LiteratureReview>(IPC_COMMANDS.CREATE_LITERATURE_REVIEW, {
          workspaceId,
          collectionId,
        })
      : mockStore.databases.createLiteratureReview(workspaceId, collectionId);
    notifyDatabaseChanged(null);
    return result;
  },

  /** The built-in References database of a workspace (the Library), created if it is missing. */
  async getReferencesDatabase(workspaceId: string): Promise<Database> {
    if (isTauriEnvironment()) {
      return invoke<Database>(IPC_COMMANDS.GET_REFERENCES_DATABASE, { workspaceId });
    }
    return mockStore.databases.ensureReferencesDatabase(workspaceId);
  },

  /** The built-in Projects and Tasks databases of a workspace, created if they are missing. */
  async getWorkflowDatabases(workspaceId: string): Promise<WorkflowDatabases> {
    if (isTauriEnvironment()) {
      return invoke<WorkflowDatabases>(IPC_COMMANDS.GET_WORKFLOW_DATABASES, { workspaceId });
    }
    return mockStore.databases.ensureWorkflowDatabases(workspaceId);
  },

  // Trash

  async listTrashContents(workspaceId: string): Promise<TrashContents> {
    if (isTauriEnvironment()) {
      return invoke<TrashContents>(IPC_COMMANDS.LIST_TRASH_CONTENTS, { workspaceId });
    }
    return mockStore.listTrashContents(workspaceId);
  },

  async restoreReference(id: string): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.RESTORE_REFERENCE, { id });
    else mockStore.restoreReference(id);
    notifyReferencesChanged();
  },

  async restoreDatabase(id: string): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.RESTORE_DATABASE, { id });
    else mockStore.databases.restoreDatabase(id);
    notifyDatabaseChanged(null);
  },

  async restoreRow(id: string): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.RESTORE_ROW, { id });
    else mockStore.databases.restoreRow(id);
    notifyDatabaseChanged(null);
  },

  /** Deletes one item that is in the Trash, for good. The caller asks the person first. */
  async purgeTrashItem(
    kind: 'page' | 'reference' | 'row' | 'database' | 'canvas' | 'canvas_items',
    id: string,
  ): Promise<PurgeReport> {
    const report = isTauriEnvironment()
      ? await invoke<PurgeReport>(IPC_COMMANDS.PURGE_TRASH_ITEM, { kind, id })
      : mockStore.purgeTrashItem(kind, id);
    notifyReferencesChanged();
    notifyDatabaseChanged(null);
    if (kind === 'canvas') notifyCanvasesChanged();
    return report;
  },

  // --- Canvas ---

  async createCanvas(input: CreateCanvasInput): Promise<Canvas> {
    const canvas = isTauriEnvironment()
      ? await invoke<Canvas>(IPC_COMMANDS.CREATE_CANVAS, { input })
      : mockStore.canvases.createCanvas(input);
    notifyCanvasesChanged();
    return canvas;
  },

  async listCanvases(workspaceId: string): Promise<Canvas[]> {
    if (isTauriEnvironment()) {
      return invoke<Canvas[]>(IPC_COMMANDS.LIST_CANVASES, { workspaceId });
    }
    return mockStore.canvases.listCanvases(workspaceId);
  },

  async getCanvas(id: string): Promise<Canvas> {
    if (isTauriEnvironment()) return invoke<Canvas>(IPC_COMMANDS.GET_CANVAS, { id });
    return mockStore.canvases.getCanvas(id);
  },

  /** Renames, reorders or saves the view or settings of a canvas. */
  async updateCanvas(id: string, input: UpdateCanvasInput): Promise<Canvas> {
    const canvas = isTauriEnvironment()
      ? await invoke<Canvas>(IPC_COMMANDS.UPDATE_CANVAS, { id, input })
      : mockStore.canvases.updateCanvas(id, input);
    if (input.name != null || input.icon != null || input.orderKey != null) {
      notifyCanvasesChanged();
    }
    return canvas;
  },

  /** Moves a canvas to the Trash. */
  async deleteCanvas(id: string): Promise<void> {
    if (isTauriEnvironment()) await invoke(IPC_COMMANDS.DELETE_CANVAS, { id });
    else mockStore.canvases.deleteCanvas(id);
    notifyCanvasesChanged();
  },

  async restoreCanvas(id: string): Promise<Canvas> {
    const canvas = isTauriEnvironment()
      ? await invoke<Canvas>(IPC_COMMANDS.RESTORE_CANVAS, { id })
      : mockStore.canvases.restoreCanvas(id);
    notifyCanvasesChanged();
    return canvas;
  },

  async duplicateCanvas(id: string): Promise<Canvas> {
    const canvas = isTauriEnvironment()
      ? await invoke<Canvas>(IPC_COMMANDS.DUPLICATE_CANVAS, { id })
      : mockStore.canvases.duplicateCanvas(id);
    notifyCanvasesChanged();
    return canvas;
  },

  /** Every live item and connector of one canvas, in one call. */
  async listCanvasContents(canvasId: string): Promise<CanvasContents> {
    if (isTauriEnvironment()) {
      return invoke<CanvasContents>(IPC_COMMANDS.LIST_CANVAS_CONTENTS, { canvasId });
    }
    return mockStore.canvases.listCanvasContents(canvasId);
  },

  async createCanvasItems(input: CreateCanvasItemsInput): Promise<CanvasItem[]> {
    if (isTauriEnvironment()) {
      return invoke<CanvasItem[]>(IPC_COMMANDS.CREATE_CANVAS_ITEMS, { input });
    }
    return mockStore.canvases.createCanvasItems(input);
  },

  /** Changes many items in one transaction. */
  async updateCanvasItems(items: CanvasItemPatch[]): Promise<CanvasItem[]> {
    if (isTauriEnvironment()) {
      return invoke<CanvasItem[]>(IPC_COMMANDS.UPDATE_CANVAS_ITEMS, { items });
    }
    return mockStore.canvases.updateCanvasItems(items);
  },

  async deleteCanvasItems(ids: string[]): Promise<number> {
    if (isTauriEnvironment()) return invoke<number>(IPC_COMMANDS.DELETE_CANVAS_ITEMS, { ids });
    return mockStore.canvases.deleteCanvasItems(ids);
  },

  async restoreCanvasItems(ids: string[]): Promise<CanvasItem[]> {
    if (isTauriEnvironment()) {
      return invoke<CanvasItem[]>(IPC_COMMANDS.RESTORE_CANVAS_ITEMS, { ids });
    }
    return mockStore.canvases.restoreCanvasItems(ids);
  },

  /**
   * Writes one step of the canvas (paste, delete, undo, redo) in one transaction. Rows in
   * `putItems` and `putConnectors` are created, restored or overwritten whole; see
   * `ApplyCanvasChangesInput`.
   */
  async applyCanvasChanges(input: ApplyCanvasChangesInput): Promise<ApplyCanvasChangesResult> {
    if (isTauriEnvironment()) {
      return invoke<ApplyCanvasChangesResult>(IPC_COMMANDS.APPLY_CANVAS_CHANGES, { input });
    }
    return mockStore.canvases.applyCanvasChanges(input);
  },

  /** Keeps an image in the blob store so a canvas image item can link to it. */
  async storeCanvasImage(input: StoreCanvasImageInput): Promise<StoredCanvasImage> {
    if (isTauriEnvironment()) {
      return invoke<StoredCanvasImage>(IPC_COMMANDS.STORE_CANVAS_IMAGE, { input });
    }
    return mockStore.canvases.storeCanvasImage(input);
  },

  /** Puts back everything one delete took from a canvas (a Trash entry). */
  async restoreCanvasTrashEntry(canvasId: string, deletedAt: string): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.RESTORE_CANVAS_TRASH_ENTRY, { canvasId, deletedAt });
    }
    const count = mockStore.canvases.restoreCanvasTrashEntry(canvasId, deletedAt);
    notifyCanvasesChanged();
    return count;
  },

  async createCanvasConnectors(input: CreateCanvasConnectorsInput): Promise<CanvasConnector[]> {
    if (isTauriEnvironment()) {
      return invoke<CanvasConnector[]>(IPC_COMMANDS.CREATE_CANVAS_CONNECTORS, { input });
    }
    return mockStore.canvases.createCanvasConnectors(input);
  },

  async updateCanvasConnectors(connectors: CanvasConnectorPatch[]): Promise<CanvasConnector[]> {
    if (isTauriEnvironment()) {
      return invoke<CanvasConnector[]>(IPC_COMMANDS.UPDATE_CANVAS_CONNECTORS, { connectors });
    }
    return mockStore.canvases.updateCanvasConnectors(connectors);
  },

  async deleteCanvasConnectors(ids: string[]): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.DELETE_CANVAS_CONNECTORS, { ids });
    }
    return mockStore.canvases.deleteCanvasConnectors(ids);
  },

  async saveCanvasItemYjsUpdate(input: SaveCanvasItemYjsUpdateInput): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke(IPC_COMMANDS.SAVE_CANVAS_ITEM_YJS_UPDATE, { input });
      return;
    }
    mockStore.canvases.saveCanvasItemYjsUpdate(input);
  },

  async getCanvasItemYjsDoc(itemId: string): Promise<CanvasItemYjsDocResponse> {
    if (isTauriEnvironment()) {
      return invoke<CanvasItemYjsDocResponse>(IPC_COMMANDS.GET_CANVAS_ITEM_YJS_DOC, { itemId });
    }
    return mockStore.canvases.getCanvasItemYjsDoc(itemId);
  },

  async compactCanvasItemYjsUpdates(input: CompactCanvasItemYjsUpdatesInput): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke(IPC_COMMANDS.COMPACT_CANVAS_ITEM_YJS_UPDATES, { input });
      return;
    }
    mockStore.canvases.compactCanvasItemYjsUpdates(input);
  },

  /** Source status (ok, in Trash, missing) of every linked item, in one batched call. */
  async resolveCanvasItemSources(canvasId: string): Promise<CanvasItemSourceState[]> {
    if (isTauriEnvironment()) {
      return invoke<CanvasItemSourceState[]>(IPC_COMMANDS.RESOLVE_CANVAS_ITEM_SOURCES, {
        canvasId,
      });
    }
    return mockStore.canvases.resolveCanvasItemSources(canvasId);
  },

  /** Tags and linked items per canvas item, for layout suggestions. One call. */
  async getCanvasItemSignals(canvasId: string): Promise<CanvasItemSignals[]> {
    if (isTauriEnvironment()) {
      return invoke<CanvasItemSignals[]>(IPC_COMMANDS.GET_CANVAS_ITEM_SIGNALS, { canvasId });
    }
    return mockStore.canvases.getCanvasItemSignals(canvasId);
  },

  /** One new canvas with a paper card for every paper of a collection, in one call. */
  async createCanvasFromCollection(
    input: CanvasFromCollectionInput,
  ): Promise<CanvasFromCollection> {
    if (isTauriEnvironment()) {
      return invoke<CanvasFromCollection>(IPC_COMMANDS.CREATE_CANVAS_FROM_COLLECTION, { input });
    }
    const made = mockStore.canvases.createCanvasFromCollection(input);
    notifyCanvasesChanged();
    return made;
  },

  /** The graph of some canvas items: connectors between them and links between their sources. */
  async getCanvasSelectionGraph(canvasId: string, itemIds: string[]): Promise<GraphData> {
    if (isTauriEnvironment()) {
      return invoke<GraphData>(IPC_COMMANDS.GET_CANVAS_SELECTION_GRAPH, { canvasId, itemIds });
    }
    return mockStore.canvases.getCanvasSelectionGraph(canvasId, itemIds);
  },

  /** A hidden, read-only database whose rows are some canvas items. Close it when done. */
  async openCanvasSelectionTable(
    workspaceId: string,
    canvasId: string,
    itemIds: string[],
  ): Promise<Database> {
    if (isTauriEnvironment()) {
      return invoke<Database>(IPC_COMMANDS.OPEN_CANVAS_SELECTION_TABLE, {
        workspaceId,
        canvasId,
        itemIds,
      });
    }
    return mockStore.databases.openCanvasSelection(workspaceId, canvasId, itemIds);
  },

  async closeCanvasSelectionTable(databaseId: string): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke(IPC_COMMANDS.CLOSE_CANVAS_SELECTION_TABLE, { databaseId });
      return;
    }
    mockStore.databases.closeCanvasSelection(databaseId);
  },

  async checkCanvasPlacement(
    parentCanvasId: string,
    childCanvasId: string,
  ): Promise<CanvasPlacementCheck> {
    if (isTauriEnvironment()) {
      return invoke<CanvasPlacementCheck>(IPC_COMMANDS.CHECK_CANVAS_PLACEMENT, {
        parentCanvasId,
        childCanvasId,
      });
    }
    return mockStore.canvases.checkCanvasPlacement(parentCanvasId, childCanvasId);
  },

  /** A stored image as a data: URL, for `image` items. */
  async getCanvasImage(blobId: string): Promise<string> {
    if (isTauriEnvironment()) return invoke<string>(IPC_COMMANDS.GET_CANVAS_IMAGE, { blobId });
    const url = mockStore.canvases.blobDataUrl(blobId);
    if (!url) throw new Error(`Entity 'image' with ID '${blobId}' was not found`);
    return url;
  },

  /** Days before Trash items are removed automatically, or null when that is off. */
  async getTrashAutoPurgeDays(): Promise<number | null> {
    if (isTauriEnvironment()) {
      return invoke<number | null>(IPC_COMMANDS.GET_TRASH_AUTO_PURGE_DAYS);
    }
    return mockStore.getTrashAutoPurgeDays();
  },

  async setTrashAutoPurgeDays(days: number | null): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke<void>(IPC_COMMANDS.SET_TRASH_AUTO_PURGE_DAYS, { days });
    } else mockStore.setTrashAutoPurgeDays(days);
  },

  // Sample workspace

  async markSampleRecords(workspaceId: string, records: SampleRecordInput[]): Promise<void> {
    if (isTauriEnvironment()) {
      await invoke<void>(IPC_COMMANDS.MARK_SAMPLE_RECORDS, { workspaceId, records });
    } else mockStore.markSampleRecords(workspaceId, records);
  },

  async getSampleDataSummary(workspaceId: string): Promise<SampleDataSummary> {
    if (isTauriEnvironment()) {
      return invoke<SampleDataSummary>(IPC_COMMANDS.GET_SAMPLE_DATA_SUMMARY, { workspaceId });
    }
    return mockStore.getSampleDataSummary(workspaceId);
  },

  /** Removes the sample workspace's records and nothing else. */
  async clearSampleData(workspaceId: string): Promise<SampleDataSummary> {
    const result = isTauriEnvironment()
      ? await invoke<SampleDataSummary>(IPC_COMMANDS.CLEAR_SAMPLE_DATA, { workspaceId })
      : mockStore.clearSampleData(workspaceId);
    notifyReferencesChanged();
    notifyDatabaseChanged(null);
    return result;
  },

  // Daily notes

  /** The note of a day (`YYYY-MM-DD`), created if it does not exist. */
  async getOrCreateDailyNote(
    workspaceId: string,
    date: string,
    title?: string,
  ): Promise<DailyNoteResult> {
    if (isTauriEnvironment()) {
      return invoke<DailyNoteResult>(IPC_COMMANDS.GET_OR_CREATE_DAILY_NOTE, {
        workspaceId,
        date,
        title,
      });
    }
    return mockStore.getOrCreateDailyNote(workspaceId, date, title);
  },

  /** The days between two dates (inclusive) that have a note. */
  async listDailyNoteDays(workspaceId: string, from: string, to: string): Promise<DailyNoteDay[]> {
    if (isTauriEnvironment()) {
      return invoke<DailyNoteDay[]>(IPC_COMMANDS.LIST_DAILY_NOTE_DAYS, { workspaceId, from, to });
    }
    return mockStore.listDailyNoteDays(workspaceId, from, to);
  },

  // Inbox and quick capture

  async createInboxItem(input: CreateInboxItemInput): Promise<InboxItem> {
    // The Rust command announces the change to every window; the preview does it here.
    if (isTauriEnvironment()) return invoke<InboxItem>(IPC_COMMANDS.CREATE_INBOX_ITEM, { input });
    const item = mockStore.inbox.create(input);
    notifyInboxChanged();
    return item;
  },

  async listInboxItems(
    workspaceId: string,
    status: 'new' | 'filed' | 'dismissed',
  ): Promise<InboxItem[]> {
    if (isTauriEnvironment()) {
      return invoke<InboxItem[]>(IPC_COMMANDS.LIST_INBOX_ITEMS, { workspaceId, status });
    }
    return mockStore.inbox.list(workspaceId, status);
  },

  async countInboxItems(workspaceId: string): Promise<number> {
    if (isTauriEnvironment()) {
      return invoke<number>(IPC_COMMANDS.COUNT_INBOX_ITEMS, { workspaceId });
    }
    return mockStore.inbox.count(workspaceId);
  },

  async updateInboxItem(id: string, input: UpdateInboxItemInput): Promise<InboxItem> {
    if (isTauriEnvironment()) {
      return invoke<InboxItem>(IPC_COMMANDS.UPDATE_INBOX_ITEM, { id, input });
    }
    const item = mockStore.inbox.update(id, input);
    notifyInboxChanged();
    return item;
  },

  async markInboxItemFiled(
    id: string,
    filedType: 'page' | 'task' | 'reference',
    filedId: string,
  ): Promise<InboxItem> {
    if (isTauriEnvironment()) {
      return invoke<InboxItem>(IPC_COMMANDS.MARK_INBOX_ITEM_FILED, { id, filedType, filedId });
    }
    const item = mockStore.inbox.markFiled(id, filedType, filedId);
    notifyInboxChanged();
    return item;
  },

  async dismissInboxItem(id: string): Promise<InboxItem> {
    if (isTauriEnvironment()) return invoke<InboxItem>(IPC_COMMANDS.DISMISS_INBOX_ITEM, { id });
    const item = mockStore.inbox.setStatus(id, 'dismissed');
    notifyInboxChanged();
    return item;
  },

  async restoreInboxItem(id: string): Promise<InboxItem> {
    if (isTauriEnvironment()) return invoke<InboxItem>(IPC_COMMANDS.RESTORE_INBOX_ITEM, { id });
    const item = mockStore.inbox.setStatus(id, 'new');
    notifyInboxChanged();
    return item;
  },

  /** Hides the Quick Capture window. Nothing to hide in the browser preview. */
  async hideQuickCapture(): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.HIDE_QUICK_CAPTURE);
  },

  async getQuickCaptureStatus(): Promise<QuickCaptureStatus> {
    if (isTauriEnvironment()) {
      return invoke<QuickCaptureStatus>(IPC_COMMANDS.GET_QUICK_CAPTURE_STATUS);
    }
    return { shortcut: 'Ctrl+Shift+Space', registered: false, problem: null };
  },

  async listDatabases(workspaceId: string): Promise<Database[]> {
    if (isTauriEnvironment()) {
      return invoke<Database[]>(IPC_COMMANDS.LIST_DATABASES, { workspaceId });
    }
    return mockStore.databases.listDatabases(workspaceId);
  },

  async updateDatabase(databaseId: string, input: UpdateDatabaseInput): Promise<Database> {
    const result = isTauriEnvironment()
      ? await invoke<Database>(IPC_COMMANDS.UPDATE_DATABASE, { databaseId, input })
      : mockStore.databases.updateDatabase(databaseId, input);
    notifyDatabaseChanged(null);
    return result;
  },

  async deleteDatabase(databaseId: string): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.DELETE_DATABASE, { databaseId });
    else mockStore.databases.deleteDatabase(databaseId);
    notifyDatabaseChanged(null);
  },

  async listProperties(databaseId: string): Promise<Property[]> {
    if (isTauriEnvironment()) {
      return invoke<Property[]>(IPC_COMMANDS.LIST_PROPERTIES, { databaseId });
    }
    return mockStore.databases.listProperties(databaseId);
  },

  async createProperty(input: CreatePropertyInput): Promise<Property> {
    const result = isTauriEnvironment()
      ? await invoke<Property>(IPC_COMMANDS.CREATE_PROPERTY, { input })
      : mockStore.databases.createProperty(input);
    notifyDatabaseChanged(input.databaseId);
    return result;
  },

  async createRelationProperty(input: CreateRelationPropertyInput): Promise<Property> {
    if (!isTauriEnvironment()) {
      throw new Error('Relation properties are available in the desktop app.');
    }
    const result = await invoke<Property>(IPC_COMMANDS.CREATE_RELATION_PROPERTY, { input });
    notifyDatabaseChanged(null);
    return result;
  },

  async createRollupProperty(input: CreateRollupPropertyInput): Promise<Property> {
    if (!isTauriEnvironment()) {
      throw new Error('Rollup properties are available in the desktop app.');
    }
    const result = await invoke<Property>(IPC_COMMANDS.CREATE_ROLLUP_PROPERTY, { input });
    notifyDatabaseChanged(input.databaseId);
    return result;
  },

  async updateProperty(propertyId: string, input: UpdatePropertyInput): Promise<Property> {
    const result = isTauriEnvironment()
      ? await invoke<Property>(IPC_COMMANDS.UPDATE_PROPERTY, { propertyId, input })
      : mockStore.databases.updateProperty(propertyId, input);
    notifyDatabaseChanged(result.databaseId);
    return result;
  },

  async deleteProperty(propertyId: string, databaseId: string): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.DELETE_PROPERTY, { propertyId });
    else mockStore.databases.deleteProperty(propertyId);
    notifyDatabaseChanged(databaseId);
  },

  async createRow(input: CreateRowInput): Promise<DatabaseRow> {
    const result = isTauriEnvironment()
      ? await invoke<DatabaseRow>(IPC_COMMANDS.CREATE_ROW, { input })
      : mockStore.databases.createRow(input);
    notifyDatabaseChanged(input.databaseId);
    return result;
  },

  async getRow(rowId: string): Promise<DatabaseRow> {
    if (isTauriEnvironment()) return invoke<DatabaseRow>(IPC_COMMANDS.GET_ROW, { rowId });
    return mockStore.databases.getRow(rowId);
  },

  async updateRow(rowId: string, input: UpdateRowInput): Promise<DatabaseRow> {
    const result = isTauriEnvironment()
      ? await invoke<DatabaseRow>(IPC_COMMANDS.UPDATE_ROW, { rowId, input })
      : mockStore.databases.updateRow(rowId, input);
    notifyDatabaseChanged(result.databaseId);
    return result;
  },

  async setRowRelation(
    rowId: string,
    propertyId: string,
    targetRowIds: string[],
  ): Promise<DatabaseRow> {
    if (!isTauriEnvironment()) {
      throw new Error('Relation properties are available in the desktop app.');
    }
    const result = await invoke<DatabaseRow>(IPC_COMMANDS.SET_ROW_RELATION, {
      rowId,
      propertyId,
      targetRowIds,
    });
    notifyDatabaseChanged(null);
    return result;
  },

  async deleteRow(rowId: string, databaseId: string): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.DELETE_ROW, { rowId });
    else mockStore.databases.deleteRow(rowId);
    notifyDatabaseChanged(databaseId);
  },

  async queryDatabaseRows(databaseId: string, query: QuerySpec): Promise<QueryResult> {
    const raw = isTauriEnvironment()
      ? await invoke<QueryResult>(IPC_COMMANDS.QUERY_DATABASE_ROWS, { databaseId, query })
      : mockStore.databases.queryRows(databaseId, query);
    // The wire format has plain numbers where the generated types say bigint.
    return {
      ...raw,
      total: Number(raw.total) as unknown as bigint,
      groups: raw.groups.map((g) => ({ ...g, count: Number(g.count) as unknown as bigint })),
    };
  },

  async listViews(databaseId: string): Promise<DatabaseView[]> {
    if (isTauriEnvironment())
      return invoke<DatabaseView[]>(IPC_COMMANDS.LIST_VIEWS, { databaseId });
    return mockStore.databases.listViews(databaseId);
  },

  async createView(input: CreateViewInput): Promise<DatabaseView> {
    const result = isTauriEnvironment()
      ? await invoke<DatabaseView>(IPC_COMMANDS.CREATE_VIEW, { input })
      : mockStore.databases.createView(input);
    notifyDatabaseChanged(input.databaseId);
    return result;
  },

  async updateView(viewId: string, input: UpdateViewInput): Promise<DatabaseView> {
    const result = isTauriEnvironment()
      ? await invoke<DatabaseView>(IPC_COMMANDS.UPDATE_VIEW, { viewId, input })
      : mockStore.databases.updateView(viewId, input);
    notifyDatabaseChanged(result.databaseId);
    return result;
  },

  async deleteView(viewId: string, databaseId: string): Promise<void> {
    if (isTauriEnvironment()) await invoke<void>(IPC_COMMANDS.DELETE_VIEW, { viewId });
    else mockStore.databases.deleteView(viewId);
    notifyDatabaseChanged(databaseId);
  },

  async duplicateView(viewId: string): Promise<DatabaseView> {
    const result = isTauriEnvironment()
      ? await invoke<DatabaseView>(IPC_COMMANDS.DUPLICATE_VIEW, { viewId })
      : mockStore.databases.duplicateView(viewId);
    notifyDatabaseChanged(result.databaseId);
    return result;
  },

  async ensureRowPage(rowId: string): Promise<Page> {
    if (isTauriEnvironment()) return invoke<Page>(IPC_COMMANDS.ENSURE_ROW_PAGE, { rowId });
    return mockStore.databases.ensureRowPage(rowId);
  },
};

// The Library is the References database, which reads the reference tables. Anything that adds,
// changes or removes references, their tags, collections or attachments therefore changes that
// database, so open tables, boards and galleries must reload.
const CHANGES_REFERENCES = [
  'createItem',
  'updateItem',
  'deleteItem',
  'addCreator',
  'removeCreator',
  'createCollection',
  'updateCollection',
  'deleteCollection',
  'createTag',
  'deleteTag',
  'deleteAttachment',
  'addItemByIdentifier',
  'executeImport',
  'importWholeLibrary',
  'createReferenceFromUnmatchedPdf',
  'matchUnmatchedPdf',
  'mergeReferences',
  'undoMerge',
  'acceptVerificationValue',
  'undoAcceptVerificationValue',
  'bulkUpdateStatus',
  'bulkDeleteItems',
  'bulkAddCollection',
  'bulkRemoveCollection',
  'bulkAddTag',
  'bulkRemoveTag',
] as const satisfies readonly (keyof typeof ipc)[];

for (const name of CHANGES_REFERENCES) {
  const original = ipc[name] as (...args: unknown[]) => Promise<unknown>;
  (ipc as Record<string, unknown>)[name] = async (...args: unknown[]) => {
    try {
      return await original.apply(ipc, args);
    } finally {
      notifyDatabaseChanged(null);
    }
  };
}

/** Told about a finished call, with what it was asked and what it gave back. Reads, never changes. */
export type IpcObserver = (name: string, args: unknown[], result: unknown) => void;

let observer: IpcObserver | null = null;

/** Lets one listener (the first-run tour) learn that a person did something. Null stops it. */
export function observeIpc(next: IpcObserver | null): void {
  observer = next;
}

// The calls the tour watches to know a step is done. Nothing else is wrapped.
const OBSERVED = [
  'createItem',
  'importPdf',
  'addItemByIdentifier',
  'createAnnotation',
  'updateAnnotation',
  'savePageYjsUpdate',
  'syncPageLinks',
  'createCanvasItems',
  'createCanvasConnectors',
  'startVerification',
  'backupNow',
] as const satisfies readonly (keyof typeof ipc)[];

for (const name of OBSERVED) {
  const original = ipc[name] as (...args: unknown[]) => Promise<unknown>;
  (ipc as Record<string, unknown>)[name] = async (...args: unknown[]) => {
    const result = await original.apply(ipc, args);
    try {
      observer?.(name, args, result);
    } catch (error) {
      console.warn('The tour could not read a finished call', error);
    }
    return result;
  };
}

if (typeof window !== 'undefined') {
  (window as unknown as { __notebarn_ipc: typeof ipc }).__notebarn_ipc = ipc;
}
