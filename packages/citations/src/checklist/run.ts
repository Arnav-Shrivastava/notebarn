// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The pre-submission checks. Everything here works on data already on the computer: the page
 * documents, the cited references, the chosen reading list and the link results of an earlier run.
 * Nothing here reads a file, a database or the network.
 */

import type { CitationSource, CitationStyleId } from '../formatter';
import { missingFields, type RequiredFieldId, requiredFields } from '../requiredFields';
import {
  type BlockLocation,
  type CheckDocNode,
  type ChipFound,
  type LinkFound,
  readPageContent,
  type TypedFound,
} from './document';
import { type DateForm, dateForm, journalForms } from './forms';

export const CHECK_IDS = [
  'missing_citations',
  'unused_references',
  'duplicate_entries',
  'reference_status',
  'inconsistent_styles',
  'missing_fields',
  'dead_links',
] as const;

export type CheckId = (typeof CHECK_IDS)[number];

export type ItemCode =
  | 'source_gone'
  | 'typed_citation'
  | 'placeholder'
  | 'unused_reference'
  | 'duplicate_entry'
  | 'possible_duplicate'
  | 'status_retracted'
  | 'status_altered'
  | 'status_not_found'
  | 'mixed_typed_styles'
  | 'typed_and_chips'
  | 'journal_forms'
  | 'date_forms'
  | 'bibliography_style'
  | 'missing_fields'
  | 'link_not_found'
  | 'link_moved'
  | 'link_blocked'
  | 'link_error';

export interface ChecklistItem {
  check: CheckId;
  code: ItemCode;
  /** The page a dismissal belongs to: where the item is, or the document's first page. */
  pageId: string;
  /** Where to jump, for an item that is in the text. */
  location: BlockLocation | null;
  /** The reference to open, for an item about one. */
  referenceId: string | null;
  /** The sentence, or the title of the reference, or the address. */
  text: string;
  /** Short details the wording uses, such as the typed text or the other spellings. */
  detail: string[];
  fields: RequiredFieldId[];
  /** What the item is about. A dismissed item stays hidden while this is the same. */
  identity: string[];
}

export interface ChecklistPage {
  pageId: string;
  doc: CheckDocNode;
}

/** What the last verification of a reference says about it. */
export type CheckState = 'verified' | 'altered' | 'not_found' | 'accepted' | 'unchecked';

export interface ChecklistReference {
  source: CitationSource;
  /** The date exactly as it is stored. */
  date: string | null;
  /** The reference this id stands for now: another one when it was merged into it. */
  workId: string;
  checkState: CheckState;
  /** A retraction notice is open for it. */
  retracted: boolean;
}

/** References that look like one work saved twice, by work id. */
export interface DuplicateReferences {
  ids: string[];
  reason: string;
  /** They share an identifier, such as a DOI. */
  certain: boolean;
}

export type LinkKind = 'doi' | 'web';
export type LinkStatus = 'ok' | 'redirect' | 'not_found' | 'blocked' | 'error';

export interface LinkResult {
  /** The DOI or address as it was asked about. */
  target: string;
  kind: LinkKind;
  status: LinkStatus;
  httpStatus: number | null;
  finalUrl: string | null;
}

export interface LinkTarget {
  kind: LinkKind;
  value: string;
  referenceId: string | null;
  pageId: string;
  location: BlockLocation | null;
  text: string;
}

export interface ChecklistInput {
  style: CitationStyleId;
  /** The document: the open page first, then any sub-pages. */
  pages: ChecklistPage[];
  /** The cited references that are still in the library, by the id the document cites. */
  references: ReadonlyMap<string, ChecklistReference>;
  /** Likely duplicates among the cited works and the reading list. */
  duplicates: DuplicateReferences[];
  /** The collection chosen as the reading list, or why there is none. */
  readingList:
    | { state: 'chosen'; references: Array<{ id: string; title: string }> }
    | { state: 'none' }
    | { state: 'gone' };
  linkResults: LinkResult[];
}

export type SkipReason = 'no_reading_list' | 'reading_list_gone' | 'links_not_run';

export interface CheckResult {
  check: CheckId;
  items: ChecklistItem[];
  skipped: SkipReason | null;
}

export interface ChecklistReport {
  style: CitationStyleId;
  checks: CheckResult[];
  /** Citation chips in the document. */
  citations: number;
  /** Different references they cite that are in the library. */
  references: number;
  /** Cited references of a type the field rules do not cover. */
  uncheckedTypes: number;
  /** Cited works with no verification result to go by. */
  unverified: number;
  /** DOIs and addresses with no result yet. */
  unchecked: { dois: number; addresses: number };
}

