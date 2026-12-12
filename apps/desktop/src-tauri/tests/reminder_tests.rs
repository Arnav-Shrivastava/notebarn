// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Task reminders: when they fire, that each fires once, and what is skipped.

use chrono::{NaiveDate, NaiveDateTime};
use notebarn_lib::db::databases::{create_row, delete_row, update_row};
use notebarn_lib::db::reminders::{
    due_reminders, notification_text, prune_sent_reminders, run_reminder_pass,
};
use notebarn_lib::db::workflow::{field_id, tasks_database_id};
use notebarn_lib::db::workspaces::create_workspace;
use notebarn_lib::db::{Db, DbPaths};
use notebarn_lib::models::*;
use serde_json::{json, Map, Value};
use tempfile::tempdir;

struct Fixture {
    db: Db,
    _dir: tempfile::TempDir,
    tasks: String,
}

fn setup() -> Fixture {
    let dir = tempdir().expect("tempdir");
    let paths = DbPaths::from_base_dir(dir.path().to_path_buf()).expect("paths");
    let (db, _) = Db::init(paths).expect("init db");
    let ws = create_workspace(
        &db,
        CreateWorkspaceInput {
            name: "Lab".to_string(),
            slug: None,
            icon: None,
            description: None,
        },
    )
    .expect("workspace");
    Fixture {
        db,
        _dir: dir,
        tasks: tasks_database_id(&ws.id),
    }
}

fn at(text: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S").expect("valid time")
}

impl Fixture {
    fn task(&self, title: &str, status: &str, due: Value) -> DatabaseRow {
        let mut values = Map::new();
        values.insert(field_id(&self.tasks, "title"), json!(title));
        values.insert(field_id(&self.tasks, "status"), json!(status));
        values.insert(field_id(&self.tasks, "due"), due);
        create_row(
            &self.db,
            CreateRowInput {
                database_id: self.tasks.clone(),
                values: Some(values),
            },
        )
        .expect("task")
    }

    fn titles_due(&self, now: &str) -> Vec<String> {
        due_reminders(&self.db, at(now))
            .expect("due")
            .into_iter()
            .map(|r| r.title)
            .collect()
    }
}

fn due(start: &str, reminder: Option<i64>) -> Value {
    json!({"start": start, "reminderMinutes": reminder})
}

#[test]
fn a_reminder_fires_at_the_due_time_minus_the_reminder() {
    let f = setup();
    f.task("Submit abstract", "todo", due("2026-11-20T10:00", Some(30)));
    assert!(f.titles_due("2026-11-20T09:29:59").is_empty());
    assert_eq!(f.titles_due("2026-11-20T09:30:00"), ["Submit abstract"]);
    assert_eq!(f.titles_due("2026-11-20T09:45:00"), ["Submit abstract"]);
}

#[test]
fn a_reminder_of_zero_minutes_fires_at_the_due_time() {
    let f = setup();
    f.task("Start the run", "todo", due("2026-11-20T10:00", Some(0)));
    assert!(f.titles_due("2026-11-20T09:59:59").is_empty());
    assert_eq!(f.titles_due("2026-11-20T10:00:00"), ["Start the run"]);
}

#[test]
fn a_task_without_a_reminder_is_never_reminded() {
    let f = setup();
    f.task("No reminder", "todo", due("2026-11-20T10:00", None));
    f.task("Plain date", "todo", json!("2026-11-20T10:00"));
    assert!(f.titles_due("2026-11-21T10:00:00").is_empty());
}

#[test]
fn a_reminder_is_sent_once() {
    let f = setup();
    f.task("Once", "todo", due("2026-11-20T10:00", Some(0)));
    let now = at("2026-11-20T10:00:05");
    let mut sent = Vec::new();
    let delivered = run_reminder_pass(&f.db, now, |title, body| {
        sent.push((title.to_string(), body.to_string()));
        Ok(())
    })
    .expect("pass");
    assert_eq!(delivered, 1);
    assert_eq!(sent[0].0, "Once");
    assert_eq!(sent[0].1, "Due today at 10:00");

    let again = run_reminder_pass(&f.db, at("2026-11-20T10:00:20"), |_, _| Ok(())).expect("pass");
    assert_eq!(again, 0, "the same reminder is not sent a second time");
}

#[test]
fn finished_tasks_and_deleted_tasks_are_skipped() {
    let f = setup();
    f.task("Done", "done", due("2026-11-20T10:00", Some(0)));
    let gone = f.task("Deleted", "todo", due("2026-11-20T10:00", Some(0)));
    f.task("Active", "doing", due("2026-11-20T10:00", Some(0)));
    delete_row(&f.db, &gone.id).expect("delete");
    assert_eq!(f.titles_due("2026-11-20T10:01:00"), ["Active"]);
}

