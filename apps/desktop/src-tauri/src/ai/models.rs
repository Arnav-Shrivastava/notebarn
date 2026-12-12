// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The short list of models the person can pick from with their own key. To change it, edit
//! `MODELS`, then update `docs/ai.md`.

use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
}

pub const DEFAULT_MODEL: &str = "gpt-5-mini";

pub const MODELS: &[ModelInfo] = &[
    ModelInfo {
        id: "gpt-5-mini",
        label: "GPT-5 mini",
        description: "Balanced speed, quality and cost. The default.",
    },
    ModelInfo {
        id: "gpt-5-nano",
        label: "GPT-5 nano",
        description: "Fastest and cheapest. Best for short, simple requests.",
    },
    ModelInfo {
        id: "gpt-5",
        label: "GPT-5",
        description: "Strongest reasoning. Costs the most on your own key.",
    },
];

pub fn is_known(id: &str) -> bool {
    MODELS.iter().any(|m| m.id == id)
}

/// The model a request uses: the person's choice if it is on the list, otherwise the default.
pub fn resolve(choice: Option<&str>) -> &'static str {
    choice
        .and_then(|id| MODELS.iter().find(|m| m.id == id))
        .map_or(DEFAULT_MODEL, |m| m.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_listed_model_can_be_chosen() {
        assert_eq!(MODELS.len(), 3);
        for model in MODELS {
            assert_eq!(resolve(Some(model.id)), model.id);
        }
    }

    #[test]
    fn a_choice_not_on_the_list_falls_back_to_the_default() {
        assert_eq!(resolve(Some("not-a-model")), DEFAULT_MODEL);
        assert_eq!(resolve(None), DEFAULT_MODEL);
    }
}
