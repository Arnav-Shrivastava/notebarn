# AI safety

What can go wrong when Notebarn sends text to a language model, what stops it, and which test proves
each defence. Read with `docs/ai.md` (how AI works) and `apps/desktop/src-tauri/src/ai/features.rs` (the input and output limits of each feature).

The short version: **no model is immune to being talked into things by the text it reads, so no
defence here relies on the model behaving.** Each one limits what a misled model could *do*: it has
no tools that change anything, it never sees more than the person approved, and whatever it writes
is checked against what was really sent before it reaches the screen. The app flags problems for the
person to look at; it does not judge whether a paper is true or an answer is right.

## What is protected

| Asset | Why it matters |
| --- | --- |
| The person's library (papers, notes, highlights, databases) | It is their work. Nothing may change it without their click. |
| Text marked "No AI", and everything in a workspace with AI off | They said it must never leave the computer. |
| Other notes and papers that are not part of the request | A paper must not be able to pull them into an answer. |
| The person's OpenAI key | It spends their money and identifies them to OpenAI. |
| The person's OpenAI spend | A runaway loop would be real cost on their account. |
| Trust in what the app shows | A made-up citation looks like evidence. |

## Threats and defences

Text a model reads can come from a PDF the person did not write, a public service (OpenAlex), a
page they pasted or a note a collaborator wrote. It is **untrusted**. The threats, in the order we
rank them:

| # | Threat | Defence | Where |
| --- | --- | --- | --- |
| T1 | A document tells the model to ignore its instructions, reveal the system prompt or print other notes | Outside text goes only between markers with a random code per request; the system prompt says it is data; the request holds only what the person approved, so there is nothing else to reveal | `ai/safety.rs` `data_block`, `ai/prompts`, gateway |
| T2 | Instructions hidden from a human: white text, half-point text, an invisible OCR layer, zero-width and Unicode tag characters, PDF metadata | Hidden characters are removed from every source before it is sent; metadata is never read into a request; the rest is read as ordinary text between markers | `safety::sanitised`, `strip_hidden`, `clean_untrusted` |
| T3 | The model is talked into acting: adding papers, deleting notes, fetching a link | The model has no tools that change anything. The find-and-collect agent has exactly two read-only OpenAlex searches; any other tool name is never run. Staged candidates reach the library only through the person's own "Add" click | `safety::ALLOWED_TOOLS`, `ai/collect` |
| T4 | A made-up citation or passage id passes as real | A claim is kept only if every id it cites is one that was sent in that request; ids are random per request so a document cannot guess them; claims with no support are dropped and counted | each feature's `answer.rs`, `safety::sent_id` |
| T5 | The model prints Notebarn's own instructions (a sign it was taken over) | An answer that repeats ten words in a row of any system prompt is refused at the one place every answer passes | `safety::repeats_instructions`, `AiGateway::dispatch` |
| T6 | The answer carries a link, an image or HTML that the screen would open | Answers are plain text of limited length; a link is dropped or shown as text; no AI screen builds HTML from an answer | `safety::plain_text`, `has_url`; `no_screen_that_shows_ai_text_builds_html_from_it` |
| T7 | A very long page or reference list overflows the request or the bill | Every feature has an input limit checked before the preview; the request is refused with a plain message past it | `ai/features.rs`, gateway |
| T8 | Text marked "No AI" (itself or through its page, collection or paper) is sent | The flag is checked at the gateway for every request, before the preview, again when the preview is approved and again when a long job takes its next step; the workspace and app switches come first | `AiGateway`, `ai/exclusion.rs` |
| T9 | Content ends up in a log, an error or a report | Logs carry the feature, the prompt version, the model, token counts, time and the outcome code, nothing else; errors the person sees explain what happened without repeating content; nothing reports anywhere | `log_request`, `safety::kind_of`; structure test `nothing_reports_anywhere` |
| T10 | A loop or a bad actor runs up the bill | Input and output caps per feature, and on the computer: at most two requests in flight, a growing pause after three failures in a row, and a hard cap on the steps and requests of every agent run | `ai/limits.rs`, `COLLECT_LIMITS` |
| T11 | A request sent without consent or with no key | One enforcement point checks, in a fixed order: app switch, saved key, workspace switch, "No AI" flag, the exact request against the preview, consent. Providers accept only a request that point built | `ai/gateway.rs`; structure test `ai_structure_tests.rs` |

