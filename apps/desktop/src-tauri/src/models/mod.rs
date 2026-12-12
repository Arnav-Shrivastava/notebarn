// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod app_info;
pub mod attachment;
pub mod canvas;
pub mod card;
pub mod database;
pub mod duplicate;
pub mod hlc;
pub mod import_export;
pub mod link;
pub mod page;
pub mod pdf_pipeline;
pub mod reference;
pub mod search;
pub mod settings;
pub mod sync;
pub mod workflow;
pub mod workspace;

pub use app_info::AppInfo;
pub use attachment::{
    Annotation, Attachment, BlobRecord, CreateAnnotationInput, UpdateAnnotationInput,
};
pub use canvas::{
    ApplyCanvasChangesInput, ApplyCanvasChangesResult, Canvas, CanvasConnector,
    CanvasConnectorPatch, CanvasContents, CanvasFromCollection, CanvasFromCollectionInput,
    CanvasItem, CanvasItemPatch, CanvasItemSignals, CanvasItemSourceState,
    CanvasItemYjsDocResponse, CanvasPlacementCheck, CompactCanvasItemYjsUpdatesInput,
    CreateCanvasConnectorsInput, CreateCanvasInput, CreateCanvasItemsInput, NewCanvasConnector,
    NewCanvasItem, SaveCanvasItemYjsUpdateInput, SourceStatus, StoreCanvasImageInput,
    StoredCanvasImage, TrashedCanvas, TrashedCanvasItems, UpdateCanvasInput,
};
pub use card::{CreateHighlightCardInput, HighlightCard, LibraryHighlightItem};
pub use database::*;
pub use duplicate::*;
pub use hlc::{generate_hlc, generate_uuidv7, now_rfc3339};
pub use import_export::*;
pub use link::*;
pub use page::*;
pub use pdf_pipeline::*;
pub use reference::{
    normalize_identifier, AddAttachmentInput, AddCreatorInput, AddNoteInput, Collection,
    CollectionItem, CollectionWithCount, CreateItemInput, Creator, ItemDetail, ItemSummary,
    ItemType, Reference, ReferenceIdentifier, ReferenceNote, ReferenceRelation, ReferenceTag,
    SavedView, Tag, TagWithCount, UpdateItemInput,
};
pub use search::*;
pub use settings::Setting;
pub use sync::SyncOp;
pub use workflow::*;
pub use workspace::{CreateWorkspaceInput, UpdateWorkspaceInput, Workspace};
