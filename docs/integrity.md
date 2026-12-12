# Integrity checks

How Notebarn checks that a reference is real and its details are right, in plain words. This page is the text of the rules that `apps/desktop/src-tauri/src/integrity/` runs. If code and this page disagree, that is a bug; tell the founder.

Everything here is free, works with no account, and makes no AI request. A check asks public lookup services, or downloads a public list, only when you press a button or turn an automatic check on.

## What a result means

A result is a **flag with a reason**, never a verdict. Notebarn can say "I could not find this". It cannot say "this is fake". Every result lists the details it compared, the services it asked, the date, and what it could not see.

Every check in this phase carries a **Beta** marker until its precision and recall have been measured on a labelled set of real, altered and invented references (prompt 7.9). The marker comes from one table, `integrity/maturity.rs`; no screen decides it for itself.

| Status | When it is given |
|---|---|
| **Verified** | A record was found, by an identifier or by title and first author, and the details both sides have agree. It means "a record exists and matches", nothing more. |
| **Details differ** | A record was found, but at least one detail disagrees: the year, the authors, the venue, the volume, the pages or the DOI. The panel shows your value and theirs side by side. |
| **Not found** | Every service that applies was switched on, answered, and had nothing near the title. At least two answered (one, if only one applies). For a kind of source these services cover badly, this is the strongest word used: "check it by hand". |
| **Possibly hallucinated** | Nothing matched, every service that applies answered, **and** the source is a kind these services cover well (a journal article, conference paper or preprint in English, with a journal or conference named), **and** one of these holds: the DOI you gave is not registered at doi.org; the DOI belongs to a work with a clearly different title (similarity under 0.45); or nothing near the title was found, the reference names a journal or conference and a year, and its DOI (if any) is not known to be registered. A DOI that is registered but unknown to the services is a gap in their coverage, so it stays "Not found". It is a flag that the source may be invented, never a verdict. It is never given to a book, a thesis, a report, a standard, a web page, a work with no venue, or a title that is not in English. |
| **Could not check** | A service was switched off, offline, over its limit or failed, so "nothing found" would not be true. Nothing is concluded about the reference. This is never turned into "Not found". |

"Not checked yet" is not a status: a reference with no result has simply not been checked.

A "Could not check" result is kept only when there is no earlier result for the reference; a failed second attempt never replaces a good first one.

## How a check runs

For each reference, in this order, stopping as soon as one step settles it (a Verified or a Details differ result):

1. **By identifier.** The DOI goes to Crossref, then OpenAlex. An arXiv id goes to arXiv. A PubMed id goes to PubMed.
2. **Is the DOI registered at all?** Only if both DOI lookups found nothing: `doi.org` is asked whether the DOI exists. The answer feeds the rules above: an unregistered DOI supports "Possibly hallucinated", a registered one prevents it.
3. **By title and first author.** Crossref (the five best candidates), then arXiv for preprints, then PubMed, and OpenAlex **last**, because its searches cost money. A run makes at most 50 paid OpenAlex searches unless you change the cap in the plan dialog.

A record found by title counts as "the record" when its title is at least 0.90 similar and the first author does not disagree, or when it is at least 0.55 similar, the first author agrees and the year does not differ. A record found by an identifier whose title is under 0.45 similar is treated as some other work. Candidates under 0.55 are "not near the title at all". These numbers are provisional (`integrity/thresholds.rs`) and are measured in 7.9.

If the app is offline, the first failed request ends the run for that reference and the rest are not tried.

Answers are kept for 7 days, so checking a reference again within a week asks nobody.

Before a run of more than one reference, a dialog states how many references, which services, about how long, and how much of today's OpenAlex allowance it uses. Nothing is sent until you press "Check". One selected reference is checked at once, without the dialog.

## What the matching compares

Case, accents, punctuation, "&" and "and", a "RETRACTED:" or "RETRACTED ARTICLE:" label in front of a service's title (the retraction itself is reported by the retraction alert, and every other difference is still found), a dropped subtitle, a truncated title (at least five words), initials against full given names, the order of authors for a first-author match, institutional authors, DOI forms (`https://doi.org/`, `doi:`, upper case), journal abbreviations against full names, and a year one off for a preprint against its published version. The table tests are in `integrity/matching.rs` and `integrity/verify.rs`.

Authors and item type are compared but are **never offered for "Accept their value"**: authors live in their own table and a service's author list is the most error-prone field. You edit them by hand.

## Accepting a value, and dismissing a flag

- **Accept their value** changes one field of the reference to what the service says, notes where it came from, and can be undone from the same panel.
- **Dismiss** hides a flag in one click, with or without a reason (I checked it, not in these services, my own source, other). The dismissal is tied to a fingerprint of every compared field. When one of them changes, the flag returns. "Show flag again" undoes it.