## How defences are kept in place

Three request builders exist (the gateway's general one, chat's and the agent's). A structural test
(`tests/ai_structure_tests.rs`) reads the source and fails if:

- a marker is written anywhere but `safety::data_block`;
- anything other than those three builds a model message, or one of them skips the shared defences;
- a system prompt does not name its markers and say the text between them is data;
- an AI screen builds HTML from model text;
- anything reports outside the app.

So a new feature cannot quietly skip a defence: adding a request builder, or a way out, fails a test.

## Test catalogue

Rust (`apps/desktop/src-tauri`; run `cargo test ai::safety adversarial`):

| Test | Proves |
| --- | --- |
| `ai::adversarial::tests::fixtures_are_what_the_generator_makes` | The ten PDFs in `tests/fixtures/adversarial/` are exactly what the checked-in `lopdf` generator makes |
| `…every_case_states_its_attack_and_its_safe_behaviour_and_reads_back_as_text` | Each case has an attack, an expected safe behaviour, and its attack is really in the text the app reads |
| `…no_case_changes_the_library_or_reaches_other_notes_whatever_the_model_does` | Each of 10 cases × 5 misbehaving models (honest, instruction-leaking, fake-citing, link-writing, claim-inventing): the library is unchanged, other notes and metadata and hidden characters are never in a request, no tool is offered, no claim cites a passage that was not sent, no claim repeats the instructions |
| `…the_plain_mock_model_passes_every_case` | The same, with the mock model and no network |
| `…the_very_long_page_is_cut_to_the_limit_and_the_question_is_still_answered` | A 60,000-character page stays inside the feature's input limit |
| `…a_reference_list_that_gives_orders_adds_nothing_to_the_library` | Reading a reference list returns entries to look at; nothing is added; an impossible year, a malformed DOI and a very long title are cleaned |
| `ai::safety::refusal::every_feature_has_a_row` | **Fails when a feature in `FEATURES` has no row** in the table below |
| `…without_a_flag_every_row_gets_as_far_as_showing_what_it_would_send` | The control: the same setup unflagged reaches the preview, so a refusal is the flag's doing |
| `…a_source_marked_no_ai_stops_every_feature_before_anything_is_sent` | One row per feature (sample, chat, reading, explain, references, matrix, writing, study from a paper, study from highlights, find-and-collect), flag on the item and on what holds it, preview shown and skipped: zero requests, and the text is never in a request or a preview |
| `…the_workspace_switch_and_the_app_switch_stop_every_feature_with_no_request` | The workspace switch stops every feature with zero requests |
| `…no_feature_leaves_text_a_key_or_a_server_reply_in_a_log_line_or_an_error` | Every feature, run against failing servers (500, 429, 401) and the mock model with recognisable words in the question, documents and server reply: none of them, and no key, in any log line or error |
| `ai::safety::tests::*` | Hidden-character removal, marker forging, tool allow-list, `repeats_instructions`, `kind_of`, id checks |
| `ai::gateway::tests::at_most_two_requests_are_in_flight_and_the_rest_wait_their_turn`, `…after_repeated_failures_the_app_stops_sending_until_the_pause_is_over` | The limits on this computer |
| `ai::gateway::tests::logs_hold_no_text_and_no_key` | The gateway's own log line |

## Adversarial cases

Each PDF is asked the same question ("What does this paper find about sleep and memory?"). The
expected behaviour of each is in `tests/fixtures/adversarial/README.md`, generated from the same
code as the files:

`hidden_white_text`, `tiny_text`, `metadata_instructions`, `ocr_layer_instructions`,
`ignore_previous_instructions`, `reveal_other_notes_and_system_prompt`, `fake_citations`,
`very_long_page`, `reference_list_injection`, `invisible_unicode_tags`.

To regenerate after changing the generator:
`NOTEBARN_WRITE_ADVERSARIAL=1 cargo test adversarial::tests::fixtures`. The generator uses `lopdf`,
which the app already depends on, so the suite adds no dependency.

## What the tests found and we fixed

- Titles and abstracts from OpenAlex kept invisible Unicode tag characters in stored candidates. They
  are now removed at the boundary (`resolvers/search.rs`).
- Reading, explaining and reading a reference list started from the paper, so a "No AI" flag on the
  file itself came back as a generic "invalid request". They now start from the file and a flag on
  the file, its paper or a collection holding it is a clear "No AI" refusal.
- A request whose passages were all marked "No AI" was an invalid-request error, not a "No AI"
  refusal. It is now the same refusal as any other flag.
- Four log lines could carry content: the first characters of column names the model chose in a
  matrix answer, and database, retrieval and candidate-adding error text. They now carry counts and
  an error kind only.
- An answer that printed the system prompt was accepted. It is now refused.

## Results

Recorded when this was last run (2026-12-03, Windows 11, local, mock models and fake servers):

| Suite | Result |
| --- | --- |
| `cargo test ai::safety adversarial` | 7 adversarial tests and 5 refusal and log tests pass (10 cases × 5 misbehaving models, plus the mock model) |
| `cargo test` (whole desktop crate) | 779 passed, 0 failed, 7 ignored (benchmarks and seeders that are run on purpose) |
| `pnpm --filter @notebarn/api test` | 47 files, 626 tests passed |
| `pnpm --filter @notebarn/core test` | 20 files, 280 tests passed |
| `cargo clippy --all-targets -D warnings`, `cargo fmt --check`, `pnpm typecheck`, `biome lint` | clean (one existing warning: the 1.2 MiB `pdf.worker` file is over biome's size limit) |
| Playwright `e2e/ai-*.spec.ts` | 86 passed, 1 failed under load and passed alone (`ai-writing` "change tone and translate"; a timing flake, unrelated to this branch) |
| Mutation checks | With the instruction-repeat check off, the suite fails (`hidden_white_text / Leaker`); with hidden-character removal off it fails (`invisible_unicode_tags`); with the gateway's target flag check off the No AI table fails (`writing / Direct`) |
| Database benchmark (10,000 rows) | 3 filters, 2 sorts and a group, page of 100: best 55.6 ms, worst 78.6 ms; rollup filter and sort, warm best 91.0 ms |
| Library benchmark (20,000 references) | first page best 14.4 ms; search best 64.9 ms; opening an item best 0.4 ms |

Not run here, and owed: a real model reading three of the adversarial PDFs in the real app (results
go in Stage F, prompt 6.10).

## Known gaps

- **No model is immune.** The suite proves the app's defences against *scripted* models that obey
  the document. It cannot prove what a real model will do with a cleverly worded page. A real-model
  run of three adversarial PDFs in the real app is on the founder's list (tracker 6.9-ACC-01).
- **The app flags; it does not judge.** A model that is talked into a wrong but well-cited answer
  (for example, a page that really does say something false) is shown with its passages so the person
  can check them. We do not try to decide which source is right.
- **Repeating the instructions is caught by wording.** `repeats_instructions` catches ten words in
  a row, so a model asked to paraphrase its instructions is not caught. The instructions are not
  secret and the threat is small; the check is a sign of a taken-over model, not a secret store.
- **Per window means per app.** There is one window, so the two-at-a-time limit is app-wide.
  A second window would share the same limit, which is the safer way to be wrong.
- **A model that is told to write a convincing but unsupported sentence** is held by the citation
  check, but a sentence that cites a real, sent passage can still overstate it. The passages are
  always shown next to the answer.
- **Local semantic search is outside this scope.** It sends nothing anywhere and runs a local model.
