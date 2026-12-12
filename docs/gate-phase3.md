# Founder gate: end of Phase 3

**Status: founder decision recorded (2026-11-21), interview evidence not on file.** The founder says they interviewed prospective users and that those people said they would use Notebarn, and has decided to continue to Phase 4. The interview table below has not been filled in, so the repo does not show how many people were interviewed, who they were or what they said. The tally and the Zotero import check are still open. Nothing below was filled in by the agent.

The gate comes from `docs/04-roadmap.md`: at the end of Phase 3 the private alpha opens and the kill/pivot check runs.

> If fewer than about 6 of 15 interviewees say they would try it with their real library, or if Zotero import quality cannot be made trustworthy, revisit scope before Phase 4.

## Decision

| | |
|---|---|
| **Decision** | **Continue to Phase 4** |
| **Decided by and on** | Founder, 2026-11-21 (stated in a session with the coding agent) |
| **Reason in two sentences** | The founder interviewed prospective users and reports that they said they would use Notebarn. The number of interviews, who they were and their words are not recorded in this file yet, so the 6-of-15 threshold below is not checked against numbers. |

## Criterion 1: would people try it with their real library?

**Threshold:** at least about 6 of 15 interviewees say yes. Below that, revisit scope.

**Evidence on record:** none in this file (founder-reported only, 2026-11-21). The count must be real people who saw the working alpha (or a recording of it), not the landing page alone.

### How to count

1. An interviewee counts as **yes** only if, after seeing the app, they say they would move or try their own library (not a sample) and can name when. "Looks nice" or "maybe someday" is **no**.
2. Record each interview in the table below the same day, in the person's own words. Do not write a summary in place of what they said.
3. Keep names out. Use a role and a number.

### Interviews

| # | Role and field | Date | Saw | Would try with real library? | Their words (what would make them, what would stop them) |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |
| 6 | | | | | |
| 7 | | | | | |
| 8 | | | | | |
| 9 | | | | | |
| 10 | | | | | |
| 11 | | | | | |
| 12 | | | | | |
| 13 | | | | | |
| 14 | | | | | |
| 15 | | | | | |

**Tally:** _yes_ ___ / 15 (not recorded). **Result against the threshold:** _founder reports a positive result; not verifiable from this file until the rows above are filled in_.

### Themes to write up after the tally

- What did people use today to capture, read, take notes and cite? What breaks?
- What stopped people saying yes? Group the reasons and count them.
- What did people ask for that the product does not do? Which of those fall in Phases 4 to 10?
- Which tools do they pay for, and what for?

## Criterion 2: can Zotero import quality be made trustworthy?

**Threshold:** a person can bring in a real library and trust that nothing was lost or changed.

**Evidence from engineering (already measured, see `tools/phase2-exit-check.md`):** the Zotero importer preserves items, collections, tags, notes and attachment links on the fixtures used, ingests about 1,278 items per second on a 3,000-item library, and re-importing the same source creates no duplicates.

**What is still missing:** a real tester's own library. Fixtures are not the same as the variety of real libraries (odd item types, missing fields, huge attachment folders).

| Question | Answer | Evidence |
|---|---|---|
| Did the tester import their own Zotero library? | | |
| Did every item, collection, tag, note and attachment arrive? Any that did not? | | |
| Did they notice anything changed or missing without being told? | | |
| Did they trust it enough to keep using Notebarn for that library? | | |

**Result against the threshold:** _not evaluated_.

## Engineering exit criteria for Phase 3

These are measured, not opinions. Numbers and how they were taken are in `tools/phase3-exit-check.md`.

| Criterion (from the roadmap) | Where to read the result |
|---|---|
| Typing latency under 16 ms in a 10,000-word page | Exit check, section 1 |
| 10,000-row database scrolls smoothly | Exit check, section 2 |
| Undo and redo reliable | Exit check, section 3 |
| Keyboard-complete | Exit check, section 4 |
| Notion and Obsidian import fidelity | Exit check, section 5 |
| Accessibility pass with automated checks | Exit check, section 6 |
| A first-time user builds a literature-review table in under 5 minutes | `docs/user-tests/phase3.md` (not yet run) |

## Other things the gate depends on

- **Legal (roadmap: start by Phase 3, done before the pilot):** trademark search and filing for "Notebarn", terms and privacy policy, an open-source license audit of dependencies. Status: _founder to fill in_.
- **Alpha testers recruited:** ___ of the 10 to 15 planned. Status of the alpha guide: written (`docs/alpha-guide.md`), not yet sent.

## Risks to look at before deciding

Listed in the Phase 3 report (the three largest risks for Phase 4 and Phase 5). Read them with the interview results, because some are cheaper to fix before the next phase starts.
