// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Choosing which pages go in a request: how a paper is cut into parts, where a selection sits on
//! its page, and which pages hold a reference list.

use rusqlite::{params, Connection, OptionalExtension};

use crate::error::AppError;

/// What every page costs on top of its words: the line that names it and the blank line after.
pub const PER_PAGE_OVERHEAD: usize = 200;

/// A page of a file, with how long its text is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PageLen {
    pub number: i64,
    pub chars: usize,
}

/// A file as reading help sees it.
#[derive(Debug, Clone)]
pub struct File {
    pub workspace_id: String,
    pub reference_id: Option<String>,
    pub pages: Vec<PageLen>,
}

/// The file's pages that have text, in order. None when the file is not there (or is in the Trash).
pub fn file(conn: &Connection, attachment_id: &str) -> Result<Option<File>, AppError> {
    let row: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT a.workspace_id, a.reference_id FROM attachment a \
             LEFT JOIN reference r ON r.id = a.reference_id \
             WHERE a.id = ?1 AND a.deleted_at IS NULL \
               AND (a.reference_id IS NULL OR r.deleted_at IS NULL)",
            params![attachment_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((workspace_id, reference_id)) = row else {
        return Ok(None);
    };
    let mut statement = conn.prepare(
        "SELECT page_number, length(text) FROM pdf_page_text \
         WHERE attachment_id = ?1 AND length(trim(text)) > 0 ORDER BY page_number",
    )?;
    let pages = statement
        .query_map(params![attachment_id], |r| {
            Ok(PageLen {
                number: r.get(0)?,
                chars: usize::try_from(r.get::<_, i64>(1)?).unwrap_or(0),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Some(File {
        workspace_id,
        reference_id,
        pages,
    }))
}

/// The text of one page as it is now.
pub fn page_text(
    conn: &Connection,
    attachment_id: &str,
    number: i64,
) -> Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            "SELECT text FROM pdf_page_text WHERE attachment_id = ?1 AND page_number = ?2",
            params![attachment_id, number],
            |r| r.get(0),
        )
        .optional()?)
}

/// Cuts pages into runs that each fit `budget` bytes, in order. A page longer than the budget is
/// kept whole in a run of its own (the request cuts what does not fit).
pub fn parts(pages: &[PageLen], budget: usize) -> Vec<Vec<PageLen>> {
    let mut parts: Vec<Vec<PageLen>> = Vec::new();
    let mut room = 0usize;
    for &page in pages {
        let cost = page.chars.min(budget.saturating_sub(PER_PAGE_OVERHEAD)) + PER_PAGE_OVERHEAD;
        match parts.last_mut() {
            Some(current) if cost <= room => {
                current.push(page);
                room -= cost;
            }
            _ => {
                parts.push(vec![page]);
                room = budget.saturating_sub(cost);
            }
        }
    }
    parts
}

/// Lower-case text with every run of spaces as one space, and for each kept character the position
/// it came from in the original (in characters).
fn squash(text: &str) -> (Vec<char>, Vec<usize>) {
    let mut kept = Vec::new();
    let mut origin = Vec::new();
    let mut last_space = true;
    for (i, c) in text.chars().enumerate() {
        if c.is_whitespace() {
            if !last_space {
                kept.push(' ');
                origin.push(i);
                last_space = true;
            }
        } else {
            kept.extend(c.to_lowercase());
            while origin.len() < kept.len() {
                origin.push(i);
            }
            last_space = false;
        }
    }
    (kept, origin)
}

fn find(haystack: &[char], needle: &[char]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// Where a selection sits in a page's text, as a range of characters, ignoring case and the
/// spacing the two texts may differ in. None when it cannot be found.
pub fn locate(page: &str, selection: &str) -> Option<(usize, usize)> {
    let (text, origin) = squash(page);
    let (wanted, _) = squash(selection);
    let wanted: Vec<char> = wanted
        .into_iter()
        .collect::<String>()
        .trim()
        .chars()
        .collect();
    if wanted.len() < 3 {
        return None;
    }
    if let Some(at) = find(&text, &wanted) {
        let start = origin[at];
        let end = origin[at + wanted.len() - 1] + 1;
        return Some((start, end));
    }
    // The page's text and the selection can differ in a few characters (a hyphen at a line end, a
    // ligature). Look for where each end starts, if the selection is long enough to tell.
    const ENDS: usize = 30;
    if wanted.len() < ENDS * 2 {
        return None;
    }
    let head = find(&text, &wanted[..ENDS])?;
    let tail_start = wanted.len() - ENDS;
    let tail = find(&text[head..], &wanted[tail_start..])? + head;
    let end_at = (tail + ENDS).min(text.len()) - 1;
    Some((origin[head], origin[end_at] + 1))
}

/// A range of `len` characters grown by `around` on each side, kept inside the text.
pub fn window(range: (usize, usize), around: usize, len: usize) -> (usize, usize) {
    (
        range.0.saturating_sub(around),
        range.1.saturating_add(around).min(len),
    )
}

/// The pages at the end of a file that may hold its reference list, in order. When a page has a
/// heading line such as "References", the list starts there.
pub fn reference_pages(
    conn: &Connection,
    attachment_id: &str,
    pages: &[PageLen],
    tail: usize,
) -> Result<Vec<PageLen>, AppError> {
    let from = pages.len().saturating_sub(tail);
    let tail_pages = &pages[from..];
    let mut start = 0usize;
    for (i, page) in tail_pages.iter().enumerate() {
        let Some(text) = page_text(conn, attachment_id, page.number)? else {
            continue;
        };
        if has_reference_heading(&text) {
            start = i;
        }
    }
    Ok(tail_pages[start..].to_vec())
}

fn has_reference_heading(text: &str) -> bool {
    text.lines().any(|line| {
        let line = line
            .trim()
            .trim_end_matches(':')
            .trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c == ' ');
        [
            "references",
            "bibliography",
            "literature cited",
            "works cited",
        ]
        .iter()
        .any(|h| line.eq_ignore_ascii_case(h))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(number: i64, chars: usize) -> PageLen {
        PageLen { number, chars }
    }

    #[test]
    fn pages_are_cut_into_runs_that_fit_the_budget_in_order() {
        let pages: Vec<PageLen> = (1..=6).map(|n| p(n, 1_000)).collect();
        let cut = parts(&pages, 2_500);
        // Each page costs 1,200, so two fit in 2,500.
        let numbers: Vec<Vec<i64>> = cut
            .iter()
            .map(|run| run.iter().map(|page| page.number).collect())
            .collect();
        assert_eq!(numbers, vec![vec![1, 2], vec![3, 4], vec![5, 6]]);
    }

    #[test]
    fn one_page_longer_than_the_budget_still_gets_a_run_of_its_own() {
        let cut = parts(&[p(1, 100), p(2, 50_000), p(3, 100)], 5_000);
        assert_eq!(cut.len(), 3);
        assert_eq!(cut[1][0].number, 2);
    }

    #[test]
    fn no_pages_make_no_parts() {
        assert!(parts(&[], 1_000).is_empty());
    }

    #[test]
    fn a_selection_is_found_whatever_its_case_and_spacing() {
        let page = "Intro.\nThe surface   code detects errors\nin fragile qubits. Next sentence.";
        let (start, end) =
            locate(page, "The surface code detects errors in fragile qubits").unwrap();
        let found: String = page.chars().skip(start).take(end - start).collect();
        assert!(found.starts_with("The surface"));
        assert!(found.ends_with("qubits"));
        assert!(locate(page, "something else entirely").is_none());
        assert!(locate(page, "  ").is_none());
    }

    #[test]
    fn a_long_selection_with_a_small_difference_is_found_by_its_ends() {
        let page = "Before text. We measure stabilizers repeatedly over many rounds of the experiment and \
                    the logical error rate then falls as the distance of the code grows. After text.";
        let selection =
            "We measure stabilizers repeatedly over many rounds of the experi-ment and \
                         the logical error rate then falls as the distance of the code grows.";
        assert!(locate(page, selection).is_some());
    }

    #[test]
    fn the_window_stays_inside_the_text() {
        assert_eq!(window((10, 20), 600, 100), (0, 100));
        assert_eq!(window((700, 710), 600, 5_000), (100, 1_310));
    }

    #[test]
    fn a_references_heading_is_found_with_a_number_or_colon() {
        assert!(has_reference_heading("text\n7. References\n[1] A"));
        assert!(has_reference_heading("text\nBIBLIOGRAPHY:\n[1] A"));
        assert!(!has_reference_heading("We cite references in the text."));
    }
}
