# Phase 3 user test: first ten minutes

**Status: not yet run.** This is the protocol and the form. It has no results until real testers have taken part. Do not fill it in from guesses.

## What this checks

Prompt 3.8 acceptance: a new user finishes onboarding, imports a BibTeX file, creates a literature review table, and opens a PDF in under 10 minutes without help.

## Who

Two or more people who have **not** used Notebarn and are not on the team: students or researchers. Record their role (for example "second-year PhD student") and nothing that identifies them. Get their agreement before recording the screen or taking notes.

## Setup

- A clean install of the build under test on a computer the tester does not usually use, or a fresh user profile. No account is needed.
- Files on the desktop: `sample-library.bib` (at least 20 entries) and `sample-paper.pdf` (any open-access paper).
- A timer. The tester gets no help and no hints. If they stop and ask, write down what they asked and tell them you cannot help during the test.

## The task (read it aloud once)

> You have just installed this app to manage the reading for your research. Using only the app: get set up, add the papers in `sample-library.bib` to your library, make a literature review table from them, and open the PDF `sample-paper.pdf`.

The clock starts when they finish reading the task and stops when the PDF is open in the reader.

## Record for each tester

| Item | Notes |
|---|---|
| Role and field | |
| Time to finish (mm:ss), or "did not finish" | |
| Welcome screen: which option they chose, and whether they understood it | |
| Where they hesitated for more than 10 seconds (screen and what they were looking for) | |
| Words they used for things (what they called the Library, the Inbox, the table) | |
| Errors or messages they saw, and whether the message told them what to do | |
| Anything they tried that did not work | |
| One thing they liked, in their words | |
| One thing that confused them, in their words | |

## Result

| Tester | Role | Time | Finished without help | Main blocker |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |

The criterion is met when every tester finishes in under 10 minutes without help. If any tester does not, list what blocked them and fix it before calling this done.

## After the test

Copy the "Main blocker" findings into the Phase 3 tracker (3.8-ACC-03) and file an issue for each one that is not fixed in the same branch.
