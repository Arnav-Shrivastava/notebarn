// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Relative dates in database filters.
//!
//! A saved view such as "Today" has to stay correct as days pass, so a date filter value may be
//! a token instead of a fixed date. The engine turns the token into `YYYY-MM-DD` (local time)
//! each time the query runs.
//!
//! | Token | Meaning |
//! |---|---|
//! | `@today`, `@yesterday`, `@tomorrow` | The current day and its neighbours |
//! | `@today+7`, `@today-3` | A number of days from today |
//! | `@week_start`, `@week_end` | Monday and Sunday of the current week (ISO 8601) |
//! | `@month_start`, `@month_end` | First and last day of the current month |

use chrono::{Datelike, Duration, Local, NaiveDate};

/// Turns a token into a date, or returns `None` when the text is not a token. Text that starts
/// with `@` but is not a known token is also `None`, so a typo is an error in the filter rather
/// than a silent match on nothing.
pub fn resolve_with(text: &str, today: NaiveDate) -> Option<NaiveDate> {
    let token = text.strip_prefix('@')?;
    let simple = match token {
        "today" => Some(today),
        "yesterday" => Some(today - Duration::days(1)),
        "tomorrow" => Some(today + Duration::days(1)),
        "week_start" => {
            Some(today - Duration::days(i64::from(today.weekday().num_days_from_monday())))
        }
        "week_end" => {
            Some(today + Duration::days(6 - i64::from(today.weekday().num_days_from_monday())))
        }
        "month_start" => today.with_day(1),
        "month_end" => {
            let (year, month) = if today.month() == 12 {
                (today.year() + 1, 1)
            } else {
                (today.year(), today.month() + 1)
            };
            NaiveDate::from_ymd_opt(year, month, 1).map(|first| first - Duration::days(1))
        }
        _ => None,
    };
    if simple.is_some() {
        return simple;
    }
    let offset = token.strip_prefix("today")?;
    let days: i64 = offset.parse().ok().filter(|d: &i64| d.abs() <= 36_500)?;
    if !offset.starts_with('+') && !offset.starts_with('-') {
        return None;
    }
    Some(today + Duration::days(days))
}

/// Resolves a filter date value against the current local date. Fixed dates pass through.
pub fn resolve(text: &str) -> String {
    match resolve_with(text, Local::now().date_naive()) {
        Some(date) => date.format("%Y-%m-%d").to_string(),
        None => text.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).expect("valid date")
    }

    #[test]
    fn days_and_offsets_resolve_from_today() {
        let today = day(2026, 11, 20);
        assert_eq!(resolve_with("@today", today), Some(today));
        assert_eq!(resolve_with("@yesterday", today), Some(day(2026, 11, 19)));
        assert_eq!(resolve_with("@tomorrow", today), Some(day(2026, 11, 21)));
        assert_eq!(resolve_with("@today+10", today), Some(day(2026, 11, 30)));
        assert_eq!(resolve_with("@today-20", today), Some(day(2026, 10, 31)));
    }

    #[test]
    fn the_week_runs_monday_to_sunday() {
        // 2026-11-20 is a Friday.
        let friday = day(2026, 11, 20);
        assert_eq!(resolve_with("@week_start", friday), Some(day(2026, 11, 16)));
        assert_eq!(resolve_with("@week_end", friday), Some(day(2026, 11, 22)));
        let monday = day(2026, 11, 16);
        assert_eq!(resolve_with("@week_start", monday), Some(monday));
        assert_eq!(resolve_with("@week_end", monday), Some(day(2026, 11, 22)));
        let sunday = day(2026, 11, 22);
        assert_eq!(resolve_with("@week_start", sunday), Some(day(2026, 11, 16)));
        assert_eq!(resolve_with("@week_end", sunday), Some(sunday));
    }

    #[test]
    fn months_handle_december_and_leap_years() {
        assert_eq!(
            resolve_with("@month_end", day(2026, 12, 5)),
            Some(day(2026, 12, 31))
        );
        assert_eq!(
            resolve_with("@month_end", day(2028, 2, 10)),
            Some(day(2028, 2, 29))
        );
        assert_eq!(
            resolve_with("@month_start", day(2026, 11, 20)),
            Some(day(2026, 11, 1))
        );
    }

    #[test]
    fn fixed_dates_and_unknown_tokens_are_not_resolved() {
        let today = day(2026, 11, 20);
        assert_eq!(resolve_with("2026-11-20", today), None);
        assert_eq!(resolve_with("@someday", today), None);
        assert_eq!(resolve_with("@today+", today), None);
        assert_eq!(resolve_with("@today5", today), None);
        assert_eq!(resolve("2026-11-20"), "2026-11-20");
    }
}