interface Reading {
  pageIds: string[];
  chips: ChipFound[];
  typed: TypedFound[];
  links: Array<LinkFound & { pageId: string }>;
  bibliographyStyles: Array<{ pageId: string; style: string | null }>;
}

function read(pages: ChecklistPage[]): Reading {
  const reading: Reading = {
    pageIds: pages.map((p) => p.pageId),
    chips: [],
    typed: [],
    links: [],
    bibliographyStyles: [],
  };
  for (const page of pages) {
    const content = readPageContent(page.pageId, page.doc);
    reading.chips.push(...content.chips);
    reading.typed.push(...content.typed);
    reading.links.push(...content.links.map((link) => ({ ...link, pageId: page.pageId })));
    reading.bibliographyStyles.push(
      ...content.bibliographyStyles.map((style) => ({ pageId: page.pageId, style })),
    );
  }
  return reading;
}

/** The reference ids the document cites, so the caller can load them before running the checks. */
export function citedReferenceIds(pages: ChecklistPage[]): string[] {
  return [...new Set(read(pages).chips.map((chip) => chip.referenceId))];
}

/** A DOI is the same in any case; the path of a web address is not. */
const linkKey = (kind: string, value: string) =>
  kind === 'doi' ? `doi:${value.toLowerCase()}` : `${kind}:${value}`;

const DOI_URL = /^https?:\/\/(?:dx\.)?doi\.org\/(10\..+)$/i;

const workOf = (input: ChecklistInput, id: string) => input.references.get(id)?.workId ?? id;

/** Each cited work once, with the first place that cites it. */
function citedWorks(reading: Reading, input: ChecklistInput) {
  const works = new Map<string, { reference: ChecklistReference; chip: ChipFound }>();
  for (const chip of reading.chips) {
    const reference = input.references.get(chip.referenceId);
    if (reference && !works.has(reference.workId)) {
      works.set(reference.workId, { reference, chip });
    }
  }
  return works;
}

