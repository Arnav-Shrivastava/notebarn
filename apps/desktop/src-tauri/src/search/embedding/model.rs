// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Running the embedding model on this computer. It reads a passage and returns 384 numbers that
//! say what the passage is about; passages about the same thing get similar numbers.
//!
//! The model and the tokenizer are read from the bundled files only (see `model_files`). This
//! module has no network code and neither do the crates it uses (`tract-onnx`, and `tokenizers`
//! built without its download feature).

use super::model_files::CheckedModel;
use super::pin::{MODEL_DIMENSION, MODEL_REPO};
use std::sync::Arc;
use tokenizers::{Tokenizer, TruncationParams};
use tract_onnx::prelude::*;

/// The most tokens the model reads at once. Longer text is cut off.
pub const MAX_TOKENS: usize = 512;

/// The id stored with every vector, so vectors from another model are never mixed with these.
pub fn model_id() -> String {
    format!("{MODEL_REPO}@{}", super::pin::MODEL_REVISION)
}

/// What can go wrong while loading or running the model. The message is for the log, not the
/// person: they are told to reinstall, which is the one thing they can do.
#[derive(Debug)]
pub struct EmbedError(pub String);

impl std::fmt::Display for EmbedError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for EmbedError {}

fn fail<E: std::fmt::Display>(what: &str) -> impl Fn(E) -> EmbedError + '_ {
    move |e| EmbedError(format!("{what}: {e}"))
}

/// Words the model was trained to expect before a short question when it looks for passages.
const QUERY_PREFIX: &str = "Represent this sentence for searching relevant passages: ";

/// A loaded model. Cheap to share: running it takes `&self`.
pub struct Embedder {
    plan: Arc<TypedRunnableModel>,
    tokenizer: Tokenizer,
}

impl Embedder {
    /// Reads the model and the tokenizer. Takes about a third of a second.
    pub fn load(model: &CheckedModel) -> Result<Self, EmbedError> {
        let mut tokenizer = Tokenizer::from_file(model.tokenizer_path())
            .map_err(|e| EmbedError(format!("could not read the tokenizer: {e}")))?;
        tokenizer
            .with_truncation(Some(TruncationParams {
                max_length: MAX_TOKENS,
                ..Default::default()
            }))
            .map_err(|e| EmbedError(format!("could not set the token limit: {e}")))?;
        tokenizer.with_padding(None);

        let mut graph = tract_onnx::onnx()
            .model_for_path(model.onnx_path())
            .map_err(fail("could not read the model"))?;
        let length = graph.symbols.sym("S");
        for input in 0..3 {
            graph = graph
                .with_input_fact(
                    input,
                    InferenceFact::dt_shape(i64::datum_type(), tvec![1.to_dim(), length.to_dim()]),
                )
                .map_err(fail("could not set the model's input"))?;
        }
        let plan = graph
            .into_optimized()
            .map_err(fail("could not prepare the model"))?
            .into_runnable()
            .map_err(fail("could not prepare the model"))?;
        Ok(Self { plan, tokenizer })
    }

    /// The vector for a passage: 384 numbers, scaled to length 1.
    pub fn embed_passage(&self, text: &str) -> Result<Vec<f32>, EmbedError> {
        self.embed(text)
    }

    /// The vector for a search question. Short questions are matched to long passages, so the
    /// model is told that is what this is.
    pub fn embed_query(&self, question: &str) -> Result<Vec<f32>, EmbedError> {
        self.embed(&format!("{QUERY_PREFIX}{question}"))
    }

    /// How many tokens the model would read for this text (before the 512 limit).
    pub fn count_tokens(&self, text: &str) -> usize {
        self.tokenizer
            .encode(text, true)
            .map(|e| e.get_ids().len())
            .unwrap_or(0)
    }

