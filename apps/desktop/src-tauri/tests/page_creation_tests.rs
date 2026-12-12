// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! A page can be created with no title. The "+" in the sidebar does exactly that, and every screen
//! shows "Untitled" for it. The command once refused an empty title, so the "+" failed in the real
//! app (the browser preview accepted it, so no browser test caught it).

use notebarn_lib::commands::check_new_page;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::error::AppError;
use notebarn_lib::models::{CreatePageInput, CreateWorkspaceInput};
use tempfile::tempdir;

fn input(workspace_id: &str, title: &str) -> CreatePageInput {
    CreatePageInput {
        workspace_id: workspace_id.to_string(),
        parent_page_id: None,
        title: title.to_string(),
        icon: Some("📄".to_string()),
        cover_url: None,
        position: None,
        order_key: None,
        page_font: None,
        width: None,
        is_locked: None,
    }
}

#[test]
fn a_page_with_no_title_is_accepted() {
    assert!(check_new_page(&input("ws-1", "")).is_ok());
    assert!(check_new_page(&input("ws-1", "   ")).is_ok());
    assert!(check_new_page(&input("ws-1", "Reading notes")).is_ok());
}

#[test]
fn a_page_with_no_workspace_is_still_refused() {
    let refused = check_new_page(&input("  ", "Reading notes"));
    assert!(matches!(refused, Err(AppError::Validation(_))));
}

#[test]
fn an_untitled_page_is_saved_and_read_back_with_an_empty_title() {
    let dir = tempdir().unwrap();
    let (db, _) = Db::init(DbPaths::from_base_dir(dir.path().to_path_buf()).unwrap()).unwrap();
    let ws = notebarn_lib::db::workspaces::create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Untitled pages".into(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .unwrap();
    let page = notebarn_lib::db::pages::create_page(&db, input(&ws.id, "")).unwrap();
    assert_eq!(page.title, "");
    let again = notebarn_lib::db::pages::get_page(&db, &page.id).unwrap();
    assert_eq!(again.title, "");
}
