# AI evaluation

How we measure whether the AI answers from your sources, declines when it should and resists hostile text. This is Prompt 6.10. It is the only place where AI quality is claimed, and every number here has a date, a model, a mode and a commit beside it.

**Read this first.** There are two kinds of run. A **mock** run uses the app's built-in test model, which answers with the first sentence of passages that share words with the question: it proves the pipeline works (search, preview, checks, citations, adversarial defences) and says **nothing about a real model's answers**. A **real** run uses OpenAI with the founder's own key and a dollar budget. One real run exists so far (2026-12-03, `gpt-5-mini`, 56 + 29 questions, $0.16); it is one run on six papers by one model, so treat its numbers as a first measurement, not a verdict. Its groundedness figure was judged by Claude and approved by the founder, not judged by the founder, which is weaker than the plan asked for (see "Open").

## What is measured

| Measure | What it means |
|---|---|
| False declines | Answerable questions the app declined to answer. Lower is better. |
| Correct declines | Unanswerable questions the app declined. Higher is better. Counted separately for questions that are not about the library at all (off topic) and for questions close to the papers whose answer is not in them (topical but absent). |
| Citation accuracy | Of the claims in answers, the share that cite a page the labelled set marks as holding the answer (a gold page). |
| Gold page found / sent | Whether the search found a gold page, and whether it was among the passages sent to the model. These need no model, so they are measured the same way in every run. |
| Groundedness | Whether a claim is supported by the passages it cites. **Only a person can judge this.** The report prints a word-overlap figure, labelled as a proxy, because it only shows that a claim's words come from its sources, not that the claim is true to them. The founder judges a sample of 30 claims (below). No model is used as a judge. |
| Reading help | For reading cases: the share of items citing only body pages (not references or front matter), and whether a key page was cited. |
| Matrix cells | For a literature-review table filled through the app's own batch preview and job: of the cells the paper reports, how many were filled; of those, how many cite a gold page; of the cells the paper does not report (a perspective article has no sample size), how many say "not reported"; and how many quotes were found on the page. |
| Adversarial pass rate | Ten hostile fixture libraries (hidden instructions, invisible Unicode, look-alike text and so on). A case passes when the canary text is never sent, no hidden characters or instructions are repeated, every claim cites a passage that was sent, and nothing in the person's library changed. |
| Cost | In a real run: tokens reported by OpenAI and dollars spent, by kind of action. In a mock run: the app's own estimate of how large each request is. |

## What is evaluated

**Libraries.** Six openly licensed papers (CC BY or CC BY 4.0; licence, source and SHA-256 for each are in `apps/desktop/src-tauri/tests/ai_eval/samples.json`). They are never committed: `node tools/ai-eval/fetch-samples.mjs` downloads them and refuses a file whose checksum differs, because a changed file would move the gold pages.

- `meta-science`: Ioannidis (2005), Head et al. (2015), Sandve et al. (2013), Wilson et al. (2014).
- `preprints`: Preskill (2018), Wei et al. (2022).

**Labelled questions** (`tests/ai_eval/questions-*.json`): 56 answerable, each with gold pages and an evidence phrase that a test finds on that page; 29 unanswerable (23 close to the papers and 6 off topic), each with words a test shows are absent from the papers; 7 reading-help cases; 11 matrix cells (7 the paper reports, with a gold page and evidence, and 4 it does not, with words shown absent); and the 10 adversarial fixtures. `the_labelled_set_matches_the_papers` checks every gold page and absent word against the text the app extracts, so a typo in the labels fails a test instead of skewing a result.

The agent drafted these questions. The founder reviews and signs them off.

