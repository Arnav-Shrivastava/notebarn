// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! The scheduler, hand-made cards and the review list. None of it uses the AI gateway, a plan, an
//! account or the network.

use chrono::{DateTime, Duration, TimeZone, Utc};

use super::scheduler::{self, Grade, Schedule};
use super::store::{self, NewCard};
use super::types::{CardKind, CardState, DeckSource};
use crate::ai::settings;
use crate::ai::testing::Fx;
use crate::error::AppError;

fn day(n: i64) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 1, 9, 0, 0).unwrap() + Duration::days(n)
}

fn good_run(grades: &[Grade]) -> Vec<Schedule> {
    let mut schedule = Schedule::NEW;
    grades
        .iter()
        .map(|g| {
            schedule = scheduler::next(schedule, *g);
            schedule
        })
        .collect()
}

// ---- the scheduler ------------------------------------------------------------------------------

#[test]
fn good_answers_stretch_the_interval_one_six_then_by_ease() {
    let run = good_run(&[Grade::Good; 5]);
    let intervals: Vec<i64> = run.iter().map(|s| s.interval_days).collect();
    // 1 day, 6 days, then the last interval times the ease (2.5, which a good answer keeps).
    assert_eq!(intervals, vec![1, 6, 15, 38, 95]);
    assert!(run.iter().all(|s| (s.ease - 2.5).abs() < 1e-9));
    assert_eq!(run[4].repetitions, 5);
}

#[test]
fn easy_raises_the_ease_and_hard_lowers_it() {
    let easy = scheduler::next(Schedule::NEW, Grade::Easy);
    assert!((easy.ease - 2.6).abs() < 1e-9);
    let hard = scheduler::next(Schedule::NEW, Grade::Hard);
    assert!((hard.ease - 2.36).abs() < 1e-9);
    assert_eq!(
        hard.interval_days, 1,
        "a hard first answer still schedules a day"
    );
}

#[test]
fn the_interval_uses_the_ease_before_the_answer() {
    let after_two = good_run(&[Grade::Good, Grade::Good])[1];
    let hard = scheduler::next(after_two, Grade::Hard);
    assert_eq!(hard.interval_days, 15, "6 days x the old ease 2.5");
    assert!((hard.ease - 2.36).abs() < 1e-9);
}

#[test]
fn again_starts_over_and_is_due_now_without_touching_the_ease() {
    let before = good_run(&[Grade::Easy, Grade::Easy, Grade::Easy])[2];
    let again = scheduler::next(before, Grade::Again);
    assert_eq!(again.repetitions, 0);
    assert_eq!(again.interval_days, 0);
    assert!((again.ease - before.ease).abs() < 1e-9);
    assert_eq!(scheduler::due_at(day(0), again), day(0));
    let back = scheduler::next(again, Grade::Good);
    assert_eq!(back.interval_days, 1, "after a miss the climb begins again");
}

#[test]
fn the_ease_never_drops_below_one_point_three_and_the_interval_has_a_ceiling() {
    let mut schedule = Schedule::NEW;
    for _ in 0..40 {
        schedule = scheduler::next(schedule, Grade::Hard);
    }
    assert!((schedule.ease - scheduler::MIN_EASE).abs() < 1e-9);
    assert!(schedule.interval_days <= scheduler::MAX_INTERVAL_DAYS);

    let mut easy = Schedule::NEW;
    for _ in 0..40 {
        easy = scheduler::next(easy, Grade::Easy);
    }
    assert_eq!(easy.interval_days, scheduler::MAX_INTERVAL_DAYS);
}

#[test]
fn due_dates_are_whole_days_after_the_answer() {
    let s = scheduler::next(Schedule::NEW, Grade::Good);
    assert_eq!(scheduler::due_at(day(0), s), day(1));
    assert_eq!(Grade::from_number(0), None);
    assert_eq!(Grade::from_number(5), None);
    assert_eq!(Grade::from_number(3), Some(Grade::Good));
}

// ---- hand-made cards ---------------------------------------------------------------------------

struct Study {
    fx: Fx,
    paper: String,
    highlight: String,
}

