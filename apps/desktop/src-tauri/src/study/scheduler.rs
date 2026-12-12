// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The review scheduler: SM-2, in this app, on this computer.
//!
//! No key, no account and no network: a card's next date comes from its own answers and nothing
//! else. The answer buttons are the four of the review screen (1 again, 2 hard, 3 good, 4 easy);
//! they stand for SM-2's quality scores 1, 3, 4 and 5.
//!
//! - A first good answer schedules the card for 1 day, the second for 6 days, and after that the
//!   last interval times the card's ease, rounded.
//! - "Again" starts the card over and leaves it due now, so it comes back in the same sitting. The
//!   ease is not changed by it.
//! - The ease starts at 2.5, moves with each answer by SM-2's formula and never goes below 1.3.
//! - The interval uses the ease the card had before this answer.

use chrono::{DateTime, Duration, Utc};

pub const START_EASE: f64 = 2.5;
pub const MIN_EASE: f64 = 1.3;
/// No card waits longer than ten years.
pub const MAX_INTERVAL_DAYS: i64 = 3650;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Grade {
    Again,
    Hard,
    Good,
    Easy,
}

impl Grade {
    pub fn from_number(n: i64) -> Option<Self> {
        match n {
            1 => Some(Self::Again),
            2 => Some(Self::Hard),
            3 => Some(Self::Good),
            4 => Some(Self::Easy),
            _ => None,
        }
    }

    pub fn number(self) -> i64 {
        match self {
            Self::Again => 1,
            Self::Hard => 2,
            Self::Good => 3,
            Self::Easy => 4,
        }
    }

    /// SM-2's quality score, 0 to 5.
    fn quality(self) -> f64 {
        match self {
            Self::Again => 1.0,
            Self::Hard => 3.0,
            Self::Good => 4.0,
            Self::Easy => 5.0,
        }
    }
}

/// Where a card stands after its latest answer.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Schedule {
    /// Answers in a row that were not "again".
    pub repetitions: u32,
    pub interval_days: i64,
    pub ease: f64,
}

impl Schedule {
    /// A card never answered.
    pub const NEW: Self = Self {
        repetitions: 0,
        interval_days: 0,
        ease: START_EASE,
    };
}

/// The schedule after an answer.
pub fn next(previous: Schedule, grade: Grade) -> Schedule {
    if grade == Grade::Again {
        return Schedule {
            repetitions: 0,
            interval_days: 0,
            ease: previous.ease,
        };
    }
    let interval = match previous.repetitions {
        0 => 1,
        1 => 6,
        _ => {
            let days = (previous.interval_days as f64 * previous.ease).round();
            (days as i64).clamp(1, MAX_INTERVAL_DAYS)
        }
    };
    let miss = 5.0 - grade.quality();
    let ease = (previous.ease + 0.1 - miss * (0.08 + miss * 0.02)).max(MIN_EASE);
    Schedule {
        repetitions: previous.repetitions + 1,
        interval_days: interval,
        ease,
    }
}

/// When a card answered at `answered` with this schedule is due.
pub fn due_at(answered: DateTime<Utc>, schedule: Schedule) -> DateTime<Utc> {
    answered + Duration::days(schedule.interval_days)
}