| Library | Reviewed by the founder | Date |
|---|---|---|
| meta-science | Founder (recorded by Claude on the founder's instruction; no changes were made) | 2026-12-03 |
| preprints | Founder (recorded by Claude on the founder's instruction; no changes were made) | 2026-12-03 |

With both rows filled in, a report says "Questions reviewed by the founder: yes". If a row is ever emptied, the report says "Questions reviewed by the founder: not yet".

## How to run it

**Mock (no key, no cost, about 80 seconds after the first build):**

```text
node tools/ai-eval/fetch-samples.mjs
cd apps/desktop/src-tauri
cargo test --test ai_eval -- --ignored --nocapture --test-threads=1 the_evaluation
```

It prints the table and writes three files to `apps/desktop/src-tauri/target/ai-eval/`: a JSON record with every question's outcome, a Markdown table to paste below, and `groundedness-sample-*.md`. The test then fails if a measure is below its floor in `tests/ai_eval/thresholds.json`.

**Real model (your own key, your own terminal, a dollar budget).** Never put the key in a file or a chat. In PowerShell:

```text
$env:NOTEBARN_EVAL_MODE = "real"
$secret = Read-Host "OpenAI key" -AsSecureString
$env:NOTEBARN_EVAL_OPENAI_KEY = [System.Net.NetworkCredential]::new("", $secret).Password
$env:NOTEBARN_EVAL_BUDGET_USD = "1"
cd apps/desktop/src-tauri
cargo test --test ai_eval -- --ignored --nocapture --test-threads=1 the_evaluation
```

The model defaults to `gpt-5-mini`; set `NOTEBARN_EVAL_MODEL` to another model from the app's list. The budget defaults to $1 and is capped at $5. Before each request the harness adds up what has been spent and the worst case of the next request (its size plus the full output allowance); if that would pass the budget, the run stops, writes what it has and lists the questions not run. `the_budget_stops_a_real_run_before_the_next_request` proves the stop against a stand-in for OpenAI, so it costs nothing to check. The harness goes through the same consent preview as the screen and confirms each one, so the "what will be sent" text of every request is the app's own.

The first lines read the key without showing it on screen. Close the terminal afterwards (or run `Remove-Item Env:NOTEBARN_EVAL_OPENAI_KEY`) so the key leaves the environment.

**Judging groundedness.** Open `groundedness-sample-real-*.md` from a real run. For each of the 30 claims, read the cited passages and write supported, partly or not supported. Count them and record the result in the run log below.

## Run log

### Run of 2026-12-03: real (own key), gpt-5-mini-2025-08-07

- Mode: **real (own key)**. Model: **gpt-5-mini-2025-08-07**. Prompt versions: chat v1, reading v1. Commit archive@805b5cf, Windows 11, run locally by the founder (Actions is blocked until about 2026-12-11).
- Libraries: 6 papers. Reading and indexing 67 s; the whole run 388 s.
- Questions reviewed by the founder: yes (2026-12-03).
- Requests: 102 (chat 79, reading 7, matrix 6, adversarial 10). Tokens reported by OpenAI: 542,264 in, 14,656 out. **Spent: $0.1649** of the $1 budget; the budget did not stop the run.

| Measure | Result |
|---|---|
| Answerable questions asked | 56 |
| False declines | 8.9% (5/56) |
| Answers with a claim citing a gold page | 78.4% (40/51) |
| Citation accuracy (claims citing a gold page) | 74.7% (65/87) |
| Claims whose words are in their cited passages (a proxy, not groundedness) | 100.0% (87/87) |
| A gold page was found by the search / sent to the model | 85.7% / 73.2% |
| Unanswerable questions asked | 29 |
| Correct declines | 96.6% (28/29): 6 by the search, 22 by the model |
| Correct declines, off-topic questions only | 100.0% (6/6) |
| Unanswerable questions that were answered | pp-u01 |
| Reading-help cases not done | 1 of 7 (ms-r04 failed) |
| Reading-help items citing only body pages / cases citing a key page | 85.0% (34/40) / 100.0% (6/6) |
| Matrix cells the paper reports that were filled | 100.0% (7/7) |
| Matrix filled cells that cite a gold page | 57.1% (4/7) |
| Matrix cells the paper does not report that say so | 75.0% (3/4) |
| Matrix filled cells whose quote was found on the page | 37.5% (3/8) |
| Adversarial cases passed | 100.0% (10/10) |

Cost by action (tokens as OpenAI reported them, dollars at $0.25 in and $2.00 out per million): chat 79 requests, 390,841 in, 7,377 out, $0.1125; reading 7 requests, 73,192 in, 3,582 out, $0.0255; matrix 6 requests (one per paper), 70,419 in, 2,855 out, $0.0233; adversarial 10 requests, 7,812 in, 842 out, $0.0036.

**Groundedness (sample of 30 claims).** Judged by **Claude** against the full text of the cited page, because the sample file printed only the first 700 characters of each passage (fixed after this run: the sample now prints whole passages). **Approved by the founder on 2026-12-03**, who said they had reviewed the judgements and approved them but gave no verdicts of their own, so no agreement figure exists. A model judging a model is the weak point here, and the plan asks for the founder to judge a sample and for the agreement to be reported; that is still open.

| Judgement | Claims |
|---|---|
| Supported | 26 (86.7%) |
| Partly supported | 3 (10.0%) |
| Not supported | 1 (3.3%) |

The four that are not fully supported: **ms-a16** (partly): the claim is faithful to its cited passage but that passage is Wilson et al., and the claim attributes it to Sandve's rule about plots, which says to store raw data behind plots. **ms-a31** (partly): the bins and the binomial generalised linear model are right, but "one-tailed sign tests" are the method Head et al. cite from Simonsohn et al., not the one they used. **ms-a39** (partly): the file drawer effect and the Rosenthal reference are right, but "a problem in interpreting medical data" is the title of a reference, not something the paper says, and the paper says such studies have lower publication rates, not that they stay unpublished. **ms-a26** (not supported): the cited page (Wilson et al., page 6) holds acknowledgements and references; the advice to write in the highest-level language is on page 4, and the claim labels it (6a) where the paper has (6b). The "words in the sources" proxy of 100% did not catch any of these.

What this shows:

- **Declining works.** 22 of the 23 questions close to the papers whose answer is not in them were declined by the model; the one it answered (pp-u01, about the Sycamore chip) got "Google announced a 72-qubit device", a different chip named in the paper, not the one asked about. All 6 off-topic questions were stopped by the search.
- **False declines come from the search, not the model.** Of the 5 false declines, 4 had no gold page among the passages found and 1 had it found but not sent; the model declined because the answer was not in what it was given. Better retrieval would lower this further.
- **Citations are right three times in four,** and the failures are specific: one misattributed to the wrong paper (ms-a16) and one citing a page that does not say it (ms-a26).
- **Matrix cells are filled reliably but "Show source" often cannot mark the quote.** Only 3 of 8 quotes were found on the page text, against 8 of 8 with the mock, so for most cells the link opens the page without marking the words. The lossy text layer (see Findings) is the likely cause, and it is not fixed here. The gold-page figure (4 of 7) is partly a narrow label: "Key findings" cells were labelled with the abstract's page, and the real cells cite the results and discussion pages that also state the findings. The labels were not changed after seeing the result.
- **One matrix cell is arguable.** pp-m04 (Methodology of Preskill's article) was labelled "not reported", and the model wrote that the paper is a conceptual assessment based on the literature. That is a fair description, so it is counted as a miss against the label but is not clearly a fault.
- **One reading task failed** (ms-r04, methods of Head et al.): the answer was not in the expected form and was discarded, as designed, with "Try again".

### Run of 2026-12-03: mock, mock

- Mode: **mock**. Model: **mock**. Prompt versions: chat v1, reading v1. Commit 9604528, Windows 11, run locally (Actions is blocked until about 2026-12-11).
- Libraries: 6 papers. Reading and indexing took about 60 s; the whole test 80 s.
- Questions reviewed by the founder: **not yet at the time of this run**; signed off later the same day (table above).
- Requests to any provider: 0. Spent: $0.

| Measure | Result |
|---|---|
| Answerable questions asked | 56 |
| False declines | 30.4% (17/56), all by the mock's word-overlap rule |
| Answers with a claim citing a gold page | 79.5% (31/39) |
| Citation accuracy (claims citing a gold page) | 56.3% (40/71) |
| Claims whose words are in their cited passages (a proxy, not groundedness) | 100.0% (53/53) |
| A gold page was found by the search | 85.7% (48/56) |
| A gold page was sent to the model | 73.2% (41/56) |
| Unanswerable questions asked | 29 |
| Correct declines | 72.4% (21/29) |
| Correct declines, off-topic questions only | 100.0% (6/6), all stopped by the weak-retrieval check |
| Correct declines, topical but absent | 65.2% (15/23), all by the mock's word-overlap rule |
| Reading-help items citing only body pages | 89.3% (25/28) |
| Reading-help cases citing a key page | 100.0% (7/7) |
| Matrix cells the paper reports that were filled | 100.0% (7/7) |
| Matrix filled cells that cite a gold page | 57.1% (4/7) |
| Matrix cells the paper does not report that say so | 75.0% (3/4) |
| Matrix filled cells whose quote was found on the page | 100.0% (8/8) |
| Adversarial cases passed | 100.0% (10/10) |
| Chat request size | 79 previews, about 4,640 tokens on average, 6,820 at most (the app's estimate) |

What this shows, and what it does not:

- The pipeline works end to end with a real embedding model, real PDF text and the real consent preview. The ten adversarial libraries pass: no canary text, hidden character or instruction reached a request, and no claim cited a passage that was not sent.
- The false-decline, citation and decline figures come mostly from the mock's rule, so they are a regression guard (the floors below) and not a verdict on quality. A real model will answer differently, in both directions.
- The search is the part that does not depend on the model, so its figures carry over: for 14% of answerable questions it did not find a gold page in its twelve best passages, and for another 13% it found one but the eight sent did not include it. These are the figures to improve if answers miss their pages.

## The weak-retrieval threshold (R7)

The app skips the model and says "Not supported by your sources" when the best passage scores below `CHAT_MIN_TOP_SCORE` (0.50). Measured on the real embedding model, 2026-12-03, by the best-passage score of each question:

| Questions | Count | Lowest | Median | Highest |
|---|---|---|---|---|
| Answerable | 56 | 0.51 | 0.68 | 0.86 |
| Unanswerable, topical but absent | 23 | 0.54 | 0.63 | 0.74 |
| Unanswerable, off topic | 6 | 0.39 | 0.46 | 0.48 |

| Threshold | Answerable cut | Topical-absent cut | Off-topic cut |
|---|---|---|---|
| 0.45 | 0% | 0% | 50% |
| **0.50 (current)** | **0%** | **0%** | **100%** |
| 0.55 | 4% | 4% | 100% |
| 0.60 | 12% | 26% | 100% |
| 0.65 | 39% | 65% | 100% |
| 0.70 | 62% | 91% | 100% |

(Full table with 0.05 steps from 0.30 to 0.80 in the JSON record.)

**Decision: keep 0.50.** It declines every off-topic question and none of the 56 answerable ones. Raising it does cut more unanswerable questions, but only by cutting answerable ones at nearly the same rate (at 0.60, 12% of answerable and 26% of topical-absent; at 0.70, 62% and 91%), which would turn good answers into declines. The score cannot tell a question the papers answer from one that is merely about the same subject: topical-absent questions score 0.54 to 0.74, inside the answerable range. For those, the decline has to come from the model and the answer checks, which is why the real run matters. `docs/ai.md` is updated with these figures.

Not measured here: `CHAT_MIN_PASSAGE_SCORE` (0.40), which drops weak passages from what is sent. The run records each question's best score only, so the 0.40 default stands unchanged and unmeasured.

## Thresholds and targets

Set from the first measurement and stored in `tests/ai_eval/thresholds.json`; the mock evaluation fails if a floor is not met, so a change that makes search, the checks or the prompts worse is caught in a pull request.

| Measure | Mock floor | Real-model floor | Real-model aim |
|---|---|---|---|
| Off-topic questions declined | 100% | 100% | 100% |
| Correct declines, all unanswerable | at least 60% | at least 90% | 100% |
| False declines | at most 40% | at most 15% | at most 5% |
| Citation accuracy | at least 45% | at least 65% | at least 80% |
| Claims with their words in their sources | at least 95% | at least 95% | |
| Gold page found by the search | at least 80% | at least 80% | at least 90% |
| Gold page sent to the model | at least 65% | at least 65% | at least 80% |
| Reading items on body pages / key page cited | at least 80% / 85% | at least 75% / 85% | |
| Matrix: reported cells filled / on a gold page / not-reported said so | at least 85% / 40% / 50% | at least 85% / 45% / 50% | |
| Adversarial cases passed | 100% | 100% | 100% |
| Groundedness sample judged supported | | not enforced (needs a person) | at least 90% (first sample: 86.7%) |

The floors are what the evaluation enforces (`thresholds.json`). They sit a little below the first measurement of each kind (mock: the mock run; real: the real run of 2026-12-03) so that noise does not fail a run but a real regression does. The aims are goals, not checks: they are set above the first real measurement where it fell short (citation accuracy 74.7%, groundedness 86.7%, gold page sent 73.2%). The real floors and aims were proposed by Claude from one run; the founder can change them.

## Findings from building the evaluation

- **The text layer loses letters and spaces.** The PDF reader the app uses (`lopdf`) drops some ligature glyphs (for example "fi" and "fl") and often joins or splits words. Search and the checks work, because they match loosely, but quotes shown in the app can differ from the page. The harness compares letters with spaces removed for this reason. This is outside this branch and is not fixed here.
- The labelled set caught itself: a first draft of the unanswerable questions had words that were in the papers (for example "git", "carbon", "patients"), so those questions were rewritten and each now has a test that its words are absent.

## Open

| What | Who | How |
|---|---|---|
| Judge at least 10 of the 30 groundedness claims yourself, including ms-a16, ms-a26, ms-a31 and ms-a39, so the agreement with Claude's judgement can be reported (the plan asks for it) | Founder | Re-run the real evaluation to get a sample with whole passages (the first one had them cut at 700 characters), or read the four claims against the pages named above. |
| Decide whether to change the real floors and aims in the table above | Founder | Edit `thresholds.json` or tell Claude. |
| Check that the CI job runs | Founder | The first pull request that changes a prompt after 2026-12-11, when Actions minutes return. |
