// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Canvas model: canvases, the items placed on them, the connectors between items and the
//! inputs the canvas commands take. See `docs/canvas-model.md`.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Item types a canvas can hold. `card` is a canvas-native rich-text card with its own Yjs text;
/// `note` is a card linked to a page (founder decision P-6).
pub const CANVAS_ITEM_TYPES: [&str; 11] = [
    "card",
    "note",
    "reference",
    "highlight",
    "image",
    "database_view",
    "section",
    "sticky",
    "shape",
    "text",
    "canvas",
];

/// What an item's `source_id` points at.
pub const CANVAS_SOURCE_TYPES: [&str; 6] = [
    "reference",
    "annotation",
    "page",
    "database",
    "canvas",
    "blob",
];

/// The nine colour names of the `--hl-*` design tokens.
pub const CANVAS_COLORS: [&str; 9] = [
    "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red",
];

pub const CANVAS_SHAPES: [&str; 4] = ["rectangle", "rounded", "ellipse", "diamond"];
pub const CANVAS_SECTION_LAYOUTS: [&str; 4] = ["free", "grid", "list", "mindmap"];
pub const CANVAS_TEXT_SIZES: [&str; 4] = ["small", "medium", "large", "heading"];

pub const CONNECTOR_SIDES: [&str; 5] = ["auto", "top", "right", "bottom", "left"];
pub const CONNECTOR_ROUTES: [&str; 3] = ["curve", "straight", "elbow"];
pub const CONNECTOR_ARROWS: [&str; 3] = ["none", "arrow", "dot"];
pub const CONNECTOR_LINE_STYLES: [&str; 2] = ["solid", "dashed"];

