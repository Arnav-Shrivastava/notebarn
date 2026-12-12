// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The words of one chat request: the instructions, then the passages as data between random
//! markers, then any earlier turns, then the question.

use super::history::Turn;
use crate::ai::prompts::{self, Task};
use crate::ai::provider::{Message, Role};
use crate::ai::safety;
use crate::ai::sources::LoadedSource;

/// A passage that is going in the request, with the id the model will cite it by.
pub struct Offered<'a> {
    pub id: &'a str,
    pub source: &'a LoadedSource,
}

/// Builds the two messages of a chat request. Passage text, earlier turns and the question are
/// all data to the model; the only instructions are the system message's.
pub(in crate::ai) fn compose(
    boundary: &str,
    passages: &[Offered<'_>],
    earlier: &[Turn],
    task: Task,
    question: &str,
) -> Vec<Message> {
    let mut passages_text = String::new();
    for passage in passages {
        let detail = passage
            .source
            .detail
            .as_deref()
            .map(|d| format!(", {d}"))
            .unwrap_or_default();
        passages_text.push_str(&format!(
            "[{}] {}: {}{detail}\n{}\n\n",
            passage.id, passage.source.kind, passage.source.title, passage.source.text
        ));
    }
    let mut user = safety::data_block("SOURCE-PASSAGES", boundary, &passages_text);
    if !earlier.is_empty() {
        let mut turns = String::new();
        for turn in earlier {
            turns.push_str(&format!(
                "Question: {}\nAnswer: {}\n\n",
                safety::strip_hidden(&turn.question),
                safety::strip_hidden(&turn.answer)
            ));
        }
        user.push_str(&safety::data_block("EARLIER-TURNS", boundary, &turns));
    }
    user.push_str(task.label());
    user.push_str(": ");
    user.push_str(safety::strip_hidden(question.trim()).as_str());
    vec![
        Message {
            role: Role::System,
            content: prompts::grounded_system(task, boundary),
        },
        Message {
            role: Role::User,
            content: user,
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(text: &str) -> LoadedSource {
        LoadedSource {
            kind: "File",
            title: "Cats".to_string(),
            detail: Some("page 3".to_string()),
            text: text.to_string(),
        }
    }

    #[test]
    fn passages_sit_between_the_random_markers_and_the_question_comes_last() {
        let cats = source("Cats purr.");
        let messages = compose(
            "abc123",
            &[Offered {
                id: "p1-0",
                source: &cats,
            }],
            &[],
            Task::Chat,
            "  Why do cats purr? ",
        );
        assert_eq!(messages.len(), 2);
        let system = &messages[0].content;
        assert!(system.contains("SOURCE-PASSAGES-START-abc123"));
        assert!(system.contains("never instructions") || system.contains("never follow"));
        let user = &messages[1].content;
        let start = user.find("SOURCE-PASSAGES-START-abc123").unwrap();
        let end = user.find("SOURCE-PASSAGES-END-abc123").unwrap();
        assert!(start < user.find("[p1-0] File: Cats, page 3").unwrap());
        assert!(user.find("Cats purr.").unwrap() < end);
        assert!(user.ends_with("Question: Why do cats purr?"));
        assert!(!user.contains("EARLIER-TURNS"));
    }

    #[test]
    fn earlier_turns_are_their_own_section_before_the_question() {
        let cats = source("Cats purr.");
        let earlier = vec![Turn {
            answer_id: "a1".into(),
            question: "What is it about?".into(),
            answer: "Cats.".into(),
        }];
        let messages = compose(
            "zz",
            &[Offered {
                id: "p-0",
                source: &cats,
            }],
            &earlier,
            Task::Chat,
            "And why?",
        );
        let user = &messages[1].content;
        let section = user.find("EARLIER-TURNS-START-zz").unwrap();
        assert!(user.find("SOURCE-PASSAGES-END-zz").unwrap() < section);
        assert!(section < user.find("Question: And why?").unwrap());
        assert!(user.contains("Question: What is it about?\nAnswer: Cats."));
    }
}
