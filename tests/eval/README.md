# Evaluation set for the integrity checks

A small, labelled set that measures how often three checks that ship are right:

1. **Reference check** (Verified, Details differ, Not found, Possibly hallucinated): real, altered and invented citations.
2. **Retraction flags**: papers on a retraction list, papers that are not, and DOIs that only look like them.
3. **Source notes**: whether a reference is recognised as a preprint, and whether a journal is matched against a list.

It uses **bibliographic metadata only**: titles, authors, years, journals, DOIs. No abstracts, no article text, no PDFs.

## Run it

```sh
pnpm eval
```

That is the whole command. It runs offline against recorded responses, takes a few seconds, prints each figure with its 95 % interval and the count behind it, and **fails if any figure is below its floor**. It is also part of `cargo test`.

Needs Rust and nothing else. It never contacts a service and never uses a key.

## What it prints

```
ok   real: share Verified                  0.97 (0.85 to 0.99), 33 of 34    floor >= 0.80
```

The number is the share, the brackets are the Wilson 95 % interval, and the last part is the count. With rows in the tens the interval is wide: a result of 1.00 on 20 rows is still compatible with a true rate near 0.84. Read the interval, not only the number.

It also prints what each kind of row was given, how well each kind of alteration was caught, the rows the check got wrong, and who labelled the rows.

## The floors

`thresholds.json` holds the floors. They were written on 2026-12-10, **before the set was run for the first time**, and they are not changed to fit a result. A change to a floor is a change to what Notebarn promises and needs its own pull request that says why.

| Check | Figure | Floor |
|---|---|---|
| Reference check | Real papers given Verified | at least 0.80 |
| | Real papers wrongly flagged (the false-flag rate) | at most 0.10 |
| | Altered papers flagged (recall) | at least 0.80 |
| | Invented papers flagged (recall) | at least 0.90 |
| | Invented papers given Verified (the worst error) | 0 |
| | Precision of the flag | at least 0.90 |
| | Out-of-coverage papers given Possibly hallucinated | 0 |
| | Rows where no service could be asked | at most 0.05 |
| Retraction flags | Precision and recall | at least 0.95 each |
| | Lookalike DOIs matched | 0 |
| Source notes | Preprint precision and recall | at least 0.95 each |
| | Journal-list precision and recall | at least 0.95 each |

**Flagged** means the reference check said Details differ, Not found or Possibly hallucinated. **Precision of the flag** is the share of flagged real-coverage rows that really were altered or invented. **Out of coverage** means a source the public services list unevenly (a book, a thesis, a report, a work in another language): the check may say it could not find it, but must never say Possibly hallucinated.

A real citation the check cannot confirm is a harm too, so the false-flag rate has a ceiling of its own.

## What is in the folder

| File | What it holds |
|---|---|
| `citations.json` | The citation rows: `label` (real, altered, invented), `alteration` (what was changed, for altered rows), `coverage` (in or out), `fields`, `derived_from`, `source` and `labelled_by` |
| `retractions.json` | A retraction list and the DOIs checked against it: retracted papers, the same DOIs written another way, lookalikes and controls |
| `source_hints.json` | Preprint cases and journal-list cases |
| `cassettes/responses.json` | The recorded answers of the public services to the citation rows, by request address |
| `thresholds.json` | The floors and the minimum number of rows for each part |

## How the rows were made, and who labelled them

**Every row was labelled by an agent from public records.** On 2026-12-10 the founder spot-checked 15 of the 89 citation rows (`real`, `alt` and `inv` 001 to 005) and found them correct; those say `agent_reviewed_by_founder`. No other row has been reviewed by a person, and each says so in `labelled_by` (`agent`). The honest reading of the results is therefore "the check agrees with labels made from public data", not "the check is this accurate in general".

- **Real** (35): 25 journal articles and conference papers whose fields were read from the Crossref record of the DOI on 2026-12-10; 5 arXiv preprints written from the public arXiv listing; 5 sources outside the services' strongest coverage (two books, a thesis, a report, a paper in German).
- **Altered** (30), made from real rows by a fixed rule, and each says which row it came from: a word of the title changed, the first author swapped, the year moved three years on, the DOI of another paper, the DOI dropped and a title word changed, and the title of one paper with the authors and journal of another.
- **Invented** (24): titles, authors and journals made up by the agent. Twelve have no DOI, six have a DOI that is not registered (the suffix says so), and six carry the real DOI of an unrelated paper.
- **Retractions**: the retracted papers and papers with an expression of concern come from Crossref's public `update-to` records, which carry the Retraction Watch data Crossref hosts. The list built from them is not the full Retraction Watch file, so this tests the **matching** (DOI forms, lookalikes, notice kinds), not how complete any list is. Controls are the real papers above.
- **Source notes**: the preprint cases use DOIs that Crossref lists as posted content under each server's prefix, and the journal cases use a small list written for this set. The journal cases test the **matching** of names and ISSNs, not any journal's quality.

An invented row could, by bad luck, describe a paper that exists. If a result says an invented row was "Verified", look at the matching record before blaming the check, and fix the label if it is wrong.

## Limits

- **Small.** Under 100 citation rows, so intervals are wide. Passing the floors does not remove the Beta marker from any check.
- **One set, no held-out split.** The floors were set before the first run, but the matching code was tuned earlier on other fixtures, and this set was not frozen away from the person who wrote the matching code. A held-out split, labelled by a person, is the next step.
- **Recorded answers age.** The services change. The recordings are from 2026-12-10.
- **English-language journal articles dominate.** The out-of-coverage rows are five.
- **Not covered here:** the passage-support check and systematic review, which are not built (see `docs/contributing-ideas-phase7.md`), and AI features, which have their own evaluation in `apps/desktop/src-tauri/tests/ai_eval`.

## Add a case

1. **Pick the file.** A citation goes in `citations.json`; a retraction case in `retractions.json`; a preprint or journal case in `source_hints.json`.
2. **Copy a row** of the same kind and change it. Use a new `id` that is not in the file. Give the row an honest `source` (where the fields came from) and set `labelled_by` to `agent` if a tool wrote it, `founder` if the project's maintainer wrote it from their own library, or `agent_reviewed_by_founder` if a maintainer checked an agent's row. Do not claim a review that did not happen.
3. **Citation rows only: record the services' answers.** This asks the public services about the new rows, one request at a time within each service's limits, and needs the network:

   ```sh
   EVAL_RECORD=1 cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --test eval_integrity reference_check -- --nocapture
   ```

   On Windows PowerShell set the variable first with `$env:EVAL_RECORD = "1"`. Recording only adds answers that are not in `cassettes/responses.json` yet, so existing rows keep their answers. It is refused when `CI` is set. Commit the changed `cassettes/responses.json` with your rows.
4. **Run `pnpm eval`** and look at the printed worst errors. A row the check gets wrong is useful: do not delete it to pass. Either the check has a bug (open an issue with the row) or the label is wrong (fix it and say why in the pull request).
5. **Metadata only.** Do not paste abstracts, article text or anything copyrighted. Bodies are trimmed when recorded (abstracts, reference lists and similar fields are dropped).

To refresh an old recording, delete its entries from `cassettes/responses.json` and record again.

## Rules for the data

- Public bibliographic metadata only. No personal data, no email addresses, no keys.
- Invented rows must be obviously made up. Do not pick the name of a real person on purpose as an invented author; a chance match with a common name cannot be ruled out, so keep invented authors few and ordinary.
- Keep the files sorted and stable so a diff shows what changed.
