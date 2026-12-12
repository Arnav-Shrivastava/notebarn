// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

use crate::db::paths::DbPaths;
use crate::db::{Db, IntegrityCheckResult};
use crate::error::{AppError, UserSafeError};
use crate::exporters::library_archive::LibraryExportSummary;
use crate::migrations::max_known_version;
use crate::models::{
    AddCreatorInput, AddNoteInput, Annotation, AppInfo, Attachment, AttachmentStatus,
    BackgroundJob, BackgroundWorkStatus, Backlink, BrokenLink, Collection, CollectionWithCount,
    CompactPageYjsUpdatesInput, CreateAnnotationInput, CreateHighlightCardInput, CreateItemInput,
    CreatePageFromTemplateInput, CreatePageInput, CreatePageVersionInput, CreateSavedSearchInput,
    CreateWorkspaceInput, Creator, DismissDuplicateInput, DuplicateDismissal, DuplicateGroup,
    GraphData, HighlightCard, ImportPreview, ImportReport, InstitutionalProxyConfig, ItemDetail,
    ItemSummary, LibraryHighlightItem, MergeLogEntry, MergeReferencesInput, MergeResult, OcrConfig,
    OpenAccessPdfResult, Page, PageVersion, PageVersionSummary, PageYjsDocResponse, PdfSearchHit,
    RebuildIndexReport, RecentSearch, Reference, ReferenceNote, SavePageYjsUpdateInput,
    SavedSearch, SearchFilters, SearchIndexStatus, SearchIntegrityReport, SearchQueryInput,
    SearchResponse, SearchScope, SyncPageLinksInput, SyncPageLinksResult, Tag, TagWithCount,
    UnlinkedMention, UnmatchedPdf, UpdateAnnotationInput, UpdateItemInput, UpdatePageInput,
    UpdateSavedSearchInput, UpdateWorkspaceInput, WatchedFolderConfig, Workspace,
};
use crate::picked::{PathPurpose, PickedPaths};
use crate::reader::watcher::ScanSummary;
use rusqlite::OptionalExtension;
use tauri::State;

