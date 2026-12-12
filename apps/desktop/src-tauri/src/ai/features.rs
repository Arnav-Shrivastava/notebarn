// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Every AI feature in one place: its id, the command that starts it, and its limits. A test in
//! `tests/ai_structure_tests.rs` fails if an AI command exists that is not listed here, so no
//! feature can skip the gateway or its limits.

use serde::Serialize;
use ts_rs::TS;

/// How hard the model may think. Kept low everywhere: reasoning tokens are billed as output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Effort {
    Minimal,
    Low,
}

impl Effort {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Minimal => "minimal",
            Self::Low => "low",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Feature {
    /// Stable id, used in the request log and the prompt version.
    pub id: &'static str,
    /// The IPC command that starts it.
    pub command: &'static str,
    /// Most the answer may use, reasoning included.
    pub max_output_tokens: u32,
    /// Most the request text may use, counted in bytes (a safe upper bound on tokens, P-8).
    pub max_input_bytes: usize,
    pub effort: Effort,
}

/// A small request that shows how AI works end to end: it sends the person's own words and any
/// sources they choose, through the preview, and shows the answer. Real features arrive in
/// Stage C.
pub const SAMPLE: Feature = Feature {
    id: "sample",
    command: "run_ai_sample",
    max_output_tokens: 400,
    max_input_bytes: 24_000,
    effort: Effort::Low,
};

/// "Ask your sources": a question answered only from passages of the person's own library, each
/// claim citing the passages it rests on (prompt 6.4). About 8,000 tokens in and 600 out. The input limit is in bytes, which can never understate tokens, and
/// includes the answer schema. Reasoning tokens count toward the output limit, so the effort is
/// the lowest there is: the answer is a short, structured quote-and-cite job.
pub const CHAT: Feature = Feature {
    id: "chat",
    command: "ask_sources",
    max_output_tokens: 600,
    max_input_bytes: 32_000,
    effort: Effort::Minimal,
};

/// Reading help: a summary, the main claims, the methods and limitations or a glossary of one
/// paper, each item citing the pages it rests on (prompt 6.5). About 15,000 tokens in and 800 out.
/// A longer paper is sent in parts, each its own request.
pub const READING: Feature = Feature {
    id: "reading",
    command: "run_reading_help",
    max_output_tokens: 800,
    max_input_bytes: 60_000,
    effort: Effort::Minimal,
};

/// Explain a selection: the selected words and a little of the text around them (prompt 6.5).
pub const EXPLAIN: Feature = Feature {
    id: "explain",
    command: "explain_selection",
    max_output_tokens: 500,
    max_input_bytes: 12_000,
    effort: Effort::Minimal,
};

/// Read a paper's own list of references into entries, when OpenAlex has none (prompt 6.5).
pub const REFERENCES: Feature = Feature {
    id: "references",
    command: "extract_cited_references",
    max_output_tokens: 2_000,
    max_input_bytes: 40_000,
    effort: Effort::Minimal,
};

/// Fill the columns of a literature-review matrix for one paper at a time (prompt 6.6). One
/// request carries one paper's pages and asks for every chosen column of that paper, so a batch of
/// 30 papers is 30 requests. About 15,000 tokens in and 1,200 out per paper.
pub const MATRIX: Feature = Feature {
    id: "matrix",
    command: "plan_matrix_fill",
    max_output_tokens: 1_500,
    max_input_bytes: 60_000,
    effort: Effort::Minimal,
};

/// Writing help on a selection: rewrite, shorten, tone, outline, translate (prompt 6.7). The
/// selection is at most `WRITING_MAX_CHARS` characters; a translation can be longer than its
/// source, so the output allowance is larger than the input.
pub const WRITING: Feature = Feature {
    id: "writing",
    command: "run_writing_action",
    max_output_tokens: 2_500,
    max_input_bytes: 24_000,
    effort: Effort::Minimal,
};

/// All features. The structure test reads this list.
/// Flashcards and quiz questions written from chosen highlights or the pages of one paper (prompt
/// 6.7). One request, at most `STUDY_MAX_CARDS` cards back; each card cites what it rests on.
pub const STUDY: Feature = Feature {
    id: "study",
    command: "generate_study_cards",
    max_output_tokens: 3_000,
    max_input_bytes: 60_000,
    effort: Effort::Minimal,
};

/// The find-and-collect agent (prompt 6.8). A run makes at most `COLLECT_MAX_AI_REQUESTS` of these:
/// one that turns the person's words into searches and up to three that rank what OpenAlex found.
/// About 20,000 tokens in and 2,000 out for a whole run.
pub const COLLECT: Feature = Feature {
    id: "collect",
    command: "start_collect_run",
    max_output_tokens: 1_200,
    max_input_bytes: 24_000,
    effort: Effort::Minimal,
};

pub const FEATURES: &[Feature] = &[
    SAMPLE, CHAT, READING, EXPLAIN, REFERENCES, MATRIX, WRITING, STUDY, COLLECT,
];

/// The limits of one find-and-collect run. The run stops when any of them is reached and keeps what
/// it has found; the preview tells the person the most it can do before it starts.
pub struct CollectLimits {
    /// Searches and DOI lookups the plan may hold.
    pub max_actions: usize,
    /// Results asked of OpenAlex for each search.
    pub results_per_search: usize,
    /// Candidates kept to be ranked, taken from the searches in turn.
    pub max_candidates: usize,
    /// Candidates in one ranking request.
    pub rank_batch: usize,
    /// AI requests in all: the plan and the ranking requests.
    pub max_ai_requests: u32,
    /// Searches, lookups and AI requests together.
    pub max_steps: u32,
    /// Input tokens in all, as the provider reports them. Checked after each request.
    pub max_input_tokens: u64,
    /// Output tokens in all, as the provider reports them.
    pub max_output_tokens: u64,
}

pub const COLLECT_LIMITS: CollectLimits = CollectLimits {
    max_actions: 6,
    results_per_search: 15,
    max_candidates: 45,
    rank_batch: 15,
    max_ai_requests: 4,
    max_steps: 12,
    max_input_tokens: 20_000,
    max_output_tokens: 4_000,
};

/// The longest request, in characters.
pub const COLLECT_PROMPT_CHARS: usize = 1_000;

/// The most papers one run may take as a seed.
pub const COLLECT_MAX_SEEDS: usize = 3;

/// A candidate's abstract is cut to this many characters in a ranking request.
pub const COLLECT_ABSTRACT_CHARS: usize = 700;

/// The reason written for a candidate is cut to this many characters.
pub const COLLECT_REASON_CHARS: usize = 200;

/// The most highlights one request may carry.
pub const STUDY_MAX_HIGHLIGHTS: usize = 40;

/// The most cards one request may ask for.
pub const STUDY_MAX_CARDS: usize = 15;

/// The most characters of one page sent for study cards.
pub const STUDY_PAGE_CHARS: usize = 8_000;

/// The most characters of one selection (or one page, for an outline) that writing help takes.
pub const WRITING_MAX_CHARS: usize = 8_000;

/// The most papers one fill may cover, so one click cannot queue an unbounded amount of work.
pub const MATRIX_MAX_PAPERS: usize = 200;

/// The most columns one fill may ask for in one request.
pub const MATRIX_MAX_COLUMNS: usize = 8;

/// A page longer than this is cut when it is sent, in characters.
pub const MATRIX_PAGE_CHARS: usize = 8_000;

/// A cell's text is cut to this many characters.
pub const MATRIX_CELL_CHARS: usize = 600;

/// How long an approved batch stays valid for a restart to carry on with it, in hours.
pub const MATRIX_GRANT_HOURS: u64 = 24;

/// Weak retrieval: when the nearest passage scores below this (0 is unrelated, 1 the same words),
/// chat does not call the model and says "Not supported by your sources". A conservative default
/// from a probe of the search model: questions the library answers scored 0.52 to 0.77 on their
/// best passage and questions it does not answer scored 0.38 to 0.49. Prompt 6.10 sets the real
/// value from the evaluation.
pub const CHAT_MIN_TOP_SCORE: f64 = 0.50;

/// A passage scoring below this is not sent along with the better ones.
pub const CHAT_MIN_PASSAGE_SCORE: f64 = 0.40;

/// How many passages retrieval looks at for one question, and how many may be sent.
pub const CHAT_PASSAGES_FOUND: usize = 12;
pub const CHAT_PASSAGES_SENT: usize = 8;

/// The most of the request that earlier turns of the conversation may take, in bytes.
pub const CHAT_HISTORY_BYTES: usize = 4_000;

/// The longest question, in characters.
pub const CHAT_QUESTION_CHARS: usize = 2_000;

/// The most pages of one paper that reading help covers in one go, as the most requests it makes.
pub const READING_MAX_PARTS: usize = 8;

/// How much text around a selection is sent with it, in characters before and after.
pub const EXPLAIN_CONTEXT_CHARS: usize = 600;

/// When the selection cannot be found in the stored text of its page, the page is sent instead,
/// cut to this many characters.
pub const EXPLAIN_PAGE_CHARS: usize = 4_000;

/// The longest selection that is explained, in characters.
pub const EXPLAIN_SELECTION_CHARS: usize = 1_500;

/// How many pages from the end of a paper are looked at for its reference list.
pub const REFERENCE_TAIL_PAGES: usize = 6;

/// What an AI command does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CommandKind {
    /// Reads or changes a setting, or the key. Sends nothing to a provider.
    Settings,
    /// Starts a request or contacts a provider: it must go through the gateway.
    Request,
}