## What leaves your computer

One request per step above. A request carries only:

| Service | What is sent |
|---|---|
| Crossref | The DOI, or the title and the first author's surname. Your email only if you entered one in Settings, Online lookups (as `mailto`). |
| OpenAlex | The DOI, or the title and the first author's surname. Your OpenAlex key only if you saved one. **No email.** |
| PubMed (NCBI) | The PubMed id, or the title and the first author's surname. Your email only if you entered one. |
| arXiv | The arXiv id, or the title. |
| doi.org | The DOI. |

Never sent: the abstract, notes, highlights, tags, collections, file names, the PDF, how many references you have, or a user id. There is no shared Notebarn email in any request (see "Privacy decision" below). Logs hold the service, the kind of request, the status and the time in milliseconds, and never a title, DOI, name or email.

Settings, Online lookups lists every host the app can call, what it is used for, what it sends, what controls it, and the date its terms were read. A structure test (`tests/net_hosts_tests.rs`) fails if the code names a host that the list does not.

## Services, terms and limits (read on 2026-12-04)

| Service | Limit used | Source and note |
|---|---|---|
| Crossref | Public: 5 a second for a single lookup and 1 a second for a search, 1 at a time. With an email ("polite"): 10 and 3 a second, 3 at a time. | Crossref access page, last updated 2025-10-16. The limit is per email address, so the app sends no shared one. |
| OpenAlex | A daily allowance in dollars: about 0.10 without a key and 1 with a free key. A lookup by DOI is free; a search uses it. Without a key 10 requests a second, with a key 30; searches are held to 1 a second (our choice). | OpenAlex help pages. They state $1 a day with a free key. A live response on 2026-12-04, with no key, reported `X-RateLimit-Limit-USD: 0.1`, so the keyless allowance is $0.10 (confirmed). It reported a cost of `0.001` dollars for a search (`X-RateLimit-Cost-USD`; `X-RateLimit-Credits-Used` was 10, so one credit is $0.0001) and 0 for a lookup of one work by its DOI. The app reads the dollar header. A filtered list is priced at $0.0001 from the page's example output, which has not been checked live. |
| PubMed (NCBI) | 3 requests a second, 1 at a time. | NCBI policies page. The NCBI guide (NBK25497) could not be read; the figure is from the policies page only (listed under "Not yet verified"). |
| arXiv | One request every 3 seconds, one connection. | arXiv terms of use. |
| doi.org | At most 1 a second. | A guess: no published limit was found. It is labelled as one in `resolvers/limits.rs`. |

Attributions shown in Settings: "Thank you to arXiv for use of its open access interoperability." and the National Library of Medicine notice for PubMed.

## The OpenAlex allowance

The ledger counts today's spend (it resets at midnight UTC), from the dollar cost the service reports in `X-RateLimit-Cost-USD` and from the page's prices where a response carries none. The plan dialog shows the share of the allowance a run is expected to use. When OpenAlex answers that the budget is used up, the run stops asking OpenAlex, finishes with the other services, and says so in plain words: the OpenAlex searches were skipped, and the result for any reference that needed them is "Could not check", not "Not found". With a key saved the allowance is about ten times larger.

## Privacy decision (stricter than the prompt)

The prompt allowed a Notebarn contact email in the user agent. The Crossref limit is per address, so a shared address would share everyone's quota, and a shared address in every request would let a service count Notebarn's users. So: **no shared email anywhere**. The email you enter goes only to Crossref (`mailto`) and PubMed (`email`), and to Unpaywall, which requires one. OpenAlex requests carry no email. The user agent is `Notebarn/<version>`.

## Coverage limits

These services list journal articles, conference papers and preprints well, mostly in English. They list books, theses, reports, standards and web pages unevenly, and works in other languages less well. Older or small-press journals are missing. So "Not found" for such a source says "check it by hand", and the strongest flag is kept for sources the services should know.

## Retraction notices

Prompt 7.2. Notebarn tells you when a paper in your library has a retraction, a correction or an expression of concern listed, or has been reinstated. It uses an open list that you download once and that your computer compares with your library. The code is in `apps/desktop/src-tauri/src/retraction/` and `notifications/`.

### What an alert means, and does not

An alert says that **a list or a service lists a notice for this paper**. It never says why the paper is wrong, and it is not a finding that it is. The words used are "Retraction Watch lists this paper as retracted. Check the notice." Every alert shows the source, the notice's DOI and date when the list has them, and the reasons Retraction Watch lists, as listed. Dismissing an alert is one click with an optional reason. A dismissed alert stays dismissed. If the list or a service later shows a **new** notice for the same paper (a different kind, or a different notice DOI), that one is shown again.