#[test]
fn a_status_the_user_added_to_the_done_group_counts_as_finished() {
    let f = setup();
    let status_id = field_id(&f.tasks, "status");
    notebarn_lib::db::databases::update_property(
        &f.db,
        &status_id,
        UpdatePropertyInput {
            name: None,
            config: Some(
                json!({"options": [
                    {"id": "todo", "name": "To do", "color": "gray", "group": "todo"},
                    {"id": "dropped", "name": "Dropped", "color": "red", "group": "done"},
                ]})
                .to_string(),
            ),
            description: None,
            position: None,
        },
    )
    .expect("reconfigure status");
    f.task("Dropped task", "dropped", due("2026-11-20T10:00", Some(0)));
    f.task("Open task", "todo", due("2026-11-20T10:00", Some(0)));
    assert_eq!(f.titles_due("2026-11-20T10:01:00"), ["Open task"]);
}

#[test]
fn a_date_without_a_time_is_reminded_relative_to_nine_in_the_morning() {
    let f = setup();
    f.task("All day", "todo", due("2026-11-20", Some(60)));
    assert!(f.titles_due("2026-11-20T07:59:00").is_empty());
    assert_eq!(f.titles_due("2026-11-20T08:00:00"), ["All day"]);
}

#[test]
fn a_reminder_missed_while_the_app_was_closed_is_sent_within_a_day_only() {
    let f = setup();
    f.task(
        "Yesterday evening",
        "todo",
        due("2026-11-19T20:00", Some(0)),
    );
    f.task("Last week", "todo", due("2026-11-10T20:00", Some(0)));
    assert_eq!(
        f.titles_due("2026-11-20T08:00:00"),
        ["Yesterday evening"],
        "12 hours late is still worth sending; 10 days late is not"
    );
    let overdue = due_reminders(&f.db, at("2026-11-20T08:00:00")).unwrap();
    let (_, body) = notification_text(&overdue[0], at("2026-11-20T08:00:00"));
    assert_eq!(body, "Was due 19 Nov at 20:00");
}

#[test]
fn moving_the_due_date_gives_a_new_reminder() {
    let f = setup();
    let t = f.task("Moved", "todo", due("2026-11-20T10:00", Some(0)));
    run_reminder_pass(&f.db, at("2026-11-20T10:00:05"), |_, _| Ok(())).expect("pass");
    assert!(f.titles_due("2026-11-20T10:00:30").is_empty());

    let mut values = Map::new();
    values.insert(field_id(&f.tasks, "due"), due("2026-11-20T15:00", Some(0)));
    update_row(&f.db, &t.id, UpdateRowInput { values }).expect("reschedule");
    assert!(f.titles_due("2026-11-20T14:59:00").is_empty());
    assert_eq!(f.titles_due("2026-11-20T15:00:00"), ["Moved"]);
}

#[test]
fn a_failed_notification_is_not_retried_forever() {
    let f = setup();
    f.task("Denied", "todo", due("2026-11-20T10:00", Some(0)));
    let delivered = run_reminder_pass(&f.db, at("2026-11-20T10:00:05"), |_, _| {
        Err("notifications are turned off".to_string())
    })
    .expect("pass");
    assert_eq!(delivered, 0);
    assert!(
        f.titles_due("2026-11-20T10:00:20").is_empty(),
        "it is recorded, so the next check does not try again"
    );
}

#[test]
fn old_sent_records_are_pruned() {
    let f = setup();
    f.task("Old", "todo", due("2026-10-01T10:00", Some(0)));
    run_reminder_pass(&f.db, at("2026-10-01T10:00:05"), |_, _| Ok(())).expect("pass");
    let removed = prune_sent_reminders(&f.db, at("2026-11-20T10:00:00")).expect("prune");
    assert_eq!(removed, 1);
    let recent = prune_sent_reminders(&f.db, at("2026-11-20T10:00:00")).expect("prune");
    assert_eq!(recent, 0);
}

#[test]
fn notification_text_says_when_the_task_is_due() {
    let reminder = |due_at: &str| DueReminder {
        row_id: "r".to_string(),
        workspace_id: "w".to_string(),
        title: "Review chapter".to_string(),
        due_at: due_at.to_string(),
        fire_at: "2026-11-20T08:00:00".to_string(),
    };
    let now = NaiveDate::from_ymd_opt(2026, 11, 20)
        .unwrap()
        .and_hms_opt(8, 0, 0)
        .unwrap();
    assert_eq!(
        notification_text(&reminder("2026-11-20T09:30"), now),
        (
            "Review chapter".to_string(),
            "Due today at 09:30".to_string()
        )
    );
    assert_eq!(
        notification_text(&reminder("2026-11-21T09:30"), now).1,
        "Due tomorrow at 09:30"
    );
    assert_eq!(
        notification_text(&reminder("2026-11-25T09:30"), now).1,
        "Due 25 Nov at 09:30"
    );
}