impl Study {
    fn new() -> Self {
        let fx = Fx::new();
        let paper = fx.reference("Sleep and memory", "");
        let attachment = fx.attachment(Some(&paper), None, "paper.pdf");
        let highlight = fx.annotation(
            &attachment,
            4,
            "A night of sleep  helped students recall\n 18% more words.",
        );
        // AI is off everywhere: study must not care.
        settings::set_app_enabled(&fx.db, false).unwrap();
        Self {
            fx,
            paper,
            highlight,
        }
    }

    fn ws(&self) -> &str {
        &self.fx.ws
    }
}

#[test]
fn a_card_from_a_highlight_has_the_highlight_as_its_answer_and_a_deck_for_the_paper() {
    let s = Study::new();
    let card = store::card_from_highlight(
        &s.fx.db,
        s.ws(),
        &s.highlight,
        "  How much did sleep help recall? ",
        None,
    )
    .unwrap();
    assert_eq!(card.front, "How much did sleep help recall?");
    assert_eq!(
        card.back,
        "A night of sleep helped students recall 18% more words."
    );
    assert_eq!(card.kind, CardKind::Flashcard);
    assert_eq!(card.state, CardState::Active);
    assert!(!card.ai_generated);
    assert_eq!(card.annotation_id.as_deref(), Some(s.highlight.as_str()));
    assert_eq!(card.reference_id.as_deref(), Some(s.paper.as_str()));
    assert_eq!(card.page_number, Some(4));

    let decks = store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap();
    assert_eq!(decks.len(), 1);
    assert_eq!(decks[0].name, "Sleep and memory");
    assert_eq!(decks[0].source_type, DeckSource::Reference);
    assert_eq!(decks[0].source_id.as_deref(), Some(s.paper.as_str()));

    // A second card for the same paper goes in the same deck.
    store::card_from_highlight(&s.fx.db, s.ws(), &s.highlight, "Another question?", None).unwrap();
    let decks = store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap();
    assert_eq!((decks.len(), decks[0].card_count), (1, 2));
}

#[test]
fn a_card_needs_a_question_and_a_highlight_with_words() {
    let s = Study::new();
    for front in ["", "   "] {
        assert!(matches!(
            store::card_from_highlight(&s.fx.db, s.ws(), &s.highlight, front, None),
            Err(AppError::Validation(_))
        ));
    }
    let attachment = s.fx.attachment(Some(&s.paper), None, "other.pdf");
    let empty = s.fx.annotation(&attachment, 1, "   ");
    let error = store::card_from_highlight(&s.fx.db, s.ws(), &empty, "Q?", None).unwrap_err();
    assert!(error.to_string().contains("no text"), "{error}");
    assert!(matches!(
        store::card_from_highlight(&s.fx.db, s.ws(), "nope", "Q?", None),
        Err(AppError::NotFound { .. })
    ));
    let too_long = "q".repeat(store::FRONT_MAX + 1);
    assert!(store::card_from_highlight(&s.fx.db, s.ws(), &s.highlight, &too_long, None).is_err());
    assert_eq!(
        store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap().len(),
        0,
        "nothing was made"
    );
}

#[test]
fn a_highlight_of_another_workspace_is_not_used() {
    let s = Study::new();
    let other = s.fx.second_workspace();
    assert!(matches!(
        store::card_from_highlight(&s.fx.db, &other, &s.highlight, "Q?", None),
        Err(AppError::NotFound { .. })
    ));
}

#[test]
fn a_card_can_be_written_by_hand_edited_and_deleted() {
    let s = Study::new();
    let deck = store::create_deck(
        &s.fx.db,
        s.ws(),
        " Exam  ",
        DeckSource::Manual,
        None,
        day(0),
    )
    .unwrap();
    assert_eq!(deck.name, "Exam");
    let card = store::create_card(&s.fx.db, s.ws(), &deck.id, "2 + 2?", "4").unwrap();
    assert_eq!(card.state, CardState::Active);
    let edited = store::update_card(&s.fx.db, &card.id, "2 + 3?", "5").unwrap();
    assert_eq!(
        (edited.front.as_str(), edited.back.as_str()),
        ("2 + 3?", "5")
    );
    assert!(store::create_card(&s.fx.db, s.ws(), &deck.id, "", "x").is_err());
    store::rename_deck(&s.fx.db, &deck.id, "Maths exam").unwrap();
    assert_eq!(
        store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap()[0].name,
        "Maths exam"
    );
    store::delete_card(&s.fx.db, &card.id).unwrap();
    assert!(store::list_cards(&s.fx.db, &deck.id).unwrap().is_empty());
    assert!(store::delete_card(&s.fx.db, &card.id).is_err());
}

