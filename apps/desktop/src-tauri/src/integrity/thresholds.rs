// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The numbers that decide what counts as "the same" when a reference is compared with a record
//! from a public service.
//!
//! **These are provisional.** Prompt 7.9 measures them against a labelled set of real, altered and
//! invented references and the founder confirms them; until then every verification result carries
//! the Beta marker (`integrity::maturity`). Each constant says what it does so a table test can
//! pin it.

/// A title this similar, or more, counts as the same title. Punctuation, case, accents and a
/// dropped subtitle already make titles equal before this is applied.
pub const TITLE_SAME: f64 = 0.97;

/// A record found by title and first author is "the record" when its title is at least this
/// similar. Below it the title is called different even when a record is found by an identifier.
pub const TITLE_MATCH_HIGH: f64 = 0.90;

/// A candidate below this is not near the title at all. "Not found" means every candidate was
/// below it.
pub const TITLE_CANDIDATE_LOW: f64 = 0.55;

/// A record found by identifier whose title is below this is "clearly a different title": the
/// identifier belongs to some other work.
pub const TITLE_CLEARLY_DIFFERENT: f64 = 0.45;

/// A venue this similar, or more, counts as the same venue (after abbreviations are read).
pub const VENUE_SAME: f64 = 0.85;

/// A truncated title counts only when the shorter one has at least this many words.
pub const TRUNCATED_TITLE_MIN_WORDS: usize = 5;

/// The shortest family name for which one wrong letter is tolerated ("Mueller" and "Muller").
pub const TYPO_TOLERANT_NAME_LEN: usize = 5;

/// How the overall score weighs the parts. They add to 1.
pub const WEIGHT_TITLE: f64 = 0.6;
pub const WEIGHT_AUTHORS: f64 = 0.25;
pub const WEIGHT_REST: f64 = 0.15;

/// The most paid OpenAlex searches one run makes unless the person changes it.
pub const DEFAULT_OPENALEX_SEARCH_CAP: u32 = 50;

/// How many candidates a title search asks Crossref for.
pub const CROSSREF_ROWS: u32 = 5;

/// How many of the references that have a DOI are expected to need more than one lookup, and how
/// many of those without one are expected to be unsettled by the first title search. They only
/// size the plan shown before a run (the real counts depend on the answers), and are set by 7.9.
pub const EXPECTED_UNSETTLED_WITH_DOI: f64 = 0.15;
pub const EXPECTED_UNSETTLED_WITHOUT_DOI: f64 = 0.30;

/// What one request is expected to take on top of the wait the limits require, in milliseconds.
pub const EXPECTED_LATENCY_MS: u64 = 400;
