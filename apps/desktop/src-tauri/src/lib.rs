// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod ai;
pub mod app_window;
pub mod backups;
pub mod citation_key;
pub mod cite;
pub mod cited;
pub mod commands;
pub mod connector;
pub mod csl;
pub mod db;
pub mod discovery;
pub mod error;
pub mod exporters;
pub mod filestore;
pub mod follows;
pub mod formula;
pub mod fractional_index;
pub mod identifiers;
pub mod importers;
pub mod integrity;
pub mod manuscript;
pub mod migrations;
pub mod models;
pub mod net_guard;
pub mod net_hosts;
pub mod notifications;
pub mod picked;
pub mod queue;
pub mod quick_capture;
pub mod reader;
pub mod reminder_scheduler;
pub mod resolvers;
pub mod retraction;
pub mod search;
pub mod secrets;
pub mod study;
pub mod update;

use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::Manager;
#[cfg(all(debug_assertions, any(windows, target_os = "linux")))]
use tauri_plugin_deep_link::DeepLinkExt;

fn build_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<Menu<R>> {
    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::with_items(
            app,
            "Notebarn",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("About Notebarn"), None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;

        let file_menu = Submenu::with_items(
            app,
            "File",
            true,
            &[&PredefinedMenuItem::close_window(app, None)?],
        )?;

        let edit_menu = Submenu::with_items(
            app,
            "Edit",
            true,
            &[
                &PredefinedMenuItem::undo(app, None)?,
                &PredefinedMenuItem::redo(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::cut(app, None)?,
                &PredefinedMenuItem::copy(app, None)?,
                &PredefinedMenuItem::paste(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::select_all(app, None)?,
            ],
        )?;

        let view_menu = Submenu::with_items(
            app,
            "View",
            true,
            &[&PredefinedMenuItem::fullscreen(app, None)?],
        )?;

        let window_menu = Submenu::with_items(
            app,
            "Window",
            true,
            &[
                &PredefinedMenuItem::minimize(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::close_window(app, None)?,
            ],
        )?;

        Menu::with_items(
            app,
            &[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu],
        )
    }

    #[cfg(not(target_os = "macos"))]
    {
        let file_menu = Submenu::with_items(
            app,
            "File",
            true,
            &[
                &PredefinedMenuItem::close_window(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;

        let edit_menu = Submenu::with_items(
            app,
            "Edit",
            true,
            &[
                &PredefinedMenuItem::undo(app, None)?,
                &PredefinedMenuItem::redo(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::cut(app, None)?,
                &PredefinedMenuItem::copy(app, None)?,
                &PredefinedMenuItem::paste(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::select_all(app, None)?,
            ],
        )?;

        let view_menu = Submenu::with_items(
            app,
            "View",
            true,
            &[&PredefinedMenuItem::fullscreen(app, None)?],
        )?;

        let window_menu = Submenu::with_items(
            app,
            "Window",
            true,
            &[&PredefinedMenuItem::minimize(app, None)?],
        )?;

        Menu::with_items(app, &[&file_menu, &edit_menu, &view_menu, &window_menu])
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&[quick_capture::WINDOW_LABEL])
                .build(),
        )
        // Single instance must be registered first and has the `deep-link` feature: a
        // `notebarn://` link opened while the app is running reaches this process instead of
        // starting a second one that would drop it.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // The arguments may hold a link, so only a count is logged.
            log::info!("Single instance second launch: {} argument(s)", args.len());
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(app_window::navigation_guard())
        // Rust opens links and file dialogs itself; the page is given no permission for either
        // plugin. The dialog plugin replaces `window.confirm` and `window.alert` with asynchronous
        // versions, so the page must not use them (a test in `picked.rs` checks).
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(update::plugin())
        .manage(update::commands::Offered::default())
        .manage(picked::PickedPaths::default())
        .manage(reader::open_access::OfferedPdfs::default())
        .plugin(tauri_plugin_notification::init())
        .plugin(quick_capture::plugin())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let paths = db::DbPaths::default_paths().map_err(|e| {
                log::error!("Failed to resolve database paths: {e:?}");
                Box::new(std::io::Error::other(e.to_string())) as Box<dyn std::error::Error>
            })?;
            app.manage(paths.clone());
            // After an update (stage O7): a new version that keeps failing to start hands over
            // to the guard, which puts the old one back.
            let version = app.package_info().version.to_string();
            if update::guard::on_start(&paths.base_dir, &version) == update::guard::Start::GiveUp
                && update::guard::spawn(&paths.base_dir).is_ok()
            {
                std::process::exit(1);
            }
            let imported = exporters::library_archive::apply_import(&paths);
            let notice = backups::restore::apply_pending(&paths).or(imported);
            app.manage(backups::commands::Notice(std::sync::Mutex::new(notice)));
            // A library that cannot be opened leaves the window to the recovery screen, with
            // nothing else started.
            let (db, report) = match backups::restore::open_library(&paths) {
                Ok(opened) => opened,
                Err(reason) => {
                    // A new version that cannot open the library goes back to the old one.
                    if update::guard::on_failure(&paths.base_dir)
                        && update::guard::spawn(&paths.base_dir).is_ok()
                    {
                        std::process::exit(1);
                    }
                    app.manage(backups::commands::Recovery(Some(reason)));
                    return Ok(());
                }
            };
            app.manage(backups::commands::Recovery(None));
            log::info!("Local database initialized successfully: {:?}", report);
            app.manage(db.clone());

            let bridge = std::sync::Arc::new(connector::BridgeServer::new(&db.paths().base_dir));
            if let Err(e) = bridge.start(db.clone()) {
                log::error!("Failed to start connector bridge: {e}");
            }
            app.manage(bridge);

            reminder_scheduler::start(app.handle().clone(), db.clone());
            backups::start_automatic(db.paths().clone());

            // Reads queued PDFs in the background, slowly, a few seconds after the window shows.
            // The person can pause it in Settings, Search.
            let worker_control = queue::control::WorkerControl::new(
                db::settings::get_global_flag(&db, queue::worker::PAUSED_SETTING)
                    .ok()
                    .flatten()
                    .unwrap_or(false),
            );
            app.manage(worker_control.clone());
            // Off until the person turns it on in Settings, Online lookups; then it checks the
            // retraction list at the chosen interval, only while the app is open.
            // One retraction is one alert, also in a library an earlier version wrote.
            if let Err(e) = retraction::alerts::fold_all_openalex_repeats(&db) {
                log::warn!("could not tidy the retraction alerts: {e}");
            }
            let started_at = chrono::Utc::now();
            app.manage(retraction::commands::StartedAt(started_at));
            retraction::commands::start_timer(
                app.handle().clone(),
                db.clone(),
                worker_control.clone(),
                started_at,
            );
            follows::commands::start_timer(
                app.handle().clone(),
                db.clone(),
                worker_control.clone(),
                started_at,
            );
            let embedding = search::embedding::EmbeddingRuntime::new(
                db.paths().library_dir.clone(),
                app.path().resource_dir().ok(),
            );
            app.manage(embedding.clone());
            let ai_jobs = queue::control::AiJobSlot::new();
            queue::worker::start(db.clone(), worker_control, embedding, ai_jobs.clone());

            // Remove what has been in the Trash longer than the person chose, once per start,
            // off the start-up path. A backup is taken first if there is anything to remove.
            let purge_db = db.clone();
            std::thread::spawn(move || match db::trash::get_auto_purge_days(&purge_db) {
                Ok(Some(days)) => {
                    match db::trash::purge_expired(&purge_db, chrono::Utc::now(), days) {
                        Ok(report) if report != crate::models::PurgeReport::default() => {
                            log::info!(
                                "Removed expired Trash items: {} pages, {} references, {} rows, {} canvases, {} canvas items",
                                report.pages,
                                report.references,
                                report.rows,
                                report.canvases,
                                report.canvas_items
                            );
                        }
                        Ok(_) => {}
                        Err(e) => log::warn!("Could not remove expired Trash items: {e}"),
                    }
                }
                Ok(None) => {}
                Err(e) => log::warn!("Could not read the Trash setting: {e}"),
            });

            app.manage(quick_capture::QuickCaptureState(std::sync::Mutex::new(
                crate::models::QuickCaptureStatus {
                    shortcut: quick_capture::shortcut_label().to_string(),
                    registered: false,
                    problem: None,
                },
            )));
            if let Err(e) = quick_capture::create_window(app.handle()) {
                log::error!("Failed to create the quick capture window: {e}");
            }
            quick_capture::register(app.handle());

            let menu = build_menu(app.handle())?;
            app.set_menu(menu)?;

            // Citation styles are files shipped with the app, plus the ones the person added.
            app.manage(std::sync::Arc::new(cite::StyleStore::new(
                &cite::resources_root(app.path().resource_dir().ok().as_deref()),
                &db.paths().library_dir,
            )));

            // The person's own keys (OpenAI for AI, optionally OpenAlex for lookups) live only in
            // the OS keychain.
            let keychain = std::sync::Arc::new(secrets::KeyringStore::new(secrets::KEYCHAIN_SERVICE));
            resolvers::credentials::init(keychain.clone());
            // Earlier versions kept account details here. Remove what they left behind.
            secrets::remove_sign_in_leftovers(keychain.as_ref(), &db.paths().base_dir);

            // AI goes through one gateway. Nothing is sent until the person has saved their own
            // OpenAI key, turned AI on, and approved what will be sent.
            let openai_keys = ai::keys::OpenAiKeyStore::new(keychain);
            app.manage(openai_keys.clone());
            let gateway = ai::AiGateway::new(
                db.clone(),
                openai_keys,
                std::sync::Arc::new(ai::transport::ReqwestTransport::new()),
            );
            #[cfg(debug_assertions)]
            let gateway = if std::env::var_os("NOTEBARN_AI_MOCK").is_some() {
                gateway.use_mock_provider()
            } else {
                gateway
            };
            let gateway = std::sync::Arc::new(gateway);
            ai_jobs.set(std::sync::Arc::new(ai::host::AiJobHost::new(
                gateway.clone(),
            )));
            app.manage(gateway);

            // A development run has no installer, so Windows and Linux would not know where to
            // send `notebarn://` links, or would send them to an old install that is gone.
            // Register this build for the session (current user only; release builds are
            // registered by their installer).
            #[cfg(all(debug_assertions, any(windows, target_os = "linux")))]
            {
                if let Err(e) = app.deep_link().register_all() {
                    log::warn!("Could not register the notebarn:// link handler for this build: {e}");
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            // The hidden quick capture window must not keep the app alive after the main
            // window is closed.
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    // A job in progress goes back in the queue and starts again next time.
                    if let Some(control) = window
                        .app_handle()
                        .try_state::<std::sync::Arc<queue::control::WorkerControl>>()
                    {
                        control.stop();
                    }
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            ai::commands::get_ai_settings,
            ai::commands::set_ai_app_enabled,
            ai::commands::set_workspace_ai_settings,
            ai::commands::save_openai_key,
            ai::commands::delete_openai_key,
            ai::commands::test_openai_key,
            ai::commands::set_ai_exclusion,
            ai::commands::list_ai_exclusions,
            ai::commands::get_ai_exclusion_state,
            ai::commands::run_ai_sample,
            ai::commands::confirm_ai_preview,
            ai::commands::ask_sources,
            ai::commands::confirm_ai_chat,
            ai::commands::run_reading_help,
            ai::commands::explain_selection,
            ai::commands::extract_cited_references,
            ai::commands::confirm_reading_help,
            study::commands::create_study_deck,
            study::commands::list_study_decks,
            study::commands::rename_study_deck,
            study::commands::delete_study_deck,
            study::commands::create_study_card,
            study::commands::make_card_from_highlight,
            study::commands::list_study_cards,
            study::commands::update_study_card,
            study::commands::set_study_card_state,
            study::commands::delete_study_card,
            study::commands::list_due_study_cards,
            study::commands::review_study_card,
            ai::commands::run_writing_action,
            ai::commands::confirm_writing_action,
            ai::commands::generate_study_cards,
            ai::commands::confirm_study_generation,
            commands::add_collect_candidates,
            commands::dismiss_collect_candidates,
            ai::commands::start_collect_run,
            ai::commands::confirm_collect_run,
            ai::commands::get_collect_status,
            ai::commands::list_collect_runs,
            ai::commands::plan_matrix_fill,
            ai::commands::confirm_matrix_fill,
            ai::commands::preview_matrix_plan,
            ai::commands::get_matrix_fill_status,
            ai::commands::list_cell_provenance,
            ai::commands::set_cell_provenance_state,
            ai::commands::confirm_row_provenance,
            ai::commands::undo_ai_fill,
            ai::commands::list_ai_threads,
            ai::commands::get_ai_thread,
            ai::commands::rename_ai_thread,
            ai::commands::delete_ai_thread,
            ai::commands::delete_all_ai_threads,
            ai::commands::list_flagged_ai_threads,
            ai::commands::delete_flagged_ai_threads,
            ai::commands::cancel_ai_preview,
            commands::create_workspace,
            commands::list_workspaces,
            commands::get_workspace,
            commands::update_workspace,
            commands::delete_workspace,
            commands::create_page,
            commands::list_pages,
            commands::get_page,
            commands::update_page,
            commands::delete_page,
            commands::restore_page,
            commands::list_trash,
            commands::delete_page_permanent,
            commands::save_page_yjs_update,
            commands::get_page_yjs_doc,
            commands::compact_page_yjs_updates,
            commands::create_page_version,
            commands::list_page_versions,
            commands::get_page_version,
            commands::restore_page_version,
            commands::duplicate_page,
            commands::create_page_from_template,
            commands::get_app_info,
            app_window::open_external_link,
            picked::choose_path,
            commands::run_integrity_check,
            backups::commands::recovery_status,
            backups::commands::take_restore_notice,
            backups::commands::list_backups,
            backups::commands::backup_space,
            backups::commands::backup_now,
            backups::commands::restore_from_backup,
            backups::commands::start_new_library,
            commands::create_item,
            commands::import_pdf,
            commands::get_item,
            commands::update_item,
            commands::delete_item,
            commands::list_items,
            commands::add_creator,
            commands::remove_creator,
            commands::set_item_collections,
            commands::set_item_tags,
            commands::resolve_identifier,
            commands::find_cited_references,
            commands::compare_listed_references,
            commands::add_cited_reference,
            commands::get_resolver_settings,
            commands::save_resolver_settings,
            follows::commands::follow_create,
            follows::commands::follow_list,
            follows::commands::follow_set_enabled,
            follows::commands::follow_delete,
            follows::commands::follow_schedule_get,
            follows::commands::follow_schedule_set,
            follows::commands::follow_check_now,
            follows::commands::feed_list,
            follows::commands::feed_new_count,
            follows::commands::feed_set_state,
            follows::commands::feed_mark_all_seen,
            follows::commands::follow_search_authors,
            follows::commands::follow_search_topics,
            follows::commands::follow_resolve_paper,
            follows::commands::follows_export,
            follows::commands::follows_import,
            discovery::commands::discovery_plan,
            discovery::commands::discovery_explore,
            discovery::commands::discovery_add_work,
            discovery::commands::discovery_find_related,
            discovery::commands::discovery_dismiss_candidate,
            discovery::commands::discovery_undo_dismiss,
            discovery::commands::discovery_start_missing,
            discovery::commands::discovery_missing_report,
            integrity::commands::list_network_hosts,
            integrity::commands::get_openalex_key_status,
            integrity::commands::save_openalex_key,
            integrity::commands::delete_openalex_key,
            integrity::commands::get_openalex_budget,
            integrity::commands::get_integrity_maturity,
            integrity::commands::plan_verification,
            integrity::commands::start_verification,
            integrity::commands::get_verification,
            integrity::commands::set_dismissal_reason,
            cite::commands::list_citation_styles,
            cite::commands::render_citations,
            cite::commands::preview_citation_style,
            cite::commands::import_citation_style,
            cite::commands::remove_citation_style,
            cite::commands::ensure_citation_keys,
            cite::commands::find_by_citation_key,
            manuscript::commands::get_manuscript,
            manuscript::commands::save_manuscript,
            manuscript::commands::export_manuscript,
            integrity::checklist::commands::get_checklist_data,
            integrity::checklist::commands::get_checklist_page_settings,
            integrity::checklist::commands::save_checklist_page_settings,
            integrity::checklist::commands::list_checklist_dismissals,
            integrity::checklist::commands::dismiss_checklist_item,
            integrity::checklist::commands::get_link_results,
            integrity::checklist::commands::plan_link_check,
            integrity::checklist::commands::start_link_check,
            integrity::source_hints::commands::list_journal_lists,
            integrity::source_hints::commands::plan_doaj_download,
            integrity::source_hints::commands::download_doaj_list,
            integrity::source_hints::commands::import_journal_list,
            integrity::source_hints::commands::remove_journal_list,
            integrity::source_hints::commands::get_source_notes,
            integrity::source_hints::commands::refresh_source_notes,
            integrity::source_hints::commands::look_for_published_version,
            integrity::source_hints::commands::link_preprint_versions,
            integrity::source_hints::commands::unlink_preprint_versions,
            integrity::source_hints::commands::dismiss_source_note,
            integrity::commands::list_verifications,
            integrity::commands::dismiss_verification,
            integrity::commands::undo_verification_dismissal,
            integrity::commands::accept_verification_value,
            integrity::commands::undo_accept_verification_value,
            retraction::commands::get_retraction_status,
            retraction::commands::plan_retraction_download,
            retraction::commands::download_retraction_list,
            retraction::commands::match_retractions_now,
            retraction::commands::remove_retraction_list,
            retraction::commands::set_retraction_schedule,
            retraction::commands::decline_retraction_offer,
            retraction::commands::check_paper_for_retraction,
            retraction::commands::list_retraction_alerts,
            retraction::commands::list_open_retraction_notices,
            retraction::commands::mark_retraction_alerts_seen,
            retraction::commands::dismiss_retraction_alert,
            retraction::commands::undo_retraction_dismissal,
            notifications::commands::list_notifications,
            notifications::commands::count_unread_notifications,
            notifications::commands::mark_notification_read,
            notifications::commands::mark_all_notifications_read,
            notifications::commands::dismiss_notification,
            commands::add_item_by_identifier,
            commands::list_metadata_jobs,
            commands::process_metadata_queue,
            commands::list_collections,
            commands::create_collection,
            commands::update_collection,
            commands::delete_collection,
            commands::list_tags,
            commands::create_tag,
            commands::delete_tag,
            commands::delete_attachment,
            commands::get_attachment_bytes,
            commands::get_attachment_path,
            commands::create_annotation,
            commands::list_annotations,
            commands::get_annotation,
            commands::update_annotation,
            commands::delete_annotation,
            commands::create_card,
            commands::list_cards,
            commands::get_card,
            commands::delete_card,
            commands::list_all_annotations,
            commands::check_attachment_status,
            commands::enqueue_pdf_job,
            commands::list_background_jobs,
            commands::get_background_job,
            commands::cancel_background_job,
            commands::retry_background_job,
            commands::process_next_pdf_job,
            commands::resume_interrupted_jobs,
            commands::get_background_work_status,
            commands::set_background_work_paused,
            commands::dismiss_background_work_notice,
            commands::search_pdf_pages,
            commands::get_page_thumbnail,
            commands::get_ocr_config,
            commands::save_ocr_config,
            commands::get_available_ocr_languages,
            commands::run_ocr_for_attachment,
            commands::get_watched_folder_config,
            commands::scan_watched_folders,
            commands::list_unmatched_pdfs,
            commands::match_unmatched_pdf,
            commands::create_reference_from_unmatched_pdf,
            commands::dismiss_unmatched_pdf,
            commands::find_open_access_pdf,
            commands::download_open_access_pdf,
            commands::get_institutional_proxy_config,
            commands::save_institutional_proxy_config,
            commands::format_proxied_url,
            commands::add_note,
            commands::delete_note,
            commands::bulk_update_status,
            commands::bulk_delete_items,
            commands::bulk_add_collection,
            commands::bulk_remove_collection,
            commands::bulk_add_tag,
            commands::bulk_remove_tag,
            commands::preview_import,
            commands::execute_import,
            commands::export_library,
            commands::export_whole_library,
            commands::import_whole_library,
            commands::search_unified,
            commands::list_saved_searches,
            commands::create_saved_search,
            commands::update_saved_search,
            commands::delete_saved_search,
            commands::list_recent_searches,
            commands::record_recent_search,
            commands::clear_recent_searches,
            commands::check_search_integrity,
            commands::rebuild_search_index,
            commands::get_search_index_status,
            commands::get_connector_status,
            commands::generate_connector_token,
            commands::revoke_connector_token,
            commands::detect_duplicates,
            commands::dismiss_duplicate,
            commands::list_duplicate_dismissals,
            commands::merge_references,
            commands::sync_page_links,
            commands::get_backlinks,
            commands::list_broken_links,
            commands::scan_unlinked_mentions,
            commands::get_graph_data,
            commands::create_database,
            commands::get_database,
            commands::get_references_database,
            commands::get_workflow_databases,
            commands::create_literature_review,
            commands::list_databases,
            commands::update_database,
            commands::delete_database,
            commands::list_properties,
            commands::create_property,
            commands::update_property,
            commands::delete_property,
            commands::create_row,
            commands::get_row,
            commands::update_row,
            commands::delete_row,
            commands::query_database_rows,
            commands::create_relation_property,
            commands::create_rollup_property,
            commands::set_row_relation,
            commands::list_views,
            commands::create_view,
            commands::update_view,
            commands::delete_view,
            commands::duplicate_view,
            commands::ensure_row_page,
            commands::undo_merge,
            commands::list_trash_contents,
            commands::restore_reference,
            commands::restore_database,
            commands::restore_row,
            commands::purge_trash_item,
            commands::create_canvas,
            commands::list_canvases,
            commands::get_canvas,
            commands::update_canvas,
            commands::delete_canvas,
            commands::restore_canvas,
            commands::duplicate_canvas,
            commands::list_canvas_contents,
            commands::create_canvas_items,
            commands::update_canvas_items,
            commands::delete_canvas_items,
            commands::restore_canvas_items,
            commands::apply_canvas_changes,
            commands::restore_canvas_trash_entry,
            commands::create_canvas_connectors,
            commands::update_canvas_connectors,
            commands::delete_canvas_connectors,
            commands::save_canvas_item_yjs_update,
            commands::get_canvas_item_yjs_doc,
            commands::compact_canvas_item_yjs_updates,
            commands::resolve_canvas_item_sources,
            commands::check_canvas_placement,
            commands::get_canvas_item_signals,
            commands::create_canvas_from_collection,
            commands::get_canvas_selection_graph,
            commands::open_canvas_selection_table,
            commands::close_canvas_selection_table,
            commands::get_canvas_image,
            commands::store_canvas_image,
            commands::get_trash_auto_purge_days,
            commands::set_trash_auto_purge_days,
            commands::mark_sample_records,
            commands::get_sample_data_summary,
            commands::clear_sample_data,
            commands::get_or_create_daily_note,
            commands::list_daily_note_days,
            commands::create_inbox_item,
            commands::list_inbox_items,
            commands::count_inbox_items,
            commands::update_inbox_item,
            commands::mark_inbox_item_filed,
            commands::dismiss_inbox_item,
            commands::restore_inbox_item,
            commands::hide_quick_capture,
            commands::get_quick_capture_status,
            commands::list_merge_logs,
            update::commands::get_update_status,
            update::commands::set_update_settings,
            update::commands::check_for_update,
            update::commands::install_update,
            update::commands::confirm_app_started,
            update::commands::take_update_notice,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // An ordinary exit is not a failed update; a crash never gets here.
            if let tauri::RunEvent::Exit = event {
                if let Some(paths) = app.try_state::<db::DbPaths>() {
                    update::guard::on_close(&paths.base_dir);
                }
            }
        });
}