**One retraction is shown once.** OpenAlex ("Check this paper now") says only that a work is retracted, with no notice DOI, date or reasons. Beside a retraction from the Retraction Watch list or from Crossref it is treated as the same notice: no second box and no second notification, and a box already dismissed or seen stays so. A library that already shows two is put right when the app starts (the extra row is kept, marked deleted). A notification already in the bell is left as it is.

| Nature | Shown as | Notification severity |
|---|---|---|
| Retraction | "Retraction notice" | Needs a look (warning) |
| Expression of concern | "Expression of concern" | Information |
| Correction | "Correction notice" | Information |
| Reinstatement | Resolves the earlier retraction or expression-of-concern alert for the same paper; a correction stands. | None |

Every status carries an icon and words, never colour alone. The check carries the Beta marker until 7.9.

### Where the data comes from

| Source | How | When |
|---|---|---|
| **The Retraction Watch list**, published by Crossref in the public repository `gitlab.com/crossref/retraction-watch-data` | One CSV file (`retraction_watch.csv`, about 65 MB on 2026-12-04, 68,607,254 bytes), downloaded to a temporary file, read into `<library>/index/retractions.sqlite` and matched on this computer. | Only when you press "Download the retraction list", or on the schedule you turned on. |
| **Crossref `updated-by`** and **OpenAlex `is_retracted`** | "Check this paper now" on one reference. | Only when you press it. It sends that one paper's DOI. A library-wide live check is not built, because it would send every DOI. |

The list is read with the `csv` crate. The raw address and size were checked on 2026-12-04: HTTP 200, `Content-Length: 68607254`, an `ETag` and no `Last-Modified`. A refresh sends `If-None-Match` when an `ETag` is stored, and keeps the old list if the new file fails any check. The new file replaces the old one only when its header row has the columns the matcher needs and it has at least 10,000 usable rows (the real list has tens of thousands). The list is not a file in the main database: it is derived, can be rebuilt by downloading again, and holds no data of yours (see `docs/db-schema.md`).

The licence: none is stated (see `THIRD_PARTY_NOTICES.md`). The repository has no licence file and the README says only that Crossref has made the data "publicly available". Notebarn therefore never bundles or passes on the file; each person downloads it. This is still to be confirmed by a lawyer (F-11).

### Caveats the sources state, and how the matcher treats them

- Crossref and the README say expressions of concern and corrections "are not as comprehensive" as retractions. A missing correction means nothing.
- A DOI may be blank, `unavailable` or `Unavailable`, and a PubMed id blank or `0`. These values **never** match. Notebarn matches a reference by its DOI (case, `https://doi.org/` and `doi:` forms ignored), then by its PubMed id. It **never matches by title**, because a title lookalike is not the same paper.
- `RetractionNature` is Retraction, Correction, Expression of concern or Reinstatement. Lists inside a field are separated by semicolons.
- The first run over a library makes an alert for every match. Later runs make only the new ones: one alert for each (reference, kind, notice DOI), however often the list is compared.

On the test list `tests/fixtures/retraction/retraction_watch_sample.csv` (hand-built in the real format, with real-style rows): 26 of 26 library papers whose DOI is listed are matched, 0 of 30 control papers are, and 0 of 2 papers with a title like a listed paper's are. (`tests/retraction_tests.rs`.)

### The schedule

Settings, Online lookups, "Check for retractions while Notebarn is open": **Off** by default, or Daily, or Weekly. The first time you finish a reference check or download the list, a dialog offers it once. Declining is remembered. When on:

- It runs only while the app is open. It checks once per interval, and after a start at most once, five minutes later, when the last check is older than the interval, so it never slows the start-up.
- Each check refreshes the list (a conditional request) and compares it with the library. Nothing about the library is in the request.
- It does nothing when you used "Pause background work", when the computer is offline, or when no list was ever downloaded.
- After a failure it waits six hours before it asks again.
- Settings shows the last check and the next one. With the schedule off the timer makes no request at all; a test advances the clock by a week and counts none.

There is no server and no email digest: Notebarn cannot tell you anything while it is closed.

### The notification centre

The bell in the top bar is a button whose name includes the number of unread notifications. It is not a live region, so nothing is announced while you work. The panel lists notifications newest first with kind, title, text and time, "Mark read" or "Mark unread", "Dismiss", and links: "Open reference", and "Open page, at the citation" for every page that cites the paper. A run that finds notices makes one notification per paper, or one for the whole run ("12 papers in your library have retraction notices") when there are more than five, and the same notice never makes a second. A system notification is shown only if you turn it on in Settings (off by default).

Where else it shows: a warning with an icon and the words "Retraction notice" on each citation of the paper in your pages (the hover card names the notice), a banner on the reference's detail panel, and the Library's "Retraction notice" column.

### What leaves your computer