/// Every IPC command in `ai/commands.rs`. The structure test fails if a command is missing here
/// (or listed here and missing there), so none can be added without being classified.
pub const COMMANDS: &[(&str, CommandKind)] = &[
    ("get_ai_settings", CommandKind::Settings),
    ("set_ai_app_enabled", CommandKind::Settings),
    ("set_workspace_ai_settings", CommandKind::Settings),
    ("save_openai_key", CommandKind::Settings),
    ("delete_openai_key", CommandKind::Settings),
    ("set_ai_exclusion", CommandKind::Settings),
    ("list_ai_exclusions", CommandKind::Settings),
    ("get_ai_exclusion_state", CommandKind::Settings),
    ("cancel_ai_preview", CommandKind::Settings),
    ("list_ai_threads", CommandKind::Settings),
    ("get_ai_thread", CommandKind::Settings),
    ("rename_ai_thread", CommandKind::Settings),
    ("delete_ai_thread", CommandKind::Settings),
    ("delete_all_ai_threads", CommandKind::Settings),
    ("list_flagged_ai_threads", CommandKind::Settings),
    ("delete_flagged_ai_threads", CommandKind::Settings),
    ("start_collect_run", CommandKind::Request),
    ("confirm_collect_run", CommandKind::Request),
    ("get_collect_status", CommandKind::Settings),
    ("list_collect_runs", CommandKind::Settings),
    ("test_openai_key", CommandKind::Request),
    ("run_ai_sample", CommandKind::Request),
    ("confirm_ai_preview", CommandKind::Request),
    ("ask_sources", CommandKind::Request),
    ("confirm_ai_chat", CommandKind::Request),
    ("run_reading_help", CommandKind::Request),
    ("explain_selection", CommandKind::Request),
    ("extract_cited_references", CommandKind::Request),
    ("confirm_reading_help", CommandKind::Request),
    ("run_writing_action", CommandKind::Request),
    ("confirm_writing_action", CommandKind::Request),
    ("generate_study_cards", CommandKind::Request),
    ("confirm_study_generation", CommandKind::Request),
    ("plan_matrix_fill", CommandKind::Request),
    ("confirm_matrix_fill", CommandKind::Request),
    ("preview_matrix_plan", CommandKind::Settings),
    ("get_matrix_fill_status", CommandKind::Settings),
    ("list_cell_provenance", CommandKind::Settings),
    ("set_cell_provenance_state", CommandKind::Settings),
    ("confirm_row_provenance", CommandKind::Settings),
    ("undo_ai_fill", CommandKind::Settings),
];

pub fn find(id: &str) -> Option<&'static Feature> {
    FEATURES.iter().find(|f| f.id == id)
}