/// Longest plain-text preview kept for an unmounted card, in characters.
pub const TEXT_PREVIEW_MAX_CHARS: usize = 2000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Canvas {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub description: Option<String>,
    /// Saved pan and zoom, JSON `{x, y, zoom}`.
    pub viewport: Option<String>,
    pub icon: Option<String>,
    /// Fractional index; sidebar order.
    pub order_key: String,
    /// JSON object: snap, grid, minimap and later per-canvas choices.
    pub settings: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasItem {
    pub id: String,
    pub workspace_id: String,
    pub canvas_id: String,
    pub item_type: String,
    pub source_id: Option<String>,
    pub source_type: Option<String>,
    /// JSON copy of what the card shows from its source, so it stays readable when the
    /// source is gone.
    pub source_snapshot: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub content: Option<String>,
    pub style: Option<String>,
    /// Fractional index; z-order, ties broken by `id`.
    pub order_key: String,
    /// The section this item belongs to.
    pub parent_item_id: Option<String>,
    pub group_id: Option<String>,
    pub is_locked: bool,
    /// Plain text kept by the webview for unmounted cards, export and search.
    pub text_preview: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasConnector {
    pub id: String,
    pub workspace_id: String,
    pub canvas_id: String,
    pub from_item_id: String,
    pub to_item_id: String,
    pub from_side: String,
    pub to_side: String,
    pub route: String,
    pub label: Option<String>,
    pub arrow_start: String,
    pub arrow_end: String,
    pub line_style: String,
    pub color: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub hlc: String,
}

/// Everything needed to draw one canvas, in one call.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasContents {
    pub canvas: Canvas,
    /// Live items in z-order (`order_key`, then `id`).
    pub items: Vec<CanvasItem>,
    /// Live connectors whose two items are live.
    pub connectors: Vec<CanvasConnector>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateCanvasInput {
    pub workspace_id: String,
    pub name: String,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
    #[ts(type = "string | null", optional)]
    pub icon: Option<String>,
    #[ts(type = "string | null", optional)]
    pub order_key: Option<String>,
}

/// Fields left out are unchanged. An empty string clears `description` and `icon`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCanvasInput {
    #[ts(type = "string | null", optional)]
    pub name: Option<String>,
    #[ts(type = "string | null", optional)]
    pub description: Option<String>,
    #[ts(type = "string | null", optional)]
    pub icon: Option<String>,
    #[ts(type = "string | null", optional)]
    pub viewport: Option<String>,
    #[ts(type = "string | null", optional)]
    pub order_key: Option<String>,
    #[ts(type = "string | null", optional)]
    pub settings: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NewCanvasItem {
    /// Optional so the webview can place an item optimistically under its final id.
    #[ts(type = "string | null", optional)]
    pub id: Option<String>,
    pub item_type: String,
    #[ts(type = "string | null", optional)]
    pub source_id: Option<String>,
    #[ts(type = "string | null", optional)]
    pub source_type: Option<String>,
    #[ts(type = "string | null", optional)]
    pub source_snapshot: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[ts(type = "string | null", optional)]
    pub content: Option<String>,
    #[ts(type = "string | null", optional)]
    pub style: Option<String>,
    #[ts(type = "string | null", optional)]
    pub order_key: Option<String>,
    #[ts(type = "string | null", optional)]
    pub parent_item_id: Option<String>,
    #[ts(type = "string | null", optional)]
    pub group_id: Option<String>,
    #[ts(type = "boolean | null", optional)]
    pub is_locked: Option<bool>,
    #[ts(type = "string | null", optional)]
    pub text_preview: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateCanvasItemsInput {
    pub workspace_id: String,
    pub canvas_id: String,
    pub items: Vec<NewCanvasItem>,
}

/// One row of a batch update. Fields left out are unchanged; an empty string clears
/// `parent_item_id`, `group_id`, `style`, `content`, `text_preview` and `source_snapshot`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasItemPatch {
    pub id: String,
    #[ts(type = "number | null", optional)]
    pub x: Option<f64>,
    #[ts(type = "number | null", optional)]
    pub y: Option<f64>,
    #[ts(type = "number | null", optional)]
    pub width: Option<f64>,
    #[ts(type = "number | null", optional)]
    pub height: Option<f64>,
    #[ts(type = "string | null", optional)]
    pub order_key: Option<String>,
    #[ts(type = "string | null", optional)]
    pub parent_item_id: Option<String>,
    #[ts(type = "string | null", optional)]
    pub group_id: Option<String>,
    #[ts(type = "boolean | null", optional)]
    pub is_locked: Option<bool>,
    #[ts(type = "string | null", optional)]
    pub style: Option<String>,
    #[ts(type = "string | null", optional)]
    pub content: Option<String>,
    #[ts(type = "string | null", optional)]
    pub text_preview: Option<String>,
    #[ts(type = "string | null", optional)]
    pub source_snapshot: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NewCanvasConnector {
    #[ts(type = "string | null", optional)]
    pub id: Option<String>,
    pub from_item_id: String,
    pub to_item_id: String,
    #[ts(type = "string | null", optional)]
    pub from_side: Option<String>,
    #[ts(type = "string | null", optional)]
    pub to_side: Option<String>,
    #[ts(type = "string | null", optional)]
    pub route: Option<String>,
    #[ts(type = "string | null", optional)]
    pub label: Option<String>,
    #[ts(type = "string | null", optional)]
    pub arrow_start: Option<String>,
    #[ts(type = "string | null", optional)]
    pub arrow_end: Option<String>,
    #[ts(type = "string | null", optional)]
    pub line_style: Option<String>,
    #[ts(type = "string | null", optional)]
    pub color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CreateCanvasConnectorsInput {
    pub workspace_id: String,
    pub canvas_id: String,
    pub connectors: Vec<NewCanvasConnector>,
}

/// One connector change. An empty string clears `label` and `color`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasConnectorPatch {
    pub id: String,
    #[ts(type = "string | null", optional)]
    pub from_item_id: Option<String>,
    #[ts(type = "string | null", optional)]
    pub to_item_id: Option<String>,
    #[ts(type = "string | null", optional)]
    pub from_side: Option<String>,
    #[ts(type = "string | null", optional)]
    pub to_side: Option<String>,
    #[ts(type = "string | null", optional)]
    pub route: Option<String>,
    #[ts(type = "string | null", optional)]
    pub label: Option<String>,
    #[ts(type = "string | null", optional)]
    pub arrow_start: Option<String>,
    #[ts(type = "string | null", optional)]
    pub arrow_end: Option<String>,
    #[ts(type = "string | null", optional)]
    pub line_style: Option<String>,
    #[ts(type = "string | null", optional)]
    pub color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SaveCanvasItemYjsUpdateInput {
    pub workspace_id: String,
    pub item_id: String,
    pub update_binary: Vec<u8>,
    #[ts(type = "string | null", optional)]
    pub plain_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasItemYjsDocResponse {
    pub item_id: String,
    pub snapshot: Option<Vec<u8>>,
    pub updates: Vec<Vec<u8>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CompactCanvasItemYjsUpdatesInput {
    pub workspace_id: String,
    pub item_id: String,
    pub doc_binary: Vec<u8>,
    #[ts(type = "Array<number> | null", optional)]
    pub state_vector: Option<Vec<u8>>,
    #[ts(type = "string | null", optional)]
    pub plain_text: Option<String>,
}

/// Whether an item's source can be shown. Computed on read, never stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum SourceStatus {
    /// The source is live.
    Ok,
    /// The source is in the Trash and can be restored.
    InTrash,
    /// The source was deleted for good, or never existed.
    Missing,
}

/// The status of one item's source, with the snapshot as it is after this resolve.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasItemSourceState {
    pub item_id: String,
    pub status: SourceStatus,
    pub source_snapshot: Option<String>,
    /// True when this resolve refreshed the stored snapshot from a changed source.
    pub snapshot_refreshed: bool,
}

/// What "Canvas from collection" does (prompt 4.6, R3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasFromCollectionInput {
    pub workspace_id: String,
    pub collection_id: String,
    /// Include the papers of the collection's sub-collections.
    pub include_subcollections: bool,
    /// Put each paper in its own section with its highlights as cards.
    pub include_highlights: bool,
}

/// The canvas a collection made, and what went on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasFromCollection {
    pub canvas: Canvas,
    #[ts(type = "number")]
    pub paper_count: i64,
    #[ts(type = "number")]
    pub highlight_count: i64,
}

/// What the source of a canvas item says about it, for layout suggestions (prompt 4.5, R4):
/// the names of the tags on its paper and the other items on the same canvas whose sources are
/// linked to it. Items with neither are left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasItemSignals {
    pub item_id: String,
    pub tags: Vec<String>,
    pub linked_item_ids: Vec<String>,
}

/// Whether a canvas can be placed inside another one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CanvasPlacementCheck {
    pub allowed: bool,
    pub message: Option<String>,
}

