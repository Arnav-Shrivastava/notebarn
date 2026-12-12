# Writing the tour and the guide

The first-run tour, the in-app help and the website guide are written once, in one package:
`packages/guide-content`. The app reads it and shows it in the Help panel. The website guide is
built from the same files, so the two cannot drift apart.

Everything a person reads goes through the same catalogue as the rest of the app, so it can be
translated (see `docs/translating.md`). Write in plain words, in sentence case, and say what a
button does. Do not copy another product's wording.

## Where things live

| File | What it holds |
|---|---|
| `packages/guide-content/src/messages.ts` | Every word of the tour cards, the sample paper and page, and the small labels. One key each. It spreads in `articleMessages.ts` |
| `packages/guide-content/src/articleMessages.ts` | Every word of the guide articles and the three worked examples |
| `packages/guide-content/src/tourSteps.ts` | The order of the steps, what each one points at and what it waits for |
| `packages/guide-content/src/signals.ts` | The list of things the tour can notice a person doing |
| `packages/guide-content/src/articles.ts` | The guide: articles (each in a group), their sections, paragraphs and numbered steps, in order |
| `packages/guide-content/src/example.ts` | The example data: the sample workspace name, paper, highlight, page |
| `packages/guide-content/src/progress.ts` | When the tour is offered, paused, resumed or finished (no screens, so easy to test) |
| `packages/guide-content/src/images.json` | The guide pictures: name, article and section (and `also` for other places), alt text, caption, numbered markers, and `target` (`web` for the few that must not use the real app) |
| `apps/desktop/src/lib/tour/signals.ts` | Turns finished database calls into signals |
| `apps/desktop/src/lib/tour/sampleTour.ts` | What "Show me" does for each step, always in the sample workspace |
| `apps/desktop/src/components/tour/` | The cards and the coach mark |

`apps/desktop/src/locales/en.ts` spreads in `guideMessages` from the package, so the keys appear
in the app's catalogue and in the pseudo-language (`en-XA`) check with no extra work.

## Change the words of a step

Edit the text in `messages.ts`. Keep each step to a title and two or three plain sentences. Run
`pnpm check:strings` and the package tests.

## Add a step

1. **Words.** Add the keys in `messages.ts`: `guide.tour.<id>.title`, `.s1` to `.s3`, `.try`,
   `.show` and one `.goal` for each thing the person should do. The test in `content.test.ts`
   fails if a key a step uses is missing.
2. **Step.** Add an entry to `TOUR_STEPS` in `tourSteps.ts`, in the place it should appear:
   - `screen`: where the app takes the person (`TourScreen`).
   - `sentences`: the keys, or `{ off, on }` when a sentence differs with online lookups.
   - `goals`: each has a `signal`, a label key and a `target`. Give a `fallback` target for a
     control that is not on screen yet, such as one inside Settings.
3. **Target.** If the step points at a control that has no name yet, add the name to
   `TOUR_TARGETS` and put `data-tour="<name>"` on the control. A browser test opens every step
   and fails if a target cannot be found. The card must never cover the control it describes; the
   layout test checks that at four window sizes.
4. **Signal.** If no existing signal says "the person did this", add one to `TOUR_SIGNALS`, then
   raise it from the place it happens: in `signalFromCall` for a database call, or with
   `emitTourSignal` from the screen that showed it. A signal only counts while the tour is on a
   step that wants it, so ordinary use is never recorded.
5. **Show me.** Add a case to `showMe` in `sampleTour.ts`. It must write only through the
   guarded writes there, which refuse any workspace that is not the tour's own.
6. **Tests.** Add the step to `apps/desktop/e2e/tour.spec.ts` (doing it by hand is detected, and
   Show me completes it). `tour-isolation.spec.ts` and `tour-quality.spec.ts` already walk every
   step, so keyboard-only use, the network check and the accessibility audit cover it too.
7. **Guide.** If the step teaches something the guide does not say, add or change an article in
   `articles.ts` and its keys in `messages.ts`.

## Rules the tour keeps

- It runs only in the labelled sample workspace. It never writes to a person's own library.
- It makes no network request. Progress is saved in local settings only. When "Show me" for
  the check step would ask public services, it opens the Check dialog instead and nothing is
  sent until the person presses Check.
- Skip works at once, with one click or Esc, and never blocks anything. "Remind me later" asks
  once more on the next launch and no more.
- It is usable by keyboard alone, with visible focus, spoken updates for a screen reader and
  reduced motion respected.

## The guide articles

Each article is `article(id, group, sections)` in `articles.ts`; the groups (`start`, `use`,
`examples`, `reference`) are the headings of the contents list on the website. A section is
`section(articleId, sectionId, paragraphs, steps)`: its keys are
`guide.article.<article>.<section>.heading`, `.p1` to `.pN` and, for numbered steps, `.s1` to `.sN`.
The Help window and the website both show them. The three worked examples
(`example_zotero`, `example_review`, `example_recover`) have one section per step, headed
`Step N: ...`, and each step has a picture (see below). Rules the tests keep:

- Every key is used and every used key exists.
- Any word the app shows must be the app's own word: a reviewer ticks each page in
  `docs/guide-review.md`.
- The words "signed", "verified" and "trusted" appear only to say releases are not code-signed. The
  checking article may use "Verified" as the name of a status, and says what it does not mean.
- Nothing about money, and nothing that needs an account (`pnpm check:no-paid` and `pnpm check:site` fail on it).

## The website guide

`pnpm build:site` builds one page per article from these same files (see `docs/deploy-site.md`),
puts each picture of `images.json` into the section it names (`article` and `section`, and every
place in `also`), and writes the search index. A change to a paragraph changes the app and the
site together. `guideToMarkdownFiles(text)` in `markdown.ts` still gives one Markdown file per
article.

## Guide pictures

The pictures are made by `pnpm guide:screenshots`; see `docs/guide-screenshots.md`. A picture is
placed with `"article"` and `"section"`. To show it in another article too, add
`"also": [{ "article": "...", "section": "..." }]`. After a picture changes, run
`pnpm build:site-images` and `pnpm build:site` to make the small files the website serves.