function targetsOf(reading: Reading, input: ChecklistInput): LinkTarget[] {
  const root = reading.pageIds[0] ?? '';
  const targets = new Map<string, LinkTarget>();
  const add = (target: LinkTarget) => {
    const key = linkKey(target.kind, target.value);
    if (!targets.has(key)) targets.set(key, target);
  };
  const addAddress = (url: string, rest: Omit<LinkTarget, 'kind' | 'value'>) => {
    const doi = DOI_URL.exec(url.trim())?.[1];
    if (doi) add({ kind: 'doi', value: decodeDoi(doi), ...rest });
    else if (/^https?:\/\//i.test(url.trim())) add({ kind: 'web', value: url.trim(), ...rest });
  };
  const cited = [...new Set(reading.chips.map((c) => c.referenceId))];
  // DOIs first, so an address that is the same DOI adds nothing.
  for (const id of cited) {
    const source = input.references.get(id)?.source;
    const doi = source?.doi?.trim();
    if (source && doi) {
      add({
        kind: 'doi',
        value: doi,
        referenceId: id,
        pageId: root,
        location: null,
        text: source.title,
      });
    }
  }
  for (const id of cited) {
    const source = input.references.get(id)?.source;
    if (source?.url) {
      addAddress(source.url, {
        referenceId: id,
        pageId: root,
        location: null,
        text: source.title,
      });
    }
  }
  for (const link of reading.links) {
    addAddress(link.url, {
      referenceId: null,
      pageId: link.pageId,
      location: link.location,
      text: link.sentence,
    });
  }
  return [...targets.values()];
}

function decodeDoi(doi: string): string {
  try {
    return decodeURIComponent(doi);
  } catch {
    return doi;
  }
}

/** The DOIs and web addresses the link check would ask about. */
export function linkTargets(input: ChecklistInput): LinkTarget[] {
  return targetsOf(read(input.pages), input);
}

type Draft = Pick<ChecklistItem, 'check' | 'code' | 'pageId' | 'text' | 'identity'> &
  Partial<ChecklistItem>;

const item = (draft: Draft): ChecklistItem => ({
  location: null,
  referenceId: null,
  detail: [],
  fields: [],
  ...draft,
});

function missingCitations(reading: Reading, input: ChecklistInput): CheckResult {
  const items: ChecklistItem[] = [];
  for (const chip of reading.chips) {
    if (input.references.has(chip.referenceId)) continue;
    items.push(
      item({
        check: 'missing_citations',
        code: 'source_gone',
        pageId: chip.pageId,
        location: chip.location,
        text: chip.sentence,
        detail: [chip.fallbackLabel],
        identity: [chip.referenceId, chip.sentence],
      }),
    );
  }
  for (const typed of reading.typed) {
    items.push(
      item({
        check: 'missing_citations',
        code: typed.kind === 'placeholder' ? 'placeholder' : 'typed_citation',
        pageId: typed.location.pageId,
        location: typed.location,
        text: typed.sentence,
        detail: [typed.match],
        identity: [typed.match, typed.sentence],
      }),
    );
  }
  return { check: 'missing_citations', items, skipped: null };
}

function unusedReferences(reading: Reading, input: ChecklistInput): CheckResult {
  const check = 'unused_references';
  if (input.readingList.state !== 'chosen') {
    const skipped = input.readingList.state === 'gone' ? 'reading_list_gone' : 'no_reading_list';
    return { check, items: [], skipped };
  }
  const cited = new Set(reading.chips.map((c) => workOf(input, c.referenceId)));
  const items = input.readingList.references
    .filter((r) => !cited.has(r.id))
    .map((r) =>
      item({
        check,
        code: 'unused_reference',
        pageId: reading.pageIds[0] ?? '',
        referenceId: r.id,
        text: r.title,
        identity: [r.id],
      }),
    );
  return { check, items, skipped: null };
}

function duplicateEntries(reading: Reading, input: ChecklistInput): CheckResult {
  const check = 'duplicate_entries';
  const works = citedWorks(reading, input);
  const titles = new Map<string, string>();
  if (input.readingList.state === 'chosen') {
    for (const entry of input.readingList.references) titles.set(entry.id, entry.title);
  }
  for (const [id, work] of works) titles.set(id, work.reference.source.title);

  const items = input.duplicates.map((group) => {
    const [first = '', ...others] = group.ids;
    // Go to a citation of one of the others: the first is the one that is likely to stay.
    const chip = [...others, first].map((id) => works.get(id)?.chip).find(Boolean);
    return item({
      check,
      code: group.certain ? 'duplicate_entry' : 'possible_duplicate',
      pageId: chip?.pageId ?? reading.pageIds[0] ?? '',
      location: chip?.location ?? null,
      referenceId: first,
      text: titles.get(first) ?? '',
      detail: [group.reason, ...others.map((id) => titles.get(id) ?? '')],
      identity: [...group.ids].sort(),
    });
  });
  return { check, items, skipped: null };
}

function referenceStatus(
  reading: Reading,
  input: ChecklistInput,
): { result: CheckResult; unverified: number } {
  const check = 'reference_status';
  const items: ChecklistItem[] = [];
  let unverified = 0;
  for (const [id, { reference, chip }] of citedWorks(reading, input)) {
    const codes: ItemCode[] = [];
    if (reference.retracted) codes.push('status_retracted');
    if (reference.checkState === 'altered') codes.push('status_altered');
    if (reference.checkState === 'not_found') codes.push('status_not_found');
    if (reference.checkState === 'unchecked') unverified += 1;
    for (const code of codes) {
      items.push(
        item({
          check,
          code,
          pageId: chip.pageId,
          location: chip.location,
          referenceId: id,
          text: reference.source.title,
          identity: [id, code],
        }),
      );
    }
  }
  return { result: { check, items, skipped: null }, unverified };
}

function inconsistentStyles(reading: Reading, input: ChecklistInput): CheckResult {
  const check = 'inconsistent_styles';
  const root = reading.pageIds[0] ?? '';
  const items: ChecklistItem[] = [];
  const typed = reading.typed.filter((t) => t.kind !== 'placeholder');
  const authorYear = typed.filter((t) => t.kind === 'author_year');
  const numeric = typed.filter((t) => t.kind === 'numeric');
  const distinct = (found: TypedFound[]) => [...new Set(found.map((t) => t.match))].sort();

  if (authorYear.length > 0 && numeric.length > 0) {
    // Jump to the rarer kind: it is more likely to be the one that slipped in.
    const rarer = numeric.length <= authorYear.length ? numeric : authorYear;
    const first = rarer[0] as TypedFound;
    items.push(
      item({
        check,
        code: 'mixed_typed_styles',
        pageId: first.location.pageId,
        location: first.location,
        text: first.sentence,
        detail: [authorYear[0]?.match ?? '', numeric[0]?.match ?? ''],
        identity: [...distinct(authorYear), ...distinct(numeric)],
      }),
    );
  }
  const firstTyped = typed[0];
  if (firstTyped && reading.chips.length > 0) {
    items.push(
      item({
        check,
        code: 'typed_and_chips',
        pageId: firstTyped.location.pageId,
        location: firstTyped.location,
        text: firstTyped.sentence,
        detail: [String(typed.length), String(reading.chips.length)],
        identity: distinct(typed),
      }),
    );
  }

  const cited = [...citedWorks(reading, input).values()].map((work) => work.reference);
  const journals = cited.filter(
    (r) => r.source.itemType === 'journalArticle' && r.source.containerTitle?.trim(),
  );
  for (const forms of journalForms(journals.map((r) => r.source.containerTitle ?? ''))) {
    const uses = (form: string) =>
      journals.filter((r) => r.source.containerTitle?.trim() === form).length;
    const rarest = [...forms].sort((a, b) => uses(a) - uses(b))[0];
    const example = journals.find((r) => r.source.containerTitle?.trim() === rarest);
    items.push(
      item({
        check,
        code: 'journal_forms',
        pageId: root,
        referenceId: example?.source.id ?? null,
        text: example?.source.title ?? '',
        detail: forms,
        identity: forms,
      }),
    );
  }

  const dated = new Map<DateForm, ChecklistReference[]>();
  for (const reference of cited) {
    const form = dateForm(reference.date ?? '');
    if (form) dated.set(form, [...(dated.get(form) ?? []), reference]);
  }
  if (dated.size > 1) {
    const groups = [...dated.values()].sort((a, b) => a.length - b.length);
    const example = groups[0]?.[0];
    items.push(
      item({
        check,
        code: 'date_forms',
        pageId: root,
        referenceId: example?.source.id ?? null,
        text: example?.source.title ?? '',
        detail: groups.map((g) => g[0]?.date ?? ''),
        identity: [...dated.keys()].sort(),
      }),
    );
  }

  // Chips and bibliography follow one style today. This catches a block that is fixed to another.
  for (const block of reading.bibliographyStyles) {
    if (block.style && block.style !== input.style) {
      items.push(
        item({
          check,
          code: 'bibliography_style',
          pageId: block.pageId,
          text: '',
          detail: [block.style, input.style],
          identity: [block.style, input.style],
        }),
      );
    }
  }
  return { check, items, skipped: null };
}

function missingFieldItems(
  reading: Reading,
  input: ChecklistInput,
): { result: CheckResult; uncheckedTypes: number } {
  const check = 'missing_fields';
  const items: ChecklistItem[] = [];
  let uncheckedTypes = 0;
  for (const [id, { reference }] of citedWorks(reading, input)) {
    const { source } = reference;
    if (!requiredFields(input.style, source.itemType ?? '')) {
      uncheckedTypes += 1;
      continue;
    }
    const missing = missingFields(source, input.style);
    if (missing.length === 0) continue;
    items.push(
      item({
        check,
        code: 'missing_fields',
        pageId: reading.pageIds[0] ?? '',
        referenceId: id,
        text: source.title,
        detail: [source.itemType ?? ''],
        fields: missing,
        identity: [id, ...missing],
      }),
    );
  }
  return { result: { check, items, skipped: null }, uncheckedTypes };
}

const LINK_CODES: Record<Exclude<LinkStatus, 'ok'>, ItemCode> = {
  not_found: 'link_not_found',
  redirect: 'link_moved',
  blocked: 'link_blocked',
  error: 'link_error',
};

function deadLinks(
  reading: Reading,
  input: ChecklistInput,
): { result: CheckResult; unchecked: { dois: number; addresses: number } } {
  const check = 'dead_links';
  const results = new Map(input.linkResults.map((r) => [linkKey(r.kind, r.target), r]));
  const targets = targetsOf(reading, input);
  const unchecked = { dois: 0, addresses: 0 };
  const items: ChecklistItem[] = [];
  for (const target of targets) {
    const result = results.get(linkKey(target.kind, target.value));
    if (!result) {
      if (target.kind === 'doi') unchecked.dois += 1;
      else unchecked.addresses += 1;
      continue;
    }
    if (result.status === 'ok') continue;
    items.push(
      item({
        check,
        code: LINK_CODES[result.status],
        pageId: target.pageId,
        location: target.location,
        referenceId: target.referenceId,
        text: target.text,
        detail: [target.kind, target.value, result.finalUrl ?? ''],
        identity: [result.status, target.value, result.finalUrl ?? ''],
      }),
    );
  }
  const noneRun = targets.length > 0 && unchecked.dois + unchecked.addresses === targets.length;
  return { result: { check, items, skipped: noneRun ? 'links_not_run' : null }, unchecked };
}

export function runChecklist(input: ChecklistInput): ChecklistReport {
  const reading = read(input.pages);
  const fields = missingFieldItems(reading, input);
  const links = deadLinks(reading, input);
  const status = referenceStatus(reading, input);
  return {
    style: input.style,
    checks: [
      missingCitations(reading, input),
      unusedReferences(reading, input),
      duplicateEntries(reading, input),
      status.result,
      inconsistentStyles(reading, input),
      fields.result,
      links.result,
    ],
    citations: reading.chips.length,
    references: citedWorks(reading, input).size,
    uncheckedTypes: fields.uncheckedTypes,
    unverified: status.unverified,
    unchecked: links.unchecked,
  };
}