/// A canvas in the Trash, with the number of items on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TrashedCanvas {
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    pub deleted_at: String,
    #[ts(type = "number")]
    pub item_count: i64,
}

/// One step the canvas takes, written in one transaction (an undo or redo, a paste, a delete).
///
/// `put_items` and `put_connectors` carry the whole row as it should be after the step. A row
/// that does not exist is created under the id given; one that is in the Trash is restored; a
/// live one is overwritten. Fields left out are cleared, not kept. An item's type and source never
/// change. Deleting is a soft delete. Nothing happens unless every part is valid.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ApplyCanvasChangesInput {
    pub workspace_id: String,
    pub canvas_id: String,
    pub put_items: Vec<NewCanvasItem>,
    pub delete_item_ids: Vec<String>,
    pub put_connectors: Vec<NewCanvasConnector>,
    pub delete_connector_ids: Vec<String>,
    /// Card text for items created in this step (a paste or duplicate): the Yjs state of the
    /// source card, saved as the new card's first update.
    pub card_text: Vec<SaveCanvasItemYjsUpdateInput>,
    /// Why rows are being hidden: `user` (the default) lists them in the Trash; `undo` (the
    /// person undid the creation of these rows) hides them without a Trash entry.
    #[ts(type = "string | null", optional)]
    pub delete_kind: Option<String>,
}

/// The rows an applied step wrote, as they are now (new HLCs and timestamps).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ApplyCanvasChangesResult {
    pub items: Vec<CanvasItem>,
    pub connectors: Vec<CanvasConnector>,
}

/// Items and connectors deleted from a canvas in one step. One delete is one Trash entry, however
/// many items it took.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TrashedCanvasItems {
    pub canvas_id: String,
    pub canvas_name: String,
    /// When the step ran. With the canvas id, it names the entry.
    pub deleted_at: String,
    #[ts(type = "number")]
    pub item_count: i64,
    #[ts(type = "number")]
    pub connector_count: i64,
    /// Up to three short descriptions of what was deleted, for the list.
    pub titles: Vec<String>,
}

/// An image to put on a canvas: its bytes, as read from a file or the clipboard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StoreCanvasImageInput {
    pub workspace_id: String,
    pub filename: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

/// An image kept in the content-addressed blob store. The canvas item links to `blob_id`; the
/// bytes are never inside the item or a Yjs document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct StoredCanvasImage {
    pub blob_id: String,
    pub mime_type: String,
    #[ts(type = "number")]
    pub byte_size: i64,
    /// True when the same image was already in the store (the same bytes are never stored twice).
    pub already_stored: bool,
}