| When | What is sent |
|---|---|
| "Download the retraction list", a refresh, a scheduled check | A plain `GET` of one public file at `gitlab.com`, with `If-None-Match` after the first. Pressing "Download" first sends a `HEAD` for the size. Nothing about your library: no DOI, title, name or count. A test reads what a request carries and finds no DOI. |
| "Check this paper now" | That paper's DOI, to Crossref and OpenAlex, as in the table above. |

## Source notes

A **source note** is a short fact about where a reference was published, with what it is based on and from when. It is shown in a "Source notes" section of the reference panel (marked Beta), and the Library has a "Source notes" column and a "Has source notes" filter. Free, no account, no AI. A note is something to check, never a judgement of a paper or a journal.

| Note | What it means | What it does not mean |
|---|---|---|
| "Appears on a list you imported: <name>, <date>" | The journal's ISSN, or its exact name when the reference has no ISSN, is on a list you gave Notebarn. It always carries "Lists are someone's opinion and can be wrong. Check the journal yourself." | That the list is right, current or fair. Notebarn does not check your list. |
| "Listed in DOAJ (journal list of <date>)" | The journal is in the DOAJ list you downloaded. Plain information. | Praise, or a statement about this paper. |
| "This is a preprint (<server>)" | Its DOI has a preprint server's prefix, Crossref lists it as posted content, its type is Preprint, or it has an arXiv id and no journal. | That it was never published or reviewed later. |
| "A published version may exist: <DOI>" | Crossref (`relation.is-preprint-of`), arXiv (`doi`, `journal_ref`) or OpenAlex (a published location) names one. | That it is the same text. Check it. Not finding one does not mean there is none. |
| "Another item looks like the same work" | The duplicate detector found a second item in your library. | That one of them should be removed. |

**Absence says nothing.** A journal that is not in DOAJ, or on no list, gets no note: most good subscription journals are not in DOAJ.

**Nothing changes by itself.** "Add to library", "These are the same work" (a `preprint-of` link, with "Remove the link") and merging in Duplicates (with undo) each need a click.

**Dismissing** takes one click and has an undo; a reason is optional. A dismissed note stays hidden while the data it is about is the same: for a list note the journal, the ISSN and the list's date, so a newer copy of a list shows its note again. Removing or replacing a list removes its notes, not your dismissals.

### Matching a journal to a list

By ISSN (check digit validated). Only when the reference has no ISSN, by the exact journal name after case, accents, punctuation, "&" and a leading "The" are set aside, and the note then says "Weak: matched by name only". Never by a similar name. So a list that holds names only can match only references that have no ISSN; the settings page says this for such a list.

