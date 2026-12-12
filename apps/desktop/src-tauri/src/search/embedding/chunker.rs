// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Cutting a page's text into passages a small model can read.
//!
//! A passage is about 300 tokens (the model reads at most 512), made of whole paragraphs where it
//! can and whole sentences where a paragraph is long, and it overlaps the next passage by about 50
//! tokens so an idea that falls on a boundary is whole in one of them. Every passage keeps where it
//! came from: the character range inside the text it was cut from, so a result can point at the
//! page and the words.
//!
//! Sizes are counted in words, because the chunker must not depend on the model. English academic
//! text comes to about 1.35 tokens a word with this model's tokenizer (measured in
//! `docs/ai.md`), so 220 words is about 300 tokens and 35 words is about 50.

use std::ops::Range;

/// How big passages are, in words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChunkSettings {
    /// The size a passage grows to before it is cut.
    pub target_words: usize,
    /// How many words of the previous passage the next one starts with.
    pub overlap_words: usize,
}

impl Default for ChunkSettings {
    fn default() -> Self {
        Self {
            target_words: 220,
            overlap_words: 35,
        }
    }
}

/// A passage and where it sits in the text it was cut from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chunk {
    /// The first character, counting characters (not bytes) from the start of the text.
    pub char_start: usize,
    /// One past the last character.
    pub char_end: usize,
    pub text: String,
}

impl Chunk {
    pub fn char_range(&self) -> Range<usize> {
        self.char_start..self.char_end
    }
}

struct Word {
    start: usize,
    end: usize,
    /// A blank line follows this word.
    ends_paragraph: bool,
    ends_sentence: bool,
}

fn split_words(chars: &[char]) -> Vec<Word> {
    let mut words = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i].is_whitespace() {
            i += 1;
            continue;
        }
        let start = i;
        while i < chars.len() && !chars[i].is_whitespace() {
            i += 1;
        }
        let end = i;
        // A word before a gap holding two line breaks ends a paragraph.
        let line_breaks = chars[end..]
            .iter()
            .take_while(|c| c.is_whitespace())
            .filter(|c| **c == '\n')
            .count();
        // A sentence ends at . ? ! or an ellipsis, even inside closing quotes or brackets.
        let last = chars[start..end]
            .iter()
            .rev()
            .find(|c| !matches!(c, '"' | '\'' | ')' | ']' | '\u{201d}' | '\u{2019}'))
            .copied()
            .unwrap_or(chars[end - 1]);
        words.push(Word {
            start,
            end,
            ends_paragraph: line_breaks >= 2,
            ends_sentence: matches!(last, '.' | '?' | '!' | '\u{2026}'),
        });
    }
    words
}

