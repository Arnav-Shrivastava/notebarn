// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

pub mod annotations;
pub mod canvas;
pub mod cards;
pub mod computed;
pub mod connection;
pub mod daily_notes;
pub mod database_query;
pub mod database_views;
pub mod databases;
pub mod duplicates;
pub mod inbox;
pub mod links;
pub mod literature_review;
pub mod pages;
pub mod paths;
pub mod pdf_import;
pub mod pool;
pub mod pragmas;
pub mod projections;
pub mod property_types;
pub mod references;
pub mod relations;
pub mod relative_dates;
pub mod reminders;
pub mod rollups;
pub mod sample_data;
pub mod settings;
pub mod trash;
pub mod workflow;
pub mod workspaces;

pub use connection::{Db, IntegrityCheckResult};
pub use paths::DbPaths;