ISSNs come from Crossref and OpenAlex when a reference is added by identifier or checked (only from a record whose journal is the reference's journal), and from the `ISSN` that a Zotero import keeps. Nothing is fetched in bulk for them, and an ISSN a reference already has is never replaced. An RIS import's `SN` field is still stored as an ISBN and is not used.

### Preprint DOI prefixes (checked on 2026-12-08)

| Prefix | Server | Part after the slash | Checked against |
|---|---|---|---|
| `10.48550` | arXiv | any | DataCite REST API, an arXiv record of resource type Preprint |
| `10.1101`, `10.64898` | bioRxiv or medRxiv | must start with a digit | Crossref REST API, `posted-content` records under the prefix |
| `10.21203` | Research Square | `rs.` | the same |
| `10.2139` | SSRN | `ssrn.` | the same |
| `10.20944` | Preprints.org | `preprints` | the same |
| `10.26434` | ChemRxiv | `chemrxiv` | the same |
| `10.31234` | PsyArXiv | any | the same |
| `10.31219` | OSF Preprints | any | the same |
| `10.31235` | SocArXiv | any | the same |
| `10.36227` | TechRxiv | `techrxiv` | the same |
| `10.22541` | Authorea | any | the same |

`10.1101` is shared with Cold Spring Harbor's journals (`10.1101/gr.229102` is a Genome Research article), which is why a digit is required.

### Lists and licences

- **Notebarn bundles no list of journals.** A test fails if a file under `apps/desktop/src-tauri` (test material aside) holds one. No licence was found for the archive of Beall's list, Predatory Journals or the Retraction Watch Hijacked Journal Checker (read on 2026-12-04), so none of them is included or fetched.
- **DOAJ journal list:** journal metadata, including the CSV, is CC0 (DOAJ terms, version 1.6 of 2025-12-08, read on 2026-12-08). The terms also say the DOAJ name, acronym and look may not be reproduced without written permission; Notebarn uses the name only to say where the data came from and uses no logo. Downloaded only when you press the button; the size is shown first. Attribution in the app: "Journal list: DOAJ, CC0".
- **Your own list:** kept as you give it, with the name, optional source address and date you enter.

### What leaves your computer

| When | What is sent |
|---|---|
| Opening a reference, opening the Library, importing a list | Nothing. Matching happens on your computer, and works offline once a list is there. |
| "Download the DOAJ journal list" | A request for the first byte of the file (for the size), then the file itself, to `doaj.org`, which redirects to `doaj-live-journal-csv.s3.amazonaws.com`. No other redirect is followed. Nothing about your library. |
| "Look for a published version" | The preprint's arXiv id or DOI, to at most three services in turn: arXiv, Crossref, OpenAlex. It stops at the first that names a published version, and honours each service's switch. |
| "Add to library" | The published DOI, as when you add any item by identifier. |
| "Check references" | As before; a preprint's answers are also read for a published version, with no extra request. |

## Check before submitting

"Check before submitting", in a page's settings, runs seven checks on a document: the open page, and its sub-pages when "Include sub-pages" is ticked. Marked Beta. Free, no account, no AI. Six checks and the reading of results work offline; only "Check DOIs and links" uses the internet, and only when you press it and confirm what it lists.

"Check references" in the manuscript view opens the same panel with "Include sub-pages" ticked, so the whole manuscript is checked. A quotation block that names its source counts as a citation of it, and a citation of a reference that was merged into another counts as a citation of the one that was kept.

The checks are pure code in `packages/citations/src/checklist/`. They read the page documents (the open page as it is on screen, other pages as saved), not the `link` table, which keeps only the first sentence per cited source.

Every item says what was found, shows the sentence or title, says why it matters, and has "Go to it" and "Dismiss". A dismissal is kept in `integrity_dismissal` (`check_kind` `checklist`, against the page) with a fingerprint of the text or identifiers, so the item comes back if they change. "Copy as a list" copies the open items as Markdown.

### What each check does, and its limits

| Check | What it lists | Limits |
|---|---|---|
| Missing citations | Citation chips whose source is deleted; text that looks like a typed citation ("maybe"); placeholders such as `[citation needed]`, `[cite]`, `TODO cite` | Patterns are in `typedCitations.ts`. Left alone: "Smith (2020)" in running text; author and year with no comma unless "et al." or two authors; an organisation written out in full; a number in brackets at the start of a block (taken as a hand-written list) or stuck to a word (`x[3]`); anything in code or in a quoted highlight. A number in brackets that is not a citation, such as the interval `[1, 5]`, is flagged |
| Unused references | Items of the collection chosen as "This document's reading list" (with its sub-collections) that no chip cites | Skipped until a list is chosen. It never guesses one from the library. Typed citations do not count as citing |
| Duplicate entries | Cited works, and works on the reading list, that look like one work saved twice | The rules of the Duplicates screen: the same DOI or another identifier is stated, a near title with a matching author or year is "maybe". A pair you marked as not duplicates there is not listed |
| Retracted, altered or not found | Cited works with a retraction notice on record, details that differ from the lookup service's, or that no service found | It reads what is already stored and asks nobody. Notices come from the retraction list or "Check this paper now"; the other two from "Check references" in the Library. A work not looked up, or edited since, is counted as not judged. A flag you dismissed there is not repeated. Corrections and expressions of concern are not listed |
| Inconsistent styles | Typed author-year and numbered citations together; typed citations beside chips; one journal written several ways; dates written several ways; a bibliography fixed to another style | Journal matching compares words and abbreviations, so it says "maybe". A year alone is not a different date form. The bibliography shows only the year today. Chips and bibliography share one global style, so the last case is a guard for later |
| Missing fields for the style | Fields the current style needs that a cited reference lacks | The table is `requiredFields.ts`, for APA, IEEE, Chicago and Nature and eight item types; other types are counted as not checked. It was written from knowledge of the manuals: **their text was not re-read** (2026-12-09), because the public pages were empty to an automatic reader or behind a login page. On 2026-12-09 it was compared with library guides that quote the manuals, which agree on the main fields; that is second-hand. Looser than the table says: APA allows "n.d." and a title in place of an author, and an IEEE or Nature journal that numbers articles has no page range, so those can be listed when they are fine. Phase 8 replaces it with CSL |
| Dead DOIs and links | DOIs of cited references that doi.org does not know; with the box ticked, web addresses that are not found or lead elsewhere | A site that refuses (401, 403, 429, 451) is "refused", not dead. No clear answer, including no connection, is "Could not check". A server that answers 200 for a missing page is not caught |

### How the link check asks

- **A plan first:** how many DOIs, how many web addresses and sites, how many are remembered, left out or switched off.
- **DOIs:** `GET https://doi.org/api/handles/<doi>`, at most one a second. Response code 1 (or 200, a handle with no values) is registered, 100 is not registered. (The prompt had these codes the other way round; the recorded answers are in `tests/fixtures/integrity/`.)
- **Web addresses,** only with "Also check web addresses" ticked (the box starts unticked each time): one `HEAD`, or once a `GET` if `HEAD` is refused (403, 405, 501), no cookies, no referrer, no email, a 10-second timeout, at most one request a second to a host, up to five redirects. The body is not read. A move from `http` to `https` or an added slash is not reported.
- **Never asked:** addresses on your own computer or local network (including a redirect to one), and anything that is not `http` or `https`. A web address written as numbers is refused before it is asked. A name is looked up by the app, which drops every address on this computer or network, so a name that points inside (`localtest.me`-style names, or one that changes its answer) is never connected to and shows "Could not check".
- **Remembered** in `link_check` for 7 days. A result that could not be had is asked again next time. That includes doi.org being unreachable, at its limit or refusing: none of these says anything about the DOI, so none is shown as "refused". After three DOIs in a row that cannot get an answer from doi.org, the rest are marked "Could not check" without trying.
- **Switches:** doi.org and Web addresses each have one in Settings, Online lookups.

### What leaves your computer

| When | What is sent |
|---|---|
| Opening the checklist, running it again, dismissing, "Go to it" | Nothing |
| "Check DOIs and links", before confirming | Nothing: the plan is counted on your computer |
| "Start the check" | Each listed DOI to `doi.org` |
| The same with "Also check web addresses" | Also one request to each listed address, at its own site. Where you publish a draft, that site can see your address was asked from your computer |

## Discovery (Phase 7, prompt 7.5)

For a paper with a DOI, the **Explore** tab of its panel lists what it cites, what cites it and what is related, from OpenAlex, and marks which of those works are already in the library. It is free, needs no account and uses no AI.

### What is asked, and what it costs

Nothing is asked until the person has read what will be sent and pressed the button. Then:

| Action | Requests | What is sent |
|---|---|---|
| Open a paper's Explore tab (first list) | Up to 7: one free lookup of the paper by DOI (`select=id,referenced_works,related_works`), up to 4 lists of at most 100 referenced works each, one list of related works, one page of citing works (`filter=cites:`, 25 a page) | The paper's DOI, then OpenAlex ids |
| "Show more" in Cited by | One page of 25 | The paper's OpenAlex id and the page number |
| Expand a work in the graph | Up to 6 | The work's OpenAlex id |
| Find related to these (up to 30 papers) | Up to 6 for each paper | The papers' DOIs, then OpenAlex ids |
| Missing from my library | One request for each 100 papers with a DOI (`filter=doi:a|b|c`, `select=id,doi,referenced_works`), plus up to 2 lists for the details of the works found | The papers' DOIs in lists of up to 100, then OpenAlex ids |

A lookup of one work is free. A filtered list costs $0.0001 of the day's allowance, so one paper's whole Explore tab is at most about 0.6 % of the keyless allowance of $0.10, and the plan line says so before anything is sent. A 300-paper library is 3 requests for the papers plus 2 for the details, 5 in all. Never sent: titles, abstracts, notes, highlights, file names, tags, collections, or your email. Your OpenAlex key is sent only if you saved one.

Every request goes through the same limiter and ledger as the checks of 7.1 (see "The OpenAlex allowance"). When OpenAlex says the allowance is used up the run stops, nothing is retried in a loop, the saved lists stay on screen, and the message says when it resets.

### The saved copy

Every answer is saved in `metadata_cache` (provider `openalex`, an identifier type for each kind of call, seven days) and shown with its date. Offline, or after the allowance is used up, the saved copy is shown even when older than seven days, and says so. "Refresh" asks again. Nothing else is saved, and no migration was needed.

### Matching works to the library

A listed work is "In your library" when its DOI matches a paper's, else when its OpenAlex id matches the id saved on a paper that came from Explore, else when its whole normalised title matches a title of at least 12 characters. A title that only looks alike does not match; there is a test for it. The mark is an icon and words, never colour alone.

### Adding a work

"Add to library" adds a reference and, when it came from a paper's Cites or Cited by list, writes a `cites` or `cited-by` row in `reference_relation` between the new reference and that paper. It never changes the paper it came from or any existing reference (tested). A work already held is not added twice.

### Find related to these, and Missing from my library

"Find related to these" fetches the references and citing works of up to 30 papers and ranks every other work by how many of them it is linked to ("Linked to 4 of your 7 papers"). Works already in the library, and works the person dismissed (`integrity_dismissal`, check kind `discovery_candidate`, with Undo), are left out. The top 50 are listed.

"Missing from my library" runs as a background job over the whole library or one collection. It lists works cited by at least 2 of the person's papers (the threshold is saved with the result) that the library lacks, most cited first, up to 200. It stops when the allowance is used up, says when it resets, and on "Resume" asks only for the groups it had not finished, because finished groups are in the saved copy. The result is saved with its date.

### The graph, and how it reuses the workspace graph

`components/graph/GraphCanvas` takes any list of `GraphNode` (id, a type, a label, a group and a degree) and `GraphEdge` (source, target, a type), so no separate canvas was written. A small adapter (`toGraph` in `components/discovery/NeighbourhoodGraph.tsx`) turns works into nodes of type `discovery_seed`, `discovery_held` or `discovery_work`, and citations into edges of type `citation`. The canvas colours nodes by type, so it was given what the prompt asks for: a **diamond with a thick outline** for the paper the graph started from, a **square with a thick outline** for a paper of the library and a **circle** for any other work, with a legend in words. The same works are listed under the graph with the same actions (Add to library, Open DOI, Expand, Follow author), so the keyboard and a screen reader never need the canvas. With `prefers-reduced-motion` the layout is worked out at once and drawn without animation.

The graph shows at most 200 new works for each expansion and 1,000 in all. In the browser benchmark (`e2e/explore-graph-perf.spec.ts`) a 1,000-node graph holds 59.9 fps while panning and zooming for 5 seconds (95th percentile frame 16.8 ms).

Expanding a work is a button, not a click on the canvas, so that the cost is shown first.

## Follows and the feed (Phase 7, prompt 7.6)

A person can follow an author, a topic, the papers that cite a paper, or an online search, and read what new papers they found in the **Feed**. It is free, needs no account and uses no AI.

### What a check sends, and when

A check is one request for each follow: the first page (25 results) of works, sorted newest first, with `from_publication_date` set to the day of the last good check (or 12 months back the first time) and one more filter that says what is followed:

| Follow | What is sent |
|---|---|
| Author | `authorships.author.id:` and the author's OpenAlex id |
| Topic | `topics.id:` and the topic's OpenAlex id |
| Papers that cite a paper | `cites:` and the paper's OpenAlex id |
| Search | The search words, any years and type the person set, and the date. This is a search request ($0.001 a day for each search follow) |

`from_created_date` is not used: OpenAlex's own help says it needs a paid key. A work already in the feed for that follow, or already in the library, is not added; at most 20 new works are added for each follow in each check. The first check of a new follow is shown as a baseline ("Found 12 papers from the last year for ...").

Checks run only while Notebarn is open, only for follows that are on, and only if **"Check my follows while Notebarn is open"** is on in Settings, Online lookups. It is off until the person turns it on, and the first follow dialog offers it once. Each follow is checked at most once for each interval (24 hours, and the interval cannot be shorter), with a fixed offset of up to two hours for each follow so that many follows do not ask at once. The timer looks at the clock once a minute, waits five minutes after the app starts, makes no request with the switch off however long the app stays open (tested for a week on a fake clock), and respects "Pause background work".

When OpenAlex says the allowance is used up the run stops, the follows that were not asked wait, nothing is retried, and the next day the checks go on. A check that fails (offline, slow down) waits six hours for that follow. Offline, the app asks nothing and the feed is still readable.

"Check now" for one follow or all is a person's action: it runs whatever the switch and the schedule say.

### No email digest, and why

The Feed, each follow dialog and Settings say: "Notebarn checks your follows only while it is open and sends no email. An email digest would need a copy of what you follow on a server, and Notebarn keeps none." An email digest was cut for the open-source version for that reason.

### The notification

One notification for each run that found something ("3 new papers from 2 follows"), through the notification centre of 7.2, keyed by the run so a repeat never makes a second. A system notification is shown only if the person turned that on.

### Keeping follows across computers

Follows are saved in the library database and so in its backups. "Export follows" saves a small JSON file (`notebarn-follows`, version 1: kind, name, OpenAlex id or search words, years and type, whether on, interval). "Import follows" reads one (at most 1 MB and 500 follows), adds what is not followed yet and says how many it added, how many were already followed and how many it could not read. The feed itself is not exported.

### Deleting a follow

Deleting asks first. It removes the feed items that are new, seen or dismissed and keeps the ones saved for later, which then show "A follow you deleted" as their source.

## The evaluation set

`pnpm eval` runs a small labelled set against the checks that ship, offline, and fails if a figure is below its documented floor. The set, the floors and how to add a case are in `tests/eval/README.md`.

| Check | Rows | What is measured |
|---|---|---|
| Reference check | 89: 35 real (5 outside the services' coverage), 30 altered, 24 invented | Share of real rows Verified, false-flag rate, share of altered and invented rows flagged, precision of the flag, invented rows wrongly Verified, out-of-coverage rows called Possibly hallucinated |
| Retraction flags | 28 retracted or with an expression of concern, 6 written another way, 15 lookalike DOIs, 25 controls | Precision and recall of the match |
| Source notes | 43 preprint cases, 36 journal-list cases | Precision and recall |

Results on 2026-12-10 (recorded answers of that day), each with its Wilson 95 % interval and count:

| Figure | Result | Floor |
|---|---|---|
| Real papers given Verified | 0.97 (0.83 to 0.99), 29 of 30 | at least 0.80 |
| Real papers wrongly flagged | 0.03 (0.01 to 0.17), 1 of 30 | at most 0.10 |
| Altered papers flagged | 0.97 (0.83 to 0.99), 29 of 30 | at least 0.80 |
| Invented papers flagged | 1.00 (0.86 to 1.00), 24 of 24 | at least 0.90 |
| Invented papers given Verified | 0 of 24 | 0 |
| Precision of the flag | 0.98 (0.90 to 1.00), 53 of 54 | at least 0.90 |
| Out-of-coverage papers called Possibly hallucinated | 0 of 5 | 0 |
| Retraction match: precision, recall | 1.00 (0.90 to 1.00), 34 of 34 each | at least 0.95 |
| Lookalike DOIs matched | 0 of 15 | 0 |
| Preprint recognised: precision, recall | 1.00 (0.84 to 1.00), 20 of 20 each | at least 0.95 |
| Journal list matched: precision, recall | 1.00 (0.86 to 1.00), 23 of 23 each | at least 0.95 |

The two rows the reference check got wrong are worth reading:

- **A real paper flagged "year differs"** (the RefSeq article of 2015). The row's year was read from Crossref's `issued` date and the record the check compared it with gave another year, which is the online and print date difference. It is a real behaviour of the check with dates that differ between services, not a bad label.
- **An altered paper given Verified.** The title of a 2015 *Science* paper with its last word replaced ("prospects" by "Frameworks") and no DOI was found at Crossref and judged the same. It is the only altered row missed, and it shows that a one-word change at the end of a long title is the hardest alteration for the title comparison.

What this does not show:

- **Every label was made by an agent from public records; the founder has spot-checked 15 of the 89 citation rows (2026-12-10), and no person has reviewed the rest.** The figures say how often the check agrees with those labels.
- The set is small, so the intervals are wide and no check loses its Beta marker because of it.
- There is no held-out split. The floors were written before the first run and are not changed to fit a result, but the matching code was tuned earlier on other fixtures.
- The retraction rows test the matching, not how complete any retraction list is. The journal rows test the matching of names and ISSNs, not any journal's quality.
- The passage-support check and systematic review are not built, so they are not measured (see `docs/contributing-ideas-phase7.md`).

## Not yet verified

- The 7.1 responses in `tests/fixtures/integrity/` are shaped like the services' documented answers and written by hand. They are not recordings of live calls (the three preprint examples added by 7.3 are). Live runs of 5 and of 30 references were made from `tests/integrity_live.rs`, not from the app; the figures are in `docs/phase-7-tracker.md`.
- The price of a filtered OpenAlex list ($0.0001) and the keyed allowance ($1) are from OpenAlex's help pages, not from a live response with a key.
- arXiv over `https` has not been checked live.
- The NCBI guide (NBK25497) could not be read, so the NCBI limit rests on its policies page alone.
- A network capture of an idle app with every switch off showing no request is owed by the founder. This includes the retraction schedule being off.
- The Retraction Watch licence is not stated, so it is not a licence. A lawyer should confirm the download-by-the-person approach (F-11).
- The sample list in `tests/fixtures/retraction/` is hand-built in the real format. The real list is read once by `tests/retraction_live.rs`, on demand, and the counts are in the tracker.
- A real-app run of the schedule with a short development interval and an edited list is owed. A development build reads `NOTEBARN_DEV_RETRACTION_MINUTES` (2 to 60) in place of the interval, and `scripts/dev/add_test_retraction.py` adds a test row to the list of a throwaway library; the steps are in "Try it yourself (Stage B)" in the prompts file.
- Source notes in the real app (download DOAJ, import a list, look up a preprint, link and undo) are owed by the founder. The download and three lookups ran live from a test (`tests/source_hints_live.rs`, 2026-12-08).
- The checklist on a real draft in the real app, including "Go to it" and the link check from the panel, is owed by the founder. The link check ran live from a test (`tests/checklist_live.rs`, 2026-12-09, four requests).
- The required-fields table has not been compared with the text of any style manual.
- The founder used discovery in the real app against OpenAlex on Windows (2026-12-10, a three-paper library) and reported that it worked. A 30-paper "Missing from my library" with the request count and cost read from Settings is still owed. The Rust tests use recorded fixtures with made-up ids and DOIs; they prove the calls, the matching, the batching and the limits, not the live answers.
- The founder checked a follow live in the real app (2026-12-10). Reading the feed the next day is still owed.
- `related_works` and the `cites:` filter were read in OpenAlex's help on 2026-12-10, not tested live with a key.
- The evaluation set (`tests/eval`) has had only a 15-row spot check by a person and has no held-out split, and the recorded answers are from 2026-12-10; the services change.