/// Cuts `text` into overlapping passages. Empty or whitespace-only text gives none.
pub fn chunk_text(text: &str, settings: ChunkSettings) -> Vec<Chunk> {
    let chars: Vec<char> = text.chars().collect();
    let words = split_words(&chars);
    let count = words.len();
    if count == 0 {
        return Vec::new();
    }
    let target = settings.target_words.max(1);
    let overlap = settings.overlap_words.min(target / 2);
    // A tail shorter than this joins the passage before it instead of standing alone.
    let smallest_tail = (target / 5).max(1);
    let search_floor = target * 3 / 5;

    let slice = |from: usize, to: usize| -> String { chars[from..to].iter().collect() };

    let mut chunks = Vec::new();
    let mut first = 0usize;
    loop {
        let hard_end = first + target;
        let end = if hard_end >= count || count - hard_end < smallest_tail {
            count
        } else {
            // Prefer to cut after a paragraph, then after a sentence, in the last stretch.
            let low = first + search_floor;
            (low..=hard_end)
                .rev()
                .find(|&e| words[e - 1].ends_paragraph)
                .or_else(|| (low..=hard_end).rev().find(|&e| words[e - 1].ends_sentence))
                .unwrap_or(hard_end)
        };
        let char_start = words[first].start;
        let char_end = words[end - 1].end;
        chunks.push(Chunk {
            char_start,
            char_end,
            text: slice(char_start, char_end),
        });
        if end >= count {
            break;
        }
        first = end.saturating_sub(overlap).max(first + 1);
    }
    chunks
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(n: usize, prefix: &str) -> String {
        (0..n)
            .map(|i| format!("{prefix}{i}"))
            .collect::<Vec<_>>()
            .join(" ")
    }

    fn small() -> ChunkSettings {
        ChunkSettings {
            target_words: 20,
            overlap_words: 4,
        }
    }

    #[test]
    fn empty_and_blank_text_give_no_passages() {
        assert!(chunk_text("", small()).is_empty());
        assert!(chunk_text("  \n\n \t ", small()).is_empty());
    }

    #[test]
    fn short_text_is_one_passage_that_is_the_text() {
        let text = "A short note about nothing much.";
        let chunks = chunk_text(text, small());
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].text, text);
        assert_eq!(
            (chunks[0].char_start, chunks[0].char_end),
            (0, text.chars().count())
        );
    }

    #[test]
    fn offsets_map_back_to_the_text_even_with_multibyte_characters() {
        let text = format!(
            "Étude sur les « réseaux » de neurones — très utiles.\n\n{}\n\n{} 日本語のテキスト。",
            words(70, "mot"),
            words(30, "wort")
        );
        let chunks = chunk_text(&text, small());
        assert!(chunks.len() > 3);
        let all: Vec<char> = text.chars().collect();
        for chunk in &chunks {
            let from_text: String = all[chunk.char_range()].iter().collect();
            assert_eq!(from_text, chunk.text);
            assert_eq!(chunk.text, chunk.text.trim(), "no stray space at the ends");
        }
    }

    #[test]
    fn passages_overlap_and_cover_the_whole_text() {
        let text = words(100, "w");
        let chunks = chunk_text(&text, small());
        assert!(chunks.len() > 4);
        assert_eq!(chunks.first().unwrap().char_start, 0);
        assert_eq!(chunks.last().unwrap().char_end, text.chars().count());
        for pair in chunks.windows(2) {
            assert!(
                pair[1].char_start < pair[0].char_end,
                "each passage starts before the previous one ends"
            );
            assert!(
                pair[1].char_start > pair[0].char_start,
                "and always moves forward"
            );
        }
        let shared: usize = chunks[0]
            .text
            .split_whitespace()
            .filter(|w| chunks[1].text.split_whitespace().any(|x| x == *w))
            .count();
        assert_eq!(shared, 4, "the overlap is the configured number of words");
    }

    #[test]
    fn no_passage_is_much_bigger_than_the_target() {
        let text = words(1000, "w");
        for chunk in chunk_text(&text, ChunkSettings::default()) {
            assert!(chunk.text.split_whitespace().count() <= 220 + 220 / 5);
        }
    }

    #[test]
    fn a_cut_prefers_the_end_of_a_paragraph() {
        let first_paragraph = format!("{}.", words(16, "a"));
        let second_paragraph = words(30, "b");
        let text = format!("{first_paragraph}\n\n{second_paragraph}");
        let chunks = chunk_text(&text, small());
        assert!(
            chunks[0].text.ends_with("a15."),
            "cut at the paragraph: {:?}",
            chunks[0].text
        );
    }

    #[test]
    fn a_cut_falls_back_to_the_end_of_a_sentence() {
        let text = format!("{}. {}", words(15, "a"), words(40, "b"));
        let chunks = chunk_text(&text, small());
        assert!(
            chunks[0].text.ends_with("a14."),
            "cut at the sentence: {:?}",
            chunks[0].text
        );
    }

    #[test]
    fn a_tiny_tail_joins_the_passage_before_it() {
        let text = words(22, "w");
        let chunks = chunk_text(&text, small());
        assert_eq!(
            chunks.len(),
            1,
            "two words left over do not get a passage of their own"
        );
    }

    #[test]
    fn the_same_text_always_gives_the_same_passages() {
        let text = words(300, "w");
        assert_eq!(chunk_text(&text, small()), chunk_text(&text, small()));
    }
}