#[test]
fn deleting_a_deck_takes_its_cards_out_of_study() {
    let s = Study::new();
    let deck =
        store::create_deck(&s.fx.db, s.ws(), "Temp", DeckSource::Manual, None, day(0)).unwrap();
    store::create_card(&s.fx.db, s.ws(), &deck.id, "Q?", "A").unwrap();
    assert_eq!(
        store::due_cards(&s.fx.db, s.ws(), None, day(0), 50)
            .unwrap()
            .total,
        1
    );
    store::delete_deck(&s.fx.db, &deck.id).unwrap();
    assert_eq!(
        store::due_cards(&s.fx.db, s.ws(), None, day(0), 50)
            .unwrap()
            .total,
        0
    );
    assert!(store::list_decks(&s.fx.db, s.ws(), day(0))
        .unwrap()
        .is_empty());
}

// ---- reviewing, with no key, no account and no network ------------------------------------------

fn deck_with(s: &Study, fronts: &[&str]) -> (String, Vec<String>) {
    let deck =
        store::create_deck(&s.fx.db, s.ws(), "Deck", DeckSource::Manual, None, day(0)).unwrap();
    let ids = fronts
        .iter()
        .map(|front| {
            store::create_card(&s.fx.db, s.ws(), &deck.id, front, "Answer")
                .unwrap()
                .id
        })
        .collect();
    (deck.id, ids)
}

fn due_fronts(s: &Study, at: DateTime<Utc>) -> Vec<String> {
    store::due_cards(&s.fx.db, s.ws(), None, at, 50)
        .unwrap()
        .cards
        .into_iter()
        .map(|c| c.front)
        .collect()
}

#[test]
fn a_new_card_is_due_and_a_good_answer_moves_it_a_day_out() {
    let s = Study::new();
    let (_, ids) = deck_with(&s, &["One?", "Two?"]);
    let due = store::due_cards(&s.fx.db, s.ws(), None, day(0), 50).unwrap();
    assert_eq!(due.total, 2);

    let result = store::review(&s.fx.db, &ids[0], 3, day(0), None).unwrap();
    assert_eq!(result.interval_days, 1);
    assert_eq!(result.due_at, "2026-12-02T09:00:00.000Z");
    assert!((result.ease - 2.5).abs() < 1e-9);

    assert_eq!(due_fronts(&s, day(0)), vec!["Two?"]);
    assert_eq!(
        due_fronts(&s, day(1)),
        vec!["One?", "Two?"],
        "the reviewed card is due again a day later, before the new one"
    );
    let count = store::due_cards(&s.fx.db, s.ws(), None, day(1), 1).unwrap();
    assert_eq!(
        (count.total, count.cards.len()),
        (2, 1),
        "the count is the whole list, not the page"
    );
}

#[test]
fn intervals_follow_the_answers_across_sittings() {
    let s = Study::new();
    let (_, ids) = deck_with(&s, &["Q?"]);
    let mut at = day(0);
    let mut seen = Vec::new();
    for _ in 0..4 {
        let result = store::review(&s.fx.db, &ids[0], 3, at, None).unwrap();
        seen.push(result.interval_days);
        at += Duration::days(result.interval_days);
        assert_eq!(
            due_fronts(&s, at - Duration::hours(1)).len(),
            0,
            "not due before its day"
        );
        assert_eq!(due_fronts(&s, at).len(), 1, "due on its day");
    }
    assert_eq!(seen, vec![1, 6, 15, 38]);
}

#[test]
fn again_keeps_the_card_due_in_the_same_sitting() {
    let s = Study::new();
    let (_, ids) = deck_with(&s, &["Q?"]);
    let result = store::review(&s.fx.db, &ids[0], 1, day(0), None).unwrap();
    assert_eq!(result.interval_days, 0);
    assert_eq!(
        due_fronts(&s, day(0)),
        vec!["Q?"],
        "a missed card comes straight back"
    );
    let good = store::review(&s.fx.db, &ids[0], 3, day(0), None).unwrap();
    assert_eq!(good.interval_days, 1, "and starts the climb again");
    assert!(due_fronts(&s, day(0)).is_empty());
}