    fn embed(&self, text: &str) -> Result<Vec<f32>, EmbedError> {
        let encoding = self
            .tokenizer
            .encode(text, true)
            .map_err(|e| EmbedError(format!("could not tokenize: {e}")))?;
        let length = encoding.get_ids().len();
        let input = |values: &[u32]| -> TractResult<TValue> {
            let numbers: Vec<i64> = values.iter().map(|&v| i64::from(v)).collect();
            let tensor: Tensor =
                tract_ndarray::Array2::from_shape_vec((1, length), numbers)?.into();
            Ok(tensor.into())
        };
        let outputs = self
            .plan
            .run(tvec!(
                input(encoding.get_ids()).map_err(fail("input"))?,
                input(encoding.get_attention_mask()).map_err(fail("input"))?,
                input(encoding.get_type_ids()).map_err(fail("input"))?
            ))
            .map_err(fail("the model could not read the text"))?;
        let states = outputs[0]
            .to_plain_array_view::<f32>()
            .map_err(fail("the model's answer was not numbers"))?;
        // The first token's state stands for the whole passage (CLS pooling), scaled to length 1.
        let first: Vec<f32> = states
            .slice(tract_ndarray::s![0, 0, ..])
            .iter()
            .copied()
            .collect();
        if first.len() != MODEL_DIMENSION {
            return Err(EmbedError(format!(
                "the model returned {} numbers, expected {MODEL_DIMENSION}",
                first.len()
            )));
        }
        let length = first
            .iter()
            .map(|x| x * x)
            .sum::<f32>()
            .sqrt()
            .max(f32::EPSILON);
        Ok(first.into_iter().map(|x| x / length).collect())
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::search::embedding::model_files::find_and_verify;
    use std::sync::OnceLock;

    /// One model for every test in the process: loading it takes a third of a second.
    pub fn shared() -> Arc<Embedder> {
        static MODEL: OnceLock<Arc<Embedder>> = OnceLock::new();
        MODEL
            .get_or_init(|| {
                let files = find_and_verify(None)
                    .expect("the bundled model is present (run a build that fetches it)");
                Arc::new(Embedder::load(&files).expect("the model loads"))
            })
            .clone()
    }

    pub fn cosine(a: &[f32], b: &[f32]) -> f32 {
        a.iter().zip(b).map(|(x, y)| x * y).sum()
    }

    #[test]
    fn a_vector_has_the_pinned_length_and_unit_size() {
        let v = shared()
            .embed_passage("Cats purr when they are content.")
            .unwrap();
        assert_eq!(v.len(), MODEL_DIMENSION);
        let size: f32 = v.iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!((size - 1.0).abs() < 1e-3, "size {size}");
    }

    #[test]
    fn passages_about_the_same_thing_are_closer_than_passages_about_different_things() {
        let model = shared();
        let cat = model
            .embed_passage("The cat sat on the mat and purred.")
            .unwrap();
        let kitten = model
            .embed_passage("A kitten was resting on the rug, making soft noises.")
            .unwrap();
        let money = model
            .embed_passage("Quarterly revenue rose on strong cloud demand.")
            .unwrap();
        assert!(cosine(&cat, &kitten) > cosine(&cat, &money) + 0.15);
    }

    #[test]
    fn very_long_text_is_cut_to_the_model_limit_instead_of_failing() {
        let long = "The quick brown fox jumps over the lazy dog. ".repeat(400);
        assert!(shared().count_tokens(&long) <= MAX_TOKENS);
        assert_eq!(
            shared().embed_passage(&long).unwrap().len(),
            MODEL_DIMENSION
        );
    }

    #[test]
    fn a_question_finds_the_passage_that_answers_it() {
        let model = shared();
        let answer = model
            .embed_passage("Stabilizer codes detect and correct errors in quantum computers.")
            .unwrap();
        let other = model
            .embed_passage("The bakery sells sourdough bread on weekday mornings.")
            .unwrap();
        let question = model
            .embed_query("how do quantum computers fix errors?")
            .unwrap();
        assert!(cosine(&question, &answer) > cosine(&question, &other));
    }
}