#[tauri::command]
pub async fn create_workspace(
    db: State<'_, Db>,
    input: CreateWorkspaceInput,
) -> Result<Workspace, UserSafeError> {
    if input.name.trim().is_empty() {
        return Err(AppError::Validation("Workspace name cannot be empty".to_string()).into());
    }

    crate::db::workspaces::create_workspace(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn list_workspaces(db: State<'_, Db>) -> Result<Vec<Workspace>, UserSafeError> {
    crate::db::workspaces::list_workspaces(&db).map_err(Into::into)
}

#[tauri::command]
pub async fn get_workspace(db: State<'_, Db>, id: String) -> Result<Workspace, UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Workspace ID cannot be empty".to_string()).into());
    }

    crate::db::workspaces::get_workspace(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_workspace(
    db: State<'_, Db>,
    id: String,
    input: UpdateWorkspaceInput,
) -> Result<Workspace, UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Workspace ID cannot be empty".to_string()).into());
    }
    if let Some(ref name) = input.name {
        if name.trim().is_empty() {
            return Err(AppError::Validation("Workspace name cannot be empty".to_string()).into());
        }
    }

    crate::db::workspaces::update_workspace(&db, &id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_workspace(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Workspace ID cannot be empty".to_string()).into());
    }

    crate::db::workspaces::delete_workspace(&db, &id).map_err(Into::into)
}

/// What a new page must have. A title is not required: the "+" in the sidebar makes a page with no
/// title, and every screen shows "Untitled" until the person types one.
pub fn check_new_page(input: &CreatePageInput) -> Result<(), AppError> {
    if input.workspace_id.trim().is_empty() {
        return Err(AppError::Validation(
            "Workspace ID cannot be empty".to_string(),
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn create_page(db: State<'_, Db>, input: CreatePageInput) -> Result<Page, UserSafeError> {
    check_new_page(&input)?;

    crate::db::pages::create_page(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn list_pages(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<Page>, UserSafeError> {
    if workspace_id.trim().is_empty() {
        return Err(AppError::Validation("Workspace ID cannot be empty".to_string()).into());
    }

    crate::db::pages::list_pages(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_page(db: State<'_, Db>, id: String) -> Result<Page, UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }

    crate::db::pages::get_page(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_page(
    db: State<'_, Db>,
    id: String,
    input: UpdatePageInput,
) -> Result<Page, UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }

    crate::db::pages::update_page(&db, &id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_page(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }

    crate::db::pages::delete_page(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_page(db: State<'_, Db>, id: String) -> Result<Page, UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }

    crate::db::pages::restore_page(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn list_trash(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<Page>, UserSafeError> {
    if workspace_id.trim().is_empty() {
        return Err(AppError::Validation("Workspace ID cannot be empty".to_string()).into());
    }

    crate::db::pages::list_trash(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_page_permanent(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }

    crate::db::pages::delete_page_permanent(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn save_page_yjs_update(
    db: State<'_, Db>,
    input: SavePageYjsUpdateInput,
) -> Result<(), UserSafeError> {
    crate::db::pages::save_page_yjs_update(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_page_yjs_doc(
    db: State<'_, Db>,
    page_id: String,
) -> Result<PageYjsDocResponse, UserSafeError> {
    if page_id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }
    crate::db::pages::get_page_yjs_doc(&db, &page_id).map_err(Into::into)
}

#[tauri::command]
pub async fn compact_page_yjs_updates(
    db: State<'_, Db>,
    input: CompactPageYjsUpdatesInput,
) -> Result<(), UserSafeError> {
    crate::db::pages::compact_page_yjs_updates(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn create_page_version(
    db: State<'_, Db>,
    input: CreatePageVersionInput,
) -> Result<PageVersion, UserSafeError> {
    crate::db::pages::create_page_version(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn list_page_versions(
    db: State<'_, Db>,
    page_id: String,
) -> Result<Vec<PageVersionSummary>, UserSafeError> {
    if page_id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }
    crate::db::pages::list_page_versions(&db, &page_id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_page_version(
    db: State<'_, Db>,
    version_id: String,
) -> Result<PageVersion, UserSafeError> {
    if version_id.trim().is_empty() {
        return Err(AppError::Validation("Version ID cannot be empty".to_string()).into());
    }
    crate::db::pages::get_page_version(&db, &version_id).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_page_version(
    db: State<'_, Db>,
    version_id: String,
) -> Result<Page, UserSafeError> {
    if version_id.trim().is_empty() {
        return Err(AppError::Validation("Version ID cannot be empty".to_string()).into());
    }
    crate::db::pages::restore_page_version(&db, &version_id).map_err(Into::into)
}

#[tauri::command]
pub async fn duplicate_page(
    db: State<'_, Db>,
    page_id: String,
    target_parent_page_id: Option<String>,
) -> Result<Page, UserSafeError> {
    if page_id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }
    crate::db::pages::duplicate_page(&db, &page_id, target_parent_page_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_page_from_template(
    db: State<'_, Db>,
    input: CreatePageFromTemplateInput,
) -> Result<Page, UserSafeError> {
    crate::db::pages::create_page_from_template(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_app_info() -> Result<AppInfo, UserSafeError> {
    Ok(AppInfo {
        name: "Notebarn".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        db_version: max_known_version(),
        os: std::env::consts::OS.to_string(),
    })
}

#[tauri::command]
pub async fn run_integrity_check(db: State<'_, Db>) -> Result<IntegrityCheckResult, UserSafeError> {
    db.run_integrity_check().map_err(Into::into)
}

#[tauri::command]
pub async fn create_item(
    db: State<'_, Db>,
    input: CreateItemInput,
) -> Result<ItemDetail, UserSafeError> {
    crate::db::references::create_item(&db, input).map_err(Into::into)
}

/// Adds a PDF to the library. The page sends the PDF's bytes as the raw request body, and the
/// workspace, title and file name in the import header.
#[tauri::command]
pub async fn import_pdf(
    db: State<'_, Db>,
    request: tauri::ipc::Request<'_>,
) -> Result<ItemDetail, UserSafeError> {
    use crate::db::pdf_import::{ImportPdfInput, IMPORT_PDF_HEADER};
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::Validation(
            "The PDF did not reach the library. Try adding it again.".to_string(),
        )
        .into());
    };
    let header = request
        .headers()
        .get(IMPORT_PDF_HEADER)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    crate::db::pdf_import::import_pdf(&db, ImportPdfInput::from_header(header), bytes)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn get_item(db: State<'_, Db>, id: String) -> Result<ItemDetail, UserSafeError> {
    crate::db::references::get_item(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_item(
    db: State<'_, Db>,
    id: String,
    input: UpdateItemInput,
) -> Result<ItemDetail, UserSafeError> {
    crate::db::references::update_item(&db, &id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_item(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::references::delete_item(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn list_items(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<ItemSummary>, UserSafeError> {
    crate::db::references::list_items(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn add_creator(
    db: State<'_, Db>,
    reference_id: String,
    input: AddCreatorInput,
) -> Result<Creator, UserSafeError> {
    crate::db::references::add_creator(&db, &reference_id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn remove_creator(db: State<'_, Db>, creator_id: String) -> Result<(), UserSafeError> {
    crate::db::references::remove_creator(&db, &creator_id).map_err(Into::into)
}

#[tauri::command]
pub async fn set_item_collections(
    db: State<'_, Db>,
    reference_id: String,
    collection_ids: Vec<String>,
) -> Result<(), UserSafeError> {
    crate::db::references::set_item_collections(&db, &reference_id, &collection_ids)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn set_item_tags(
    db: State<'_, Db>,
    reference_id: String,
    tags: Vec<String>,
) -> Result<Vec<Tag>, UserSafeError> {
    crate::db::references::set_item_tags(&db, &reference_id, &tags).map_err(Into::into)
}

#[tauri::command]
pub async fn resolve_identifier(
    db: State<'_, Db>,
    raw_input: String,
    custom_settings: Option<crate::resolvers::types::ResolverSettings>,
) -> Result<crate::resolvers::types::ResolvedMetadata, UserSafeError> {
    let parsed = crate::identifiers::parse_identifier(&raw_input).ok_or_else(|| {
        AppError::Validation(format!(
            "Could not recognize any valid identifier in: {}",
            raw_input
        ))
    })?;

    let settings = match custom_settings {
        Some(s) => s,
        None => crate::db::settings::get_resolver_settings(&db).unwrap_or_default(),
    };

    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );

    crate::resolvers::resolve_identifier_with_transport(Some(&db), &transport, &parsed, &settings)
        .await
        .map_err(Into::into)
}

/// What this paper cites that the library does not have, from OpenAlex's list for its DOI. Free:
/// no AI. Runs only when the person asks.
#[tauri::command]
pub async fn find_cited_references(
    db: State<'_, Db>,
    reference_id: String,
) -> Result<crate::cited::CitedLookup, UserSafeError> {
    let settings = crate::db::settings::get_resolver_settings(&db).unwrap_or_default();
    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );
    crate::cited::find(&db, &transport, &settings, &reference_id)
        .await
        .map_err(Into::into)
}

/// Compares entries read from a paper's own reference list with the library. Local: no request.
#[tauri::command]
pub async fn compare_listed_references(
    db: State<'_, Db>,
    workspace_id: String,
    entries: Vec<crate::ai::reading::ListedReference>,
) -> Result<crate::cited::CitedLookup, UserSafeError> {
    let works = entries
        .into_iter()
        .enumerate()
        .map(|(i, e)| crate::cited::CitedWork {
            key: format!("entry-{i}"),
            title: e.title,
            authors: e.authors,
            year: e.year,
            doi: e.doi,
            from: crate::cited::CitedFrom::PaperList,
        })
        .collect();
    db.with_reader(|conn| crate::cited::compare(conn, &workspace_id, works))
        .map_err(Into::into)
}

/// Adds a cited work to the library, unless it is already there.
#[tauri::command]
pub async fn add_cited_reference(
    db: State<'_, Db>,
    workspace_id: String,
    work: crate::cited::CitedWork,
) -> Result<crate::cited::AddCitedResult, UserSafeError> {
    crate::cited::add(&db, &workspace_id, &work).map_err(Into::into)
}

/// Adds the chosen candidates of a find-and-collect table to the library. Only runs when the
/// person asks. A paper already in the library is not added again. This is not an AI action: it
/// needs no AI and uses the same scholarly services as adding a paper by DOI.
#[tauri::command]
pub async fn add_collect_candidates(
    db: State<'_, Db>,
    workspace_id: String,
    database_id: String,
    row_ids: Vec<String>,
) -> Result<Vec<crate::ai::collect::AddedCandidate>, UserSafeError> {
    let settings = crate::db::settings::get_resolver_settings(&db).unwrap_or_default();
    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );
    crate::ai::collect::staging::add(&db, &transport, &workspace_id, &database_id, &row_ids)
        .await
        .map_err(Into::into)
}

/// Marks the chosen candidates "Dismissed". Nothing is deleted.
#[tauri::command]
pub async fn dismiss_collect_candidates(
    db: State<'_, Db>,
    database_id: String,
    row_ids: Vec<String>,
) -> Result<u32, UserSafeError> {
    crate::ai::collect::staging::dismiss(&db, &database_id, &row_ids).map_err(Into::into)
}

#[tauri::command]
pub async fn get_resolver_settings(
    db: State<'_, Db>,
) -> Result<crate::resolvers::types::ResolverSettings, UserSafeError> {
    crate::db::settings::get_resolver_settings(&db).map_err(Into::into)
}

#[tauri::command]
pub async fn save_resolver_settings(
    db: State<'_, Db>,
    settings: crate::resolvers::types::ResolverSettings,
) -> Result<(), UserSafeError> {
    crate::db::settings::save_resolver_settings(&db, &settings).map_err(Into::into)
}

#[tauri::command]
pub async fn add_item_by_identifier(
    db: State<'_, Db>,
    workspace_id: String,
    raw_input: String,
    custom_settings: Option<crate::resolvers::types::ResolverSettings>,
) -> Result<crate::queue::AddItemResult, UserSafeError> {
    let settings = match custom_settings {
        Some(s) => s,
        None => crate::db::settings::get_resolver_settings(&db).unwrap_or_default(),
    };

    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );

    crate::queue::add_item_by_identifier(&db, &workspace_id, &raw_input, Some(settings), &transport)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_metadata_jobs(
    db: State<'_, Db>,
    limit: Option<usize>,
) -> Result<Vec<crate::queue::MetadataJob>, UserSafeError> {
    let l = limit.unwrap_or(50);
    db.with_reader(|conn| crate::queue::list_pending_jobs(conn, l))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn process_metadata_queue(
    db: State<'_, Db>,
    limit: Option<usize>,
) -> Result<crate::queue::ProcessJobsSummary, UserSafeError> {
    let settings = crate::db::settings::get_resolver_settings(&db).unwrap_or_default();
    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );
    let l = limit.unwrap_or(10);
    crate::queue::process_queue(&db, &transport, &settings, l)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_collections(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<CollectionWithCount>, UserSafeError> {
    crate::db::references::list_collections(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_collection(
    db: State<'_, Db>,
    workspace_id: String,
    name: String,
    parent_id: Option<String>,
) -> Result<Collection, UserSafeError> {
    crate::db::references::create_collection(&db, &workspace_id, &name, parent_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn update_collection(
    db: State<'_, Db>,
    id: String,
    name: Option<String>,
    parent_id: Option<Option<String>>,
) -> Result<Collection, UserSafeError> {
    crate::db::references::update_collection(&db, &id, name, parent_id).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_collection(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::references::delete_collection(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn list_tags(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<TagWithCount>, UserSafeError> {
    crate::db::references::list_tags(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_tag(
    db: State<'_, Db>,
    workspace_id: String,
    name: String,
    color: Option<String>,
) -> Result<Tag, UserSafeError> {
    crate::db::references::create_tag(&db, &workspace_id, &name, color).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_tag(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::references::delete_tag(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_attachment(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::references::delete_attachment(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_attachment_bytes(
    db: State<'_, Db>,
    attachment_id: String,
) -> Result<Vec<u8>, UserSafeError> {
    let path = db.with_reader(|conn| {
        crate::filestore::resolve_attachment_disk_path(
            &db.paths().library_dir,
            conn,
            &attachment_id,
        )
    })?;
    std::fs::read(&path).map_err(|e| AppError::Io(e).into())
}

#[tauri::command]
pub async fn get_attachment_path(
    db: State<'_, Db>,
    attachment_id: String,
) -> Result<String, UserSafeError> {
    let path = db.with_reader(|conn| {
        crate::filestore::resolve_attachment_disk_path(
            &db.paths().library_dir,
            conn,
            &attachment_id,
        )
    })?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn create_annotation(
    db: State<'_, Db>,
    input: CreateAnnotationInput,
) -> Result<Annotation, UserSafeError> {
    crate::db::annotations::create_annotation(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn list_annotations(
    db: State<'_, Db>,
    attachment_id: String,
) -> Result<Vec<Annotation>, UserSafeError> {
    crate::db::annotations::list_annotations(&db, &attachment_id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_annotation(db: State<'_, Db>, id: String) -> Result<Annotation, UserSafeError> {
    crate::db::annotations::get_annotation(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_annotation(
    db: State<'_, Db>,
    id: String,
    input: UpdateAnnotationInput,
) -> Result<Annotation, UserSafeError> {
    crate::db::annotations::update_annotation(&db, &id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_annotation(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::annotations::delete_annotation(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_card(
    db: State<'_, Db>,
    input: CreateHighlightCardInput,
) -> Result<HighlightCard, UserSafeError> {
    crate::db::cards::create_card(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn list_cards(
    db: State<'_, Db>,
    reference_id: Option<String>,
    page_id: Option<String>,
) -> Result<Vec<HighlightCard>, UserSafeError> {
    crate::db::cards::list_cards(&db, reference_id.as_deref(), page_id.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn get_card(db: State<'_, Db>, id: String) -> Result<HighlightCard, UserSafeError> {
    crate::db::cards::get_card(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_card(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::cards::delete_card(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn list_all_annotations(
    db: State<'_, Db>,
) -> Result<Vec<LibraryHighlightItem>, UserSafeError> {
    crate::db::cards::list_all_annotations(&db).map_err(Into::into)
}

#[tauri::command]
pub async fn check_attachment_status(
    db: State<'_, Db>,
    attachment_id: String,
) -> Result<AttachmentStatus, UserSafeError> {
    db.with_reader(|conn| {
        crate::filestore::check_attachment_status(conn, &db.paths().library_dir, &attachment_id)
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn enqueue_pdf_job(
    db: State<'_, Db>,
    workspace_id: String,
    job_type: String,
    entity_id: String,
    priority: i32,
    payload_json: String,
) -> Result<BackgroundJob, UserSafeError> {
    db.with_writer(|conn| {
        crate::queue::background::enqueue_pdf_job(
            conn,
            &workspace_id,
            &job_type,
            &entity_id,
            priority,
            &payload_json,
        )
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn list_background_jobs(
    db: State<'_, Db>,
    workspace_id: String,
    status_filter: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<BackgroundJob>, UserSafeError> {
    db.with_reader(|conn| {
        crate::queue::background::list_background_jobs(
            conn,
            &workspace_id,
            status_filter.as_deref(),
            limit.unwrap_or(50),
        )
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn get_background_job(
    db: State<'_, Db>,
    job_id: String,
) -> Result<BackgroundJob, UserSafeError> {
    db.with_reader(|conn| crate::queue::background::get_background_job(conn, &job_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn cancel_background_job(db: State<'_, Db>, job_id: String) -> Result<(), UserSafeError> {
    db.with_writer(|conn| crate::queue::background::cancel_background_job(conn, &job_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn retry_background_job(db: State<'_, Db>, job_id: String) -> Result<(), UserSafeError> {
    db.with_writer(|conn| crate::queue::background::retry_background_job(conn, &job_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn process_next_pdf_job(
    db: State<'_, Db>,
) -> Result<Option<BackgroundJob>, UserSafeError> {
    crate::queue::background::process_next_pdf_job(&db).map_err(Into::into)
}

#[tauri::command]
pub async fn get_background_work_status(
    db: State<'_, Db>,
    control: State<'_, std::sync::Arc<crate::queue::control::WorkerControl>>,
) -> Result<BackgroundWorkStatus, UserSafeError> {
    crate::queue::worker::status(&db, &control).map_err(Into::into)
}

#[tauri::command]
pub async fn set_background_work_paused(
    db: State<'_, Db>,
    control: State<'_, std::sync::Arc<crate::queue::control::WorkerControl>>,
    paused: bool,
) -> Result<BackgroundWorkStatus, UserSafeError> {
    crate::queue::worker::set_paused(&db, &control, paused).map_err(Into::into)
}

#[tauri::command]
pub async fn dismiss_background_work_notice(db: State<'_, Db>) -> Result<(), UserSafeError> {
    crate::db::settings::set_global_flag(&db, crate::queue::worker::NOTICE_SETTING, true)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn resume_interrupted_jobs(db: State<'_, Db>) -> Result<usize, UserSafeError> {
    db.with_writer(|conn| crate::queue::background::resume_interrupted_jobs(conn))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn search_pdf_pages(
    db: State<'_, Db>,
    workspace_id: String,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<PdfSearchHit>, UserSafeError> {
    db.with_reader(|conn| {
        crate::queue::background::search_pdf_pages(conn, &workspace_id, &query, limit.unwrap_or(20))
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn get_page_thumbnail(
    db: State<'_, Db>,
    content_hash: String,
    page_number: i32,
) -> Result<String, UserSafeError> {
    let path = crate::reader::thumbnail::get_or_generate_thumbnail(
        &db.paths().library_dir,
        &content_hash,
        page_number,
        None,
    )?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn get_ocr_config(db: State<'_, Db>) -> Result<OcrConfig, UserSafeError> {
    db.with_reader(crate::reader::ocr::get_ocr_config)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_ocr_config(db: State<'_, Db>, config: OcrConfig) -> Result<(), UserSafeError> {
    db.with_writer(|conn| crate::reader::ocr::save_ocr_config(conn, &config))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn get_available_ocr_languages() -> Result<Vec<String>, UserSafeError> {
    Ok(crate::reader::ocr::get_available_languages())
}

/// Queues the reading of a file's scanned pages. The background worker reads them, one page at a
/// time, with progress, pause and cancel; this returns at once.
#[tauri::command]
pub async fn run_ocr_for_attachment(
    db: State<'_, Db>,
    attachment_id: String,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| {
        let workspace_id: String = conn
            .query_row(
                "SELECT workspace_id FROM attachment WHERE id = ?1 AND deleted_at IS NULL",
                rusqlite::params![attachment_id],
                |r| r.get(0),
            )
            .map_err(|_| crate::error::AppError::NotFound {
                entity: "attachment",
                id: attachment_id.clone(),
            })?;
        let already: i64 = conn.query_row(
            "SELECT count(*) FROM background_job              WHERE entity_id = ?1 AND job_type = 'ocr' AND status IN ('queued', 'running')",
            rusqlite::params![attachment_id],
            |r| r.get(0),
        )?;
        if already == 0 {
            crate::queue::background::enqueue_pdf_job(
                conn,
                &workspace_id,
                "ocr",
                &attachment_id,
                0,
                "{}",
            )?;
        }
        Ok(())
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn get_watched_folder_config(
    db: State<'_, Db>,
) -> Result<WatchedFolderConfig, UserSafeError> {
    db.with_reader(crate::reader::watcher::get_watched_folder_config)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn scan_watched_folders(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<ScanSummary, UserSafeError> {
    let config = db.with_reader(crate::reader::watcher::get_watched_folder_config)?;

    if !config.enabled {
        return Ok(ScanSummary {
            discovered: 0,
            matched: 0,
            unmatched: 0,
            duplicates: 0,
        });
    }

    let mut total = ScanSummary {
        discovered: 0,
        matched: 0,
        unmatched: 0,
        duplicates: 0,
    };

    for folder_str in &config.folders {
        let folder_path = std::path::PathBuf::from(folder_str);
        let summary = db.with_writer(|conn| {
            crate::reader::watcher::scan_folder(
                conn,
                &db.paths().library_dir,
                &workspace_id,
                &folder_path,
            )
        })?;
        total.discovered += summary.discovered;
        total.matched += summary.matched;
        total.unmatched += summary.unmatched;
        total.duplicates += summary.duplicates;
    }

    Ok(total)
}

#[tauri::command]
pub async fn list_unmatched_pdfs(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<UnmatchedPdf>, UserSafeError> {
    db.with_reader(|conn| crate::reader::watcher::list_unmatched_pdfs(conn, &workspace_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn match_unmatched_pdf(
    db: State<'_, Db>,
    unmatched_id: String,
    reference_id: String,
) -> Result<Attachment, UserSafeError> {
    db.with_writer(|conn| {
        crate::reader::watcher::match_unmatched_pdf(conn, &unmatched_id, &reference_id)
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn create_reference_from_unmatched_pdf(
    db: State<'_, Db>,
    unmatched_id: String,
) -> Result<Reference, UserSafeError> {
    db.with_writer(|conn| {
        crate::reader::watcher::create_reference_from_unmatched(conn, &unmatched_id)
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn dismiss_unmatched_pdf(
    db: State<'_, Db>,
    unmatched_id: String,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| crate::reader::watcher::dismiss_unmatched_pdf(conn, &unmatched_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn find_open_access_pdf(
    db: State<'_, Db>,
    offered: State<'_, crate::reader::open_access::OfferedPdfs>,
    workspace_id: String,
    reference_id: String,
) -> Result<OpenAccessPdfResult, UserSafeError> {
    let doi = db.with_reader(|conn| {
        crate::reader::open_access::get_doi_for_reference(conn, &workspace_id, &reference_id)
    })?;

    let settings = crate::db::settings::get_resolver_settings(&db).unwrap_or_default();
    let transport = crate::resolvers::transport::ReqwestTransport::new(
        &settings.contact_email,
        settings.timeout_seconds,
    );
    let found = crate::reader::open_access::query_unpaywall_for_doi(
        &transport,
        &doi,
        &reference_id,
        settings.unpaywall_email(),
    )
    .await?;
    offered.offer(&reference_id, found.pdf_url.as_deref());
    Ok(found)
}

#[tauri::command]
pub async fn download_open_access_pdf(
    db: State<'_, Db>,
    offered: State<'_, crate::reader::open_access::OfferedPdfs>,
    workspace_id: String,
    reference_id: String,
    pdf_url: String,
) -> Result<Attachment, UserSafeError> {
    offered.check(&reference_id, &pdf_url)?;
    let bytes = crate::reader::open_access::download_pdf_bytes(&pdf_url).await?;

    db.with_writer(|conn| {
        crate::reader::open_access::attach_downloaded_pdf(
            &db.paths().library_dir,
            conn,
            &workspace_id,
            &reference_id,
            &bytes,
        )
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn get_institutional_proxy_config(
    db: State<'_, Db>,
) -> Result<InstitutionalProxyConfig, UserSafeError> {
    db.with_reader(crate::reader::open_access::get_institutional_proxy_config)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn save_institutional_proxy_config(
    db: State<'_, Db>,
    config: InstitutionalProxyConfig,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| {
        crate::reader::open_access::save_institutional_proxy_config(conn, &config)
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn format_proxied_url(
    db: State<'_, Db>,
    target_url: String,
) -> Result<String, UserSafeError> {
    let config = db.with_reader(crate::reader::open_access::get_institutional_proxy_config)?;
    Ok(crate::reader::open_access::format_proxied_url(
        &config,
        &target_url,
    ))
}

#[tauri::command]
pub async fn add_note(
    db: State<'_, Db>,
    input: AddNoteInput,
) -> Result<ReferenceNote, UserSafeError> {
    crate::db::references::add_note(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_note(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::references::delete_note(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn bulk_update_status(
    db: State<'_, Db>,
    item_ids: Vec<String>,
    status: String,
) -> Result<(), UserSafeError> {
    crate::db::references::bulk_update_status(&db, &item_ids, &status).map_err(Into::into)
}

#[tauri::command]
pub async fn bulk_delete_items(
    db: State<'_, Db>,
    item_ids: Vec<String>,
) -> Result<(), UserSafeError> {
    crate::db::references::bulk_delete_items(&db, &item_ids).map_err(Into::into)
}

#[tauri::command]
pub async fn bulk_add_collection(
    db: State<'_, Db>,
    item_ids: Vec<String>,
    collection_id: String,
) -> Result<(), UserSafeError> {
    crate::db::references::bulk_add_collection(&db, &item_ids, &collection_id).map_err(Into::into)
}

#[tauri::command]
pub async fn bulk_remove_collection(
    db: State<'_, Db>,
    item_ids: Vec<String>,
    collection_id: String,
) -> Result<(), UserSafeError> {
    crate::db::references::bulk_remove_collection(&db, &item_ids, &collection_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn bulk_add_tag(
    db: State<'_, Db>,
    item_ids: Vec<String>,
    tag_name: String,
) -> Result<(), UserSafeError> {
    crate::db::references::bulk_add_tag(&db, &item_ids, &tag_name).map_err(Into::into)
}

#[tauri::command]
pub async fn bulk_remove_tag(
    db: State<'_, Db>,
    item_ids: Vec<String>,
    tag_name: String,
) -> Result<(), UserSafeError> {
    crate::db::references::bulk_remove_tag(&db, &item_ids, &tag_name).map_err(Into::into)
}

/// What an import reads: pasted text as it is, or a file or folder the person chose.
fn import_text(
    picked: &PickedPaths,
    format: &str,
    content_or_path: &str,
    from_file: bool,
) -> Result<String, AppError> {
    if format.eq_ignore_ascii_case("zotero") {
        picked.check(PathPurpose::ZoteroFolder, content_or_path)?;
    } else if from_file {
        picked.check(PathPurpose::ImportFile, content_or_path)?;
    }
    Ok(crate::importers::source_text(format, content_or_path, from_file)?.into_owned())
}

#[tauri::command]
pub async fn preview_import(
    picked: State<'_, PickedPaths>,
    format: String,
    content_or_path: String,
    from_file: bool,
) -> Result<ImportPreview, UserSafeError> {
    let text = import_text(&picked, &format, &content_or_path, from_file)?;
    crate::importers::preview_import(&format, &text).map_err(Into::into)
}

#[tauri::command]
pub async fn execute_import(
    db: State<'_, Db>,
    picked: State<'_, PickedPaths>,
    workspace_id: String,
    format: String,
    content_or_path: String,
    from_file: bool,
) -> Result<ImportReport, UserSafeError> {
    let text = import_text(&picked, &format, &content_or_path, from_file)?;
    db.with_writer(|conn| {
        crate::importers::execute_import(
            conn,
            &db.paths().library_dir,
            &workspace_id,
            &format,
            &text,
        )
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn export_library(
    db: State<'_, Db>,
    workspace_id: String,
    format: String,
    item_ids: Option<Vec<String>>,
    collection_id: Option<String>,
) -> Result<String, UserSafeError> {
    let items = crate::db::references::get_items_for_export(
        &db,
        &workspace_id,
        item_ids.as_deref(),
        collection_id.as_deref(),
    )?;
    crate::exporters::export_library(&format, &items).map_err(Into::into)
}

/// Writes the whole library to a file the app can import again.
#[tauri::command]
pub async fn export_whole_library(
    paths: State<'_, DbPaths>,
    picked: State<'_, PickedPaths>,
    destination: String,
) -> Result<LibraryExportSummary, UserSafeError> {
    let destination = picked.check(PathPurpose::ExportDestination, &destination)?;
    crate::exporters::library_archive::export(&paths, &destination).map_err(Into::into)
}

/// Checks an export, then restarts the app to put it in the library's place.
#[tauri::command]
pub async fn import_whole_library(
    app: tauri::AppHandle,
    paths: State<'_, DbPaths>,
    picked: State<'_, PickedPaths>,
    source: String,
) -> Result<(), UserSafeError> {
    let source = picked.check(PathPurpose::ExportSource, &source)?;
    crate::exporters::library_archive::stage_import(&paths, &source)?;
    app.request_restart();
    Ok(())
}

#[tauri::command]
pub async fn search_unified(
    db: State<'_, Db>,
    embedding: State<'_, std::sync::Arc<crate::search::embedding::EmbeddingRuntime>>,
    input: SearchQueryInput,
) -> Result<SearchResponse, UserSafeError> {
    use crate::search::provider::SearchProvider;
    let parsed = crate::search::parser::ParsedSearchQuery::parse(
        &input.raw_query,
        input.scopes,
        input.filters,
    );
    // Words and meaning together; words alone until the model is loaded or when it is missing.
    let provider = crate::search::HybridSearchProvider::new(embedding.inner().clone());
    db.with_reader(|conn| {
        provider.search(
            conn,
            &input.workspace_id,
            &parsed,
            input.limit.unwrap_or(50),
            input.offset.unwrap_or(0),
        )
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn list_saved_searches(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<SavedSearch>, UserSafeError> {
    db.with_reader(|conn| crate::search::list_saved_searches(conn, &workspace_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn create_saved_search(
    db: State<'_, Db>,
    input: CreateSavedSearchInput,
) -> Result<SavedSearch, UserSafeError> {
    db.with_writer(|conn| crate::search::create_saved_search(conn, input))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn update_saved_search(
    db: State<'_, Db>,
    input: UpdateSavedSearchInput,
) -> Result<SavedSearch, UserSafeError> {
    db.with_writer(|conn| crate::search::update_saved_search(conn, input))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn delete_saved_search(
    db: State<'_, Db>,
    workspace_id: String,
    id: String,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| crate::search::delete_saved_search(conn, &workspace_id, &id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_recent_searches(
    db: State<'_, Db>,
    workspace_id: String,
    limit: Option<usize>,
) -> Result<Vec<RecentSearch>, UserSafeError> {
    db.with_reader(|conn| {
        crate::search::list_recent_searches(conn, &workspace_id, limit.unwrap_or(15))
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn record_recent_search(
    db: State<'_, Db>,
    workspace_id: String,
    query: String,
    scopes: Option<Vec<SearchScope>>,
    filters: Option<SearchFilters>,
) -> Result<RecentSearch, UserSafeError> {
    let resolved_scopes = scopes.unwrap_or_else(crate::search::all_scopes);
    let resolved_filters = filters.unwrap_or_default();
    db.with_writer(|conn| {
        crate::search::record_recent_search(
            conn,
            &workspace_id,
            &query,
            &resolved_scopes,
            &resolved_filters,
        )
    })
    .map_err(Into::into)
}

#[tauri::command]
pub async fn clear_recent_searches(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<(), UserSafeError> {
    db.with_writer(|conn| crate::search::clear_recent_searches(conn, &workspace_id))
        .map_err(Into::into)
}

#[tauri::command]
pub async fn check_search_integrity(
    db: State<'_, Db>,
    embedding: State<'_, std::sync::Arc<crate::search::embedding::EmbeddingRuntime>>,
    workspace_id: String,
) -> Result<SearchIntegrityReport, UserSafeError> {
    let mut report =
        db.with_writer(|conn| crate::search::check_search_index_integrity(conn, &workspace_id))?;
    if let Some(Ok((count, problems))) =
        embedding.with_store(|s| Ok((s.chunk_count()?, s.problems()?)))
    {
        report.semantic_chunk_count = Some(count);
        if !problems.is_empty() {
            report.ok = false;
            report.errors.extend(problems);
        }
    }
    Ok(report)
}

#[tauri::command]
pub async fn rebuild_search_index(
    db: State<'_, Db>,
    embedding: State<'_, std::sync::Arc<crate::search::embedding::EmbeddingRuntime>>,
    workspace_id: String,
) -> Result<RebuildIndexReport, UserSafeError> {
    let mut report =
        db.with_writer(|conn| crate::search::rebuild_search_index(conn, &workspace_id))?;
    // The index of meanings is rebuilt in the background, with progress and a cancel button.
    if embedding.is_ready() {
        report.semantic_job_id = Some(db.with_writer(|conn| {
            crate::search::embedding::indexer::enqueue_rebuild(conn, &workspace_id)
        })?);
    }
    Ok(report)
}

#[tauri::command]
pub async fn get_search_index_status(
    db: State<'_, Db>,
    embedding: State<'_, std::sync::Arc<crate::search::embedding::EmbeddingRuntime>>,
    control: State<'_, std::sync::Arc<crate::queue::control::WorkerControl>>,
) -> Result<SearchIndexStatus, UserSafeError> {
    let worker = crate::queue::worker::status(&db, &control)?;
    let rebuild_job = db.with_reader(|conn| {
        conn.query_row(
            "SELECT id FROM background_job WHERE job_type = 'embed_rebuild'              AND status IN ('queued', 'running') ORDER BY created_at DESC LIMIT 1",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .map_err(AppError::from)?
        .map(|id| crate::queue::background::get_background_job(conn, &id))
        .transpose()
    })?;
    Ok(SearchIndexStatus {
        semantic: embedding.status(),
        worker,
        rebuild_job,
    })
}

#[tauri::command]
pub async fn get_connector_status(
    bridge: State<'_, std::sync::Arc<crate::connector::BridgeServer>>,
) -> Result<crate::connector::ConnectorStatus, UserSafeError> {
    Ok(bridge.get_status())
}

#[tauri::command]
pub async fn generate_connector_token(
    bridge: State<'_, std::sync::Arc<crate::connector::BridgeServer>>,
) -> Result<String, UserSafeError> {
    bridge.token_store().generate_token().map_err(|e| {
        crate::error::AppError::Internal(format!("Failed to generate connector token: {e}")).into()
    })
}

#[tauri::command]
pub async fn revoke_connector_token(
    bridge: State<'_, std::sync::Arc<crate::connector::BridgeServer>>,
) -> Result<(), UserSafeError> {
    bridge.token_store().revoke_token().map_err(|e| {
        crate::error::AppError::Internal(format!("Failed to revoke connector token: {e}")).into()
    })
}

#[tauri::command]
pub async fn detect_duplicates(
    db: State<'_, Db>,
    workspace_id: String,
    min_confidence: Option<f64>,
) -> Result<Vec<DuplicateGroup>, UserSafeError> {
    crate::db::duplicates::detect_duplicates(&db, &workspace_id, min_confidence).map_err(Into::into)
}

#[tauri::command]
pub async fn dismiss_duplicate(
    db: State<'_, Db>,
    input: DismissDuplicateInput,
) -> Result<(), UserSafeError> {
    crate::db::duplicates::dismiss_duplicate(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn list_duplicate_dismissals(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<DuplicateDismissal>, UserSafeError> {
    crate::db::duplicates::list_duplicate_dismissals(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn merge_references(
    db: State<'_, Db>,
    input: MergeReferencesInput,
) -> Result<MergeResult, UserSafeError> {
    crate::db::duplicates::merge_references(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn undo_merge(
    db: State<'_, Db>,
    workspace_id: String,
    merge_log_id: String,
) -> Result<ItemDetail, UserSafeError> {
    crate::db::duplicates::undo_merge(&db, &workspace_id, &merge_log_id).map_err(Into::into)
}

#[tauri::command]
pub async fn list_merge_logs(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<MergeLogEntry>, UserSafeError> {
    crate::db::duplicates::list_merge_logs(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn sync_page_links(
    db: State<'_, Db>,
    input: SyncPageLinksInput,
) -> Result<SyncPageLinksResult, UserSafeError> {
    if input.page_id.trim().is_empty() {
        return Err(AppError::Validation("Page ID cannot be empty".to_string()).into());
    }
    crate::db::links::sync_page_links(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_backlinks(
    db: State<'_, Db>,
    target_id: String,
    target_type: String,
) -> Result<Vec<Backlink>, UserSafeError> {
    crate::db::links::get_backlinks(&db, &target_id, &target_type).map_err(Into::into)
}

#[tauri::command]
pub async fn list_broken_links(
    db: State<'_, Db>,
    workspace_id: String,
    source_page_id: Option<String>,
) -> Result<Vec<BrokenLink>, UserSafeError> {
    crate::db::links::list_broken_links(&db, &workspace_id, source_page_id.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn scan_unlinked_mentions(
    db: State<'_, Db>,
    page_id: String,
) -> Result<Vec<UnlinkedMention>, UserSafeError> {
    crate::db::links::scan_unlinked_mentions(&db, &page_id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_graph_data(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<GraphData, UserSafeError> {
    crate::db::links::get_graph_data(&db, &workspace_id).map_err(Into::into)
}

// Databases, properties, rows and the query engine

#[tauri::command]
pub async fn create_database(
    db: State<'_, Db>,
    input: crate::models::CreateDatabaseInput,
) -> Result<crate::models::Database, UserSafeError> {
    crate::db::databases::create_database(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_database(
    db: State<'_, Db>,
    database_id: String,
) -> Result<crate::models::Database, UserSafeError> {
    crate::db::databases::get_database(&db, &database_id).map_err(Into::into)
}

/// The built-in References database of a workspace, created if it is missing.
#[tauri::command]
pub async fn get_references_database(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<crate::models::Database, UserSafeError> {
    crate::db::databases::get_references_database(&db, &workspace_id).map_err(Into::into)
}

/// The built-in Projects and Tasks databases of a workspace, created if they are missing.
#[tauri::command]
pub async fn get_workflow_databases(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<crate::models::WorkflowDatabases, UserSafeError> {
    crate::db::workflow::get_workflow_databases(&db, &workspace_id).map_err(Into::into)
}

/// Creates a literature-review matrix, filled with the papers of a collection when one is given.
#[tauri::command]
pub async fn create_literature_review(
    db: State<'_, Db>,
    workspace_id: String,
    collection_id: Option<String>,
) -> Result<crate::models::LiteratureReview, UserSafeError> {
    crate::db::literature_review::create_literature_review(
        &db,
        &workspace_id,
        collection_id.as_deref(),
    )
    .map_err(Into::into)
}

#[tauri::command]
pub async fn list_databases(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<crate::models::Database>, UserSafeError> {
    crate::db::databases::list_databases(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_database(
    db: State<'_, Db>,
    database_id: String,
    input: crate::models::UpdateDatabaseInput,
) -> Result<crate::models::Database, UserSafeError> {
    crate::db::databases::update_database(&db, &database_id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_database(db: State<'_, Db>, database_id: String) -> Result<(), UserSafeError> {
    crate::db::databases::delete_database(&db, &database_id).map_err(Into::into)
}

#[tauri::command]
pub async fn list_properties(
    db: State<'_, Db>,
    database_id: String,
) -> Result<Vec<crate::models::Property>, UserSafeError> {
    crate::db::databases::list_properties(&db, &database_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_property(
    db: State<'_, Db>,
    input: crate::models::CreatePropertyInput,
) -> Result<crate::models::Property, UserSafeError> {
    crate::db::databases::create_property(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn update_property(
    db: State<'_, Db>,
    property_id: String,
    input: crate::models::UpdatePropertyInput,
) -> Result<crate::models::Property, UserSafeError> {
    crate::db::databases::update_property(&db, &property_id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_property(db: State<'_, Db>, property_id: String) -> Result<(), UserSafeError> {
    crate::db::databases::delete_property(&db, &property_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_row(
    db: State<'_, Db>,
    input: crate::models::CreateRowInput,
) -> Result<crate::models::DatabaseRow, UserSafeError> {
    crate::db::databases::create_row(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_row(
    db: State<'_, Db>,
    row_id: String,
) -> Result<crate::models::DatabaseRow, UserSafeError> {
    crate::db::databases::get_row(&db, &row_id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_row(
    db: State<'_, Db>,
    row_id: String,
    input: crate::models::UpdateRowInput,
) -> Result<crate::models::DatabaseRow, UserSafeError> {
    crate::db::databases::update_row(&db, &row_id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_row(db: State<'_, Db>, row_id: String) -> Result<(), UserSafeError> {
    crate::db::databases::delete_row(&db, &row_id).map_err(Into::into)
}

#[tauri::command]
pub async fn query_database_rows(
    db: State<'_, Db>,
    database_id: String,
    query: crate::models::QuerySpec,
) -> Result<crate::models::QueryResult, UserSafeError> {
    crate::db::database_query::query_rows(&db, &database_id, &query).map_err(Into::into)
}

#[tauri::command]
pub async fn create_relation_property(
    db: State<'_, Db>,
    input: crate::models::CreateRelationPropertyInput,
) -> Result<crate::models::Property, UserSafeError> {
    crate::db::relations::create_relation_property(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn create_rollup_property(
    db: State<'_, Db>,
    input: crate::models::CreateRollupPropertyInput,
) -> Result<crate::models::Property, UserSafeError> {
    crate::db::rollups::create_rollup_property(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn set_row_relation(
    db: State<'_, Db>,
    row_id: String,
    property_id: String,
    target_row_ids: Vec<String>,
) -> Result<crate::models::DatabaseRow, UserSafeError> {
    crate::db::relations::set_row_relation(&db, &row_id, &property_id, target_row_ids)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_views(
    db: State<'_, Db>,
    database_id: String,
) -> Result<Vec<crate::models::DatabaseView>, UserSafeError> {
    crate::db::database_views::list_views(&db, &database_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_view(
    db: State<'_, Db>,
    input: crate::models::CreateViewInput,
) -> Result<crate::models::DatabaseView, UserSafeError> {
    crate::db::database_views::create_view(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn update_view(
    db: State<'_, Db>,
    view_id: String,
    input: crate::models::UpdateViewInput,
) -> Result<crate::models::DatabaseView, UserSafeError> {
    crate::db::database_views::update_view(&db, &view_id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_view(db: State<'_, Db>, view_id: String) -> Result<(), UserSafeError> {
    crate::db::database_views::delete_view(&db, &view_id).map_err(Into::into)
}

#[tauri::command]
pub async fn duplicate_view(
    db: State<'_, Db>,
    view_id: String,
) -> Result<crate::models::DatabaseView, UserSafeError> {
    crate::db::database_views::duplicate_view(&db, &view_id).map_err(Into::into)
}

#[tauri::command]
pub async fn ensure_row_page(
    db: State<'_, Db>,
    row_id: String,
) -> Result<crate::models::Page, UserSafeError> {
    crate::db::database_views::ensure_row_page(&db, &row_id).map_err(Into::into)
}

// Trash

#[tauri::command]
pub async fn list_trash_contents(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<crate::models::TrashContents, UserSafeError> {
    crate::db::trash::list_contents(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_reference(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::trash::restore_reference(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_database(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::trash::restore_database(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_row(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    crate::db::trash::restore_row(&db, &id).map_err(Into::into)
}

/// Permanently deletes one item that is in the Trash. The app asks the person first.
#[tauri::command]
pub async fn purge_trash_item(
    db: State<'_, Db>,
    kind: String,
    id: String,
) -> Result<crate::models::PurgeReport, UserSafeError> {
    crate::db::trash::purge_item(&db, &kind, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_trash_auto_purge_days(db: State<'_, Db>) -> Result<Option<i64>, UserSafeError> {
    crate::db::trash::get_auto_purge_days(&db).map_err(Into::into)
}

#[tauri::command]
pub async fn set_trash_auto_purge_days(
    db: State<'_, Db>,
    days: Option<i64>,
) -> Result<(), UserSafeError> {
    crate::db::trash::set_auto_purge_days(&db, days).map_err(Into::into)
}

// Sample workspace

#[tauri::command]
pub async fn mark_sample_records(
    db: State<'_, Db>,
    workspace_id: String,
    records: Vec<crate::models::SampleRecordInput>,
) -> Result<(), UserSafeError> {
    crate::db::sample_data::mark(&db, &workspace_id, &records).map_err(Into::into)
}

#[tauri::command]
pub async fn get_sample_data_summary(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<crate::models::SampleDataSummary, UserSafeError> {
    crate::db::sample_data::summary(&db, &workspace_id).map_err(Into::into)
}

/// Removes the sample workspace's records, and nothing else.
#[tauri::command]
pub async fn clear_sample_data(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<crate::models::SampleDataSummary, UserSafeError> {
    crate::db::sample_data::clear(&db, &workspace_id).map_err(Into::into)
}

// Daily notes

#[tauri::command]
pub async fn get_or_create_daily_note(
    db: State<'_, Db>,
    workspace_id: String,
    date: String,
    title: Option<String>,
) -> Result<crate::models::DailyNoteResult, UserSafeError> {
    crate::db::daily_notes::get_or_create(&db, &workspace_id, &date, title.as_deref())
        .map_err(Into::into)
}

#[tauri::command]
pub async fn list_daily_note_days(
    db: State<'_, Db>,
    workspace_id: String,
    from: String,
    to: String,
) -> Result<Vec<crate::models::DailyNoteDay>, UserSafeError> {
    crate::db::daily_notes::list_days(&db, &workspace_id, &from, &to).map_err(Into::into)
}

// Inbox and quick capture

/// Tells every window that the Inbox changed, so open Inbox screens and counts refresh.
fn announce_inbox_change(app: &tauri::AppHandle) {
    use tauri::Emitter;
    let _ = app.emit("inbox-changed", ());
}

#[tauri::command]
pub async fn create_inbox_item(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    input: crate::models::CreateInboxItemInput,
) -> Result<crate::models::InboxItem, UserSafeError> {
    let item = crate::db::inbox::create_item(&db, input)?;
    announce_inbox_change(&app);
    Ok(item)
}

#[tauri::command]
pub async fn list_inbox_items(
    db: State<'_, Db>,
    workspace_id: String,
    status: String,
) -> Result<Vec<crate::models::InboxItem>, UserSafeError> {
    crate::db::inbox::list_items(&db, &workspace_id, &status).map_err(Into::into)
}

#[tauri::command]
pub async fn count_inbox_items(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<i64, UserSafeError> {
    crate::db::inbox::count_new(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_inbox_item(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    id: String,
    input: crate::models::UpdateInboxItemInput,
) -> Result<crate::models::InboxItem, UserSafeError> {
    let item = crate::db::inbox::update_item(&db, &id, input)?;
    announce_inbox_change(&app);
    Ok(item)
}

#[tauri::command]
pub async fn mark_inbox_item_filed(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    id: String,
    filed_type: String,
    filed_id: String,
) -> Result<crate::models::InboxItem, UserSafeError> {
    let item = crate::db::inbox::mark_filed(&db, &id, &filed_type, &filed_id)?;
    announce_inbox_change(&app);
    Ok(item)
}

#[tauri::command]
pub async fn dismiss_inbox_item(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    id: String,
) -> Result<crate::models::InboxItem, UserSafeError> {
    let item = crate::db::inbox::dismiss(&db, &id)?;
    announce_inbox_change(&app);
    Ok(item)
}

#[tauri::command]
pub async fn restore_inbox_item(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    id: String,
) -> Result<crate::models::InboxItem, UserSafeError> {
    let item = crate::db::inbox::restore(&db, &id)?;
    announce_inbox_change(&app);
    Ok(item)
}

/// Hides the Quick Capture window.
#[tauri::command]
pub fn hide_quick_capture(app: tauri::AppHandle) {
    crate::quick_capture::hide(&app);
}

/// Whether the Quick Capture shortcut is registered with the operating system.
#[tauri::command]
pub fn get_quick_capture_status(
    state: State<'_, crate::quick_capture::QuickCaptureState>,
) -> Result<crate::models::QuickCaptureStatus, UserSafeError> {
    state
        .0
        .lock()
        .map(|s| s.clone())
        .map_err(|_| AppError::Internal("Quick capture state lock poisoned".to_string()).into())
}

// --- Canvas ---

fn require_id(id: &str, what: &str) -> Result<(), UserSafeError> {
    if id.trim().is_empty() {
        return Err(AppError::Validation(format!("{what} cannot be empty")).into());
    }
    Ok(())
}

#[tauri::command]
pub async fn create_canvas(
    db: State<'_, Db>,
    input: crate::models::CreateCanvasInput,
) -> Result<crate::models::Canvas, UserSafeError> {
    require_id(&input.workspace_id, "Workspace ID")?;
    crate::db::canvas::create_canvas(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn list_canvases(
    db: State<'_, Db>,
    workspace_id: String,
) -> Result<Vec<crate::models::Canvas>, UserSafeError> {
    require_id(&workspace_id, "Workspace ID")?;
    crate::db::canvas::list_canvases(&db, &workspace_id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_canvas(
    db: State<'_, Db>,
    id: String,
) -> Result<crate::models::Canvas, UserSafeError> {
    require_id(&id, "Canvas ID")?;
    crate::db::canvas::get_canvas(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn update_canvas(
    db: State<'_, Db>,
    id: String,
    input: crate::models::UpdateCanvasInput,
) -> Result<crate::models::Canvas, UserSafeError> {
    require_id(&id, "Canvas ID")?;
    crate::db::canvas::update_canvas(&db, &id, input).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_canvas(db: State<'_, Db>, id: String) -> Result<(), UserSafeError> {
    require_id(&id, "Canvas ID")?;
    crate::db::canvas::delete_canvas(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_canvas(
    db: State<'_, Db>,
    id: String,
) -> Result<crate::models::Canvas, UserSafeError> {
    require_id(&id, "Canvas ID")?;
    crate::db::canvas::restore_canvas(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn duplicate_canvas(
    db: State<'_, Db>,
    id: String,
) -> Result<crate::models::Canvas, UserSafeError> {
    require_id(&id, "Canvas ID")?;
    crate::db::canvas::duplicate_canvas(&db, &id).map_err(Into::into)
}

#[tauri::command]
pub async fn list_canvas_contents(
    db: State<'_, Db>,
    canvas_id: String,
) -> Result<crate::models::CanvasContents, UserSafeError> {
    require_id(&canvas_id, "Canvas ID")?;
    crate::db::canvas::list_canvas_contents(&db, &canvas_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_canvas_items(
    db: State<'_, Db>,
    input: crate::models::CreateCanvasItemsInput,
) -> Result<Vec<crate::models::CanvasItem>, UserSafeError> {
    crate::db::canvas::create_canvas_items(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn update_canvas_items(
    db: State<'_, Db>,
    items: Vec<crate::models::CanvasItemPatch>,
) -> Result<Vec<crate::models::CanvasItem>, UserSafeError> {
    crate::db::canvas::update_canvas_items(&db, items).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_canvas_items(
    db: State<'_, Db>,
    ids: Vec<String>,
) -> Result<i64, UserSafeError> {
    crate::db::canvas::delete_canvas_items(&db, &ids).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_canvas_items(
    db: State<'_, Db>,
    ids: Vec<String>,
) -> Result<Vec<crate::models::CanvasItem>, UserSafeError> {
    crate::db::canvas::restore_canvas_items(&db, &ids).map_err(Into::into)
}

#[tauri::command]
pub async fn apply_canvas_changes(
    db: State<'_, Db>,
    input: crate::models::ApplyCanvasChangesInput,
) -> Result<crate::models::ApplyCanvasChangesResult, UserSafeError> {
    crate::db::canvas::apply_canvas_changes(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn restore_canvas_trash_entry(
    db: State<'_, Db>,
    canvas_id: String,
    deleted_at: String,
) -> Result<i64, UserSafeError> {
    crate::db::canvas::restore_canvas_trash_entry(&db, &canvas_id, &deleted_at).map_err(Into::into)
}

#[tauri::command]
pub async fn create_canvas_connectors(
    db: State<'_, Db>,
    input: crate::models::CreateCanvasConnectorsInput,
) -> Result<Vec<crate::models::CanvasConnector>, UserSafeError> {
    crate::db::canvas::create_canvas_connectors(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn update_canvas_connectors(
    db: State<'_, Db>,
    connectors: Vec<crate::models::CanvasConnectorPatch>,
) -> Result<Vec<crate::models::CanvasConnector>, UserSafeError> {
    crate::db::canvas::update_canvas_connectors(&db, connectors).map_err(Into::into)
}

#[tauri::command]
pub async fn delete_canvas_connectors(
    db: State<'_, Db>,
    ids: Vec<String>,
) -> Result<i64, UserSafeError> {
    crate::db::canvas::delete_canvas_connectors(&db, &ids).map_err(Into::into)
}

#[tauri::command]
pub async fn save_canvas_item_yjs_update(
    db: State<'_, Db>,
    input: crate::models::SaveCanvasItemYjsUpdateInput,
) -> Result<(), UserSafeError> {
    crate::db::canvas::save_canvas_item_yjs_update(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_canvas_item_yjs_doc(
    db: State<'_, Db>,
    item_id: String,
) -> Result<crate::models::CanvasItemYjsDocResponse, UserSafeError> {
    require_id(&item_id, "Item ID")?;
    crate::db::canvas::get_canvas_item_yjs_doc(&db, &item_id).map_err(Into::into)
}

#[tauri::command]
pub async fn compact_canvas_item_yjs_updates(
    db: State<'_, Db>,
    input: crate::models::CompactCanvasItemYjsUpdatesInput,
) -> Result<(), UserSafeError> {
    crate::db::canvas::compact_canvas_item_yjs_updates(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn resolve_canvas_item_sources(
    db: State<'_, Db>,
    canvas_id: String,
) -> Result<Vec<crate::models::CanvasItemSourceState>, UserSafeError> {
    require_id(&canvas_id, "Canvas ID")?;
    crate::db::canvas::resolve_canvas_item_sources(&db, &canvas_id).map_err(Into::into)
}

#[tauri::command]
pub async fn get_canvas_item_signals(
    db: State<'_, Db>,
    canvas_id: String,
) -> Result<Vec<crate::models::CanvasItemSignals>, UserSafeError> {
    require_id(&canvas_id, "Canvas ID")?;
    crate::db::canvas::get_canvas_item_signals(&db, &canvas_id).map_err(Into::into)
}

#[tauri::command]
pub async fn create_canvas_from_collection(
    db: State<'_, Db>,
    input: crate::models::CanvasFromCollectionInput,
) -> Result<crate::models::CanvasFromCollection, UserSafeError> {
    require_id(&input.workspace_id, "Workspace ID")?;
    require_id(&input.collection_id, "Collection ID")?;
    crate::db::canvas::create_canvas_from_collection(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_canvas_selection_graph(
    db: State<'_, Db>,
    canvas_id: String,
    item_ids: Vec<String>,
) -> Result<crate::models::GraphData, UserSafeError> {
    require_id(&canvas_id, "Canvas ID")?;
    crate::db::canvas::get_canvas_selection_graph(&db, &canvas_id, &item_ids).map_err(Into::into)
}

#[tauri::command]
pub async fn open_canvas_selection_table(
    db: State<'_, Db>,
    workspace_id: String,
    canvas_id: String,
    item_ids: Vec<String>,
) -> Result<crate::models::Database, UserSafeError> {
    require_id(&workspace_id, "Workspace ID")?;
    require_id(&canvas_id, "Canvas ID")?;
    crate::db::projections::canvas_selection::open_selection_table(
        &db,
        &workspace_id,
        &canvas_id,
        item_ids,
    )
    .map_err(Into::into)
}

#[tauri::command]
pub async fn close_canvas_selection_table(
    db: State<'_, Db>,
    database_id: String,
) -> Result<(), UserSafeError> {
    require_id(&database_id, "Database ID")?;
    crate::db::projections::canvas_selection::close_selection_table(&db, &database_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn check_canvas_placement(
    db: State<'_, Db>,
    parent_canvas_id: String,
    child_canvas_id: String,
) -> Result<crate::models::CanvasPlacementCheck, UserSafeError> {
    require_id(&parent_canvas_id, "Canvas ID")?;
    require_id(&child_canvas_id, "Canvas ID")?;
    crate::db::canvas::check_canvas_placement(&db, &parent_canvas_id, &child_canvas_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn store_canvas_image(
    db: State<'_, Db>,
    input: crate::models::StoreCanvasImageInput,
) -> Result<crate::models::StoredCanvasImage, UserSafeError> {
    crate::db::canvas::store_canvas_image(&db, input).map_err(Into::into)
}

#[tauri::command]
pub async fn get_canvas_image(db: State<'_, Db>, blob_id: String) -> Result<String, UserSafeError> {
    require_id(&blob_id, "Image ID")?;
    crate::db::canvas::canvas_image_data_url(&db, &blob_id).map_err(Into::into)
}