#[test]
fn a_review_is_kept_with_its_schedule_and_what_was_answered() {
    let s = Study::new();
    let (_, ids) = deck_with(&s, &["Q?"]);
    store::review(&s.fx.db, &ids[0], 2, day(0), Some("  my answer ")).unwrap();
    store::review(&s.fx.db, &ids[0], 4, day(1), None).unwrap();
    let rows: Vec<(i64, i64, f64, String, Option<String>)> = s
        .fx
        .db
        .with_reader(|c| {
            let mut st = c.prepare(
                "SELECT grade, interval_days, ease, due_at, answer_given FROM study_review                  WHERE card_id = ?1 ORDER BY reviewed_at",
            )?;
            let rows = st
                .query_map([&ids[0]], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].0, 2);
    assert_eq!(rows[0].4.as_deref(), Some("my answer"));
    assert_eq!(
        (rows[1].0, rows[1].1),
        (4, 6),
        "the second answer in a row schedules six days"
    );
    assert!(rows[1].4.is_none());
    let answers = store::answers_given(&s.fx.db, &ids[0]).unwrap();
    assert_eq!(answers.len(), 1);
    assert_eq!(answers[0].2, "my answer");
    let card = store::list_cards(
        &s.fx.db,
        &store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap()[0].id,
    )
    .unwrap()
    .remove(0);
    assert_eq!(card.review_count, 2);
    assert_eq!(card.interval_days, Some(6));
}

#[test]
fn a_grade_outside_one_to_four_is_refused_and_records_nothing() {
    let s = Study::new();
    let (_, ids) = deck_with(&s, &["Q?"]);
    for grade in [0, 5, -1] {
        assert!(store::review(&s.fx.db, &ids[0], grade, day(0), None).is_err());
    }
    assert!(store::review(&s.fx.db, "nope", 3, day(0), None).is_err());
    assert_eq!(due_fronts(&s, day(0)), vec!["Q?"]);
}

#[test]
fn draft_cards_are_not_scheduled_until_they_are_accepted() {
    let s = Study::new();
    let (deck, _) = deck_with(&s, &["Mine?"]);
    let draft =
        s.fx.db
            .with_writer(|conn| {
                store::insert_card(
                    conn,
                    &NewCard {
                        workspace_id: s.ws(),
                        deck_id: &deck,
                        front: "Generated?",
                        back: "Yes.",
                        kind: CardKind::Flashcard,
                        choices: &[],
                        annotation_id: Some(&s.highlight),
                        reference_id: Some(&s.paper),
                        page_number: Some(4),
                        ai_generated: true,
                        state: CardState::Draft,
                        model: Some("gpt-5-mini"),
                    },
                )
            })
            .unwrap();

    assert_eq!(
        due_fronts(&s, day(0)),
        vec!["Mine?"],
        "a draft is not in the list"
    );
    let error = store::review(&s.fx.db, &draft, 3, day(0), None).unwrap_err();
    assert!(error.to_string().contains("draft"), "{error}");
    let decks = store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap();
    assert_eq!(
        (
            decks[0].card_count,
            decks[0].due_count,
            decks[0].draft_count
        ),
        (1, 1, 1)
    );
    let no_reviews: i64 =
        s.fx.db
            .with_reader(|c| {
                Ok(c.query_row(
                    "SELECT count(*) FROM study_review WHERE card_id = ?1",
                    [&draft],
                    |r| r.get(0),
                )?)
            })
            .unwrap();
    assert_eq!(no_reviews, 0);

    let accepted = store::set_state(&s.fx.db, &draft, CardState::Active).unwrap();
    assert!(accepted.ai_generated, "it is still marked as made by AI");
    assert_eq!(due_fronts(&s, day(0)).len(), 2);
    store::review(&s.fx.db, &draft, 3, day(0), None).unwrap();
    assert!(
        store::set_state(&s.fx.db, &draft, CardState::Draft).is_err(),
        "an accepted card does not go back to a draft"
    );
}

#[test]
fn a_suspended_card_is_kept_but_not_shown() {
    let s = Study::new();
    let (_, ids) = deck_with(&s, &["Q?"]);
    store::set_state(&s.fx.db, &ids[0], CardState::Suspended).unwrap();
    assert!(due_fronts(&s, day(0)).is_empty());
    assert!(store::review(&s.fx.db, &ids[0], 3, day(0), None).is_err());
    store::set_state(&s.fx.db, &ids[0], CardState::Active).unwrap();
    assert_eq!(due_fronts(&s, day(0)).len(), 1);
}

#[test]
fn the_list_can_be_limited_to_one_deck_and_the_deck_counts_follow_the_day() {
    let s = Study::new();
    let (first, ids) = deck_with(&s, &["A?"]);
    let other =
        store::create_deck(&s.fx.db, s.ws(), "Other", DeckSource::Manual, None, day(0)).unwrap();
    store::create_card(&s.fx.db, s.ws(), &other.id, "B?", "b").unwrap();
    assert_eq!(
        store::due_cards(&s.fx.db, s.ws(), Some(&first), day(0), 50)
            .unwrap()
            .total,
        1
    );
    store::review(&s.fx.db, &ids[0], 3, day(0), None).unwrap();
    let today = store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap();
    assert_eq!((today[0].card_count, today[0].due_count), (1, 0));
    let tomorrow = store::list_decks(&s.fx.db, s.ws(), day(1)).unwrap();
    assert_eq!((tomorrow[0].card_count, tomorrow[0].due_count), (1, 1));
}

#[test]
fn a_card_outlives_its_highlight_and_its_paper() {
    let s = Study::new();
    let card = store::card_from_highlight(&s.fx.db, s.ws(), &s.highlight, "Q?", None).unwrap();
    s.fx.db
        .with_writer(|c| {
            c.execute("DELETE FROM annotation WHERE id = ?1", [&s.highlight])?;
            c.execute("DELETE FROM reference WHERE id = ?1", [&s.paper])?;
            Ok(())
        })
        .unwrap();
    let kept =
        s.fx.db
            .with_reader(|c| store::card(c, &card.id))
            .unwrap()
            .unwrap();
    assert_eq!(
        kept.back,
        "A night of sleep helped students recall 18% more words."
    );
    assert_eq!((kept.annotation_id, kept.reference_id), (None, None));
    assert_eq!(due_fronts(&s, day(0)), vec!["Q?"]);
}

#[test]
fn a_library_of_five_thousand_cards_lists_what_is_due_and_takes_a_review_quickly() {
    let s = Study::new();
    let deck =
        store::create_deck(&s.fx.db, s.ws(), "Big", DeckSource::Manual, None, day(0)).unwrap();
    s.fx.db
        .with_writer(|c| {
            let tx = c.transaction()?;
            for i in 0..5_000 {
                store::insert_card(
                    &tx,
                    &NewCard {
                        workspace_id: s.ws(),
                        deck_id: &deck.id,
                        front: &format!("Question {i}?"),
                        back: "Answer",
                        kind: CardKind::Flashcard,
                        choices: &[],
                        annotation_id: None,
                        reference_id: None,
                        page_number: None,
                        ai_generated: false,
                        state: CardState::Active,
                        model: None,
                    },
                )?;
            }
            tx.commit()?;
            Ok(())
        })
        .unwrap();

    let started = std::time::Instant::now();
    let due = store::due_cards(&s.fx.db, s.ws(), None, day(0), 50).unwrap();
    let listed = started.elapsed();
    assert_eq!((due.total, due.cards.len()), (5_000, 50));

    let started = std::time::Instant::now();
    store::review(&s.fx.db, &due.cards[0].id, 3, day(0), None).unwrap();
    let reviewed = started.elapsed();

    let started = std::time::Instant::now();
    let decks = store::list_decks(&s.fx.db, s.ws(), day(0)).unwrap();
    let counted = started.elapsed();
    assert_eq!((decks[0].card_count, decks[0].due_count), (5_000, 4_999));

    println!("5,000 cards: due list {listed:?}, one review {reviewed:?}, deck counts {counted:?}");
    let budget = std::time::Duration::from_millis(250);
    assert!(listed < budget && reviewed < budget && counted < budget);
}
