// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** The words of the checklist, shared by the panel and "Copy as a list". */
import type { CheckId, ChecklistReport, RequiredFieldId, SkipReason } from '@notebarn/citations';
import type { ListedItem } from './checklist';
import { type MessageKey, t } from './i18n';

export const checkName = (check: CheckId) => t(`checklist.check.${check}` as MessageKey);

export const skipText = (reason: SkipReason) => t(`checklist.skipped.${reason}` as MessageKey);

/** `title` is the style the person chose, as it is named in Settings. */
export const styleLine = (title: string) => t('checklist.style_line', { style: title });

/** "No journal name" for an article, "No book title" for a chapter, and so on. */
function fieldText(field: RequiredFieldId, itemType: string): string {
  if (field === 'containerTitle') {
    if (itemType === 'journalArticle') return t('checklist.field.journal');
    if (itemType === 'bookChapter') return t('checklist.field.book_title');
    if (itemType === 'conferencePaper') return t('checklist.field.conference');
  }
  if (field === 'publisher') {
    if (itemType === 'thesis') return t('checklist.field.university');
    if (itemType === 'report') return t('checklist.field.institution');
  }
  return t(`checklist.field.${field}` as MessageKey);
}

export function headline(item: ListedItem): string {
  const [first = '', second = '', third = ''] = item.detail;
  switch (item.code) {
    case 'source_gone':
      return t('checklist.item.source_gone');
    case 'typed_citation':
      return t('checklist.item.typed_citation', { match: first });
    case 'placeholder':
      return t('checklist.item.placeholder', { match: first });
    case 'unused_reference':
      return t('checklist.item.unused_reference');
    case 'duplicate_entry':
    case 'possible_duplicate':
      return t(`checklist.item.${item.code}`, {
        others: item.detail
          .slice(1)
          .map((title) => `“${title}”`)
          .join(', '),
        reason: first,
      });
    case 'status_retracted':
    case 'status_altered':
    case 'status_not_found':
      return t(`checklist.item.${item.code}`);
    case 'mixed_typed_styles':
      return t('checklist.item.mixed_typed_styles', { first, second });
    case 'typed_and_chips':
      return t('checklist.item.typed_and_chips', { typed: first, linked: second });
    case 'journal_forms':
      return t('checklist.item.journal_forms', {
        forms: item.detail.map((form) => `“${form}”`).join(', '),
      });
    case 'date_forms':
      return t('checklist.item.date_forms', {
        examples: item.detail.map((date) => `“${date}”`).join(', '),
      });
    case 'bibliography_style':
      return t('checklist.item.bibliography_style');
    case 'missing_fields':
      return item.fields.map((field) => fieldText(field, first)).join(', ');
    case 'link_not_found':
      return t(first === 'doi' ? 'checklist.item.doi_not_found' : 'checklist.item.link_not_found', {
        value: second,
      });
    case 'link_moved':
      return t('checklist.item.link_moved', { value: second, to: third });
    case 'link_blocked':
      return t('checklist.item.link_blocked', { value: second });
    case 'link_error':
      return t('checklist.item.link_error', { value: second });
  }
}

export const why = (item: ListedItem) => t(`checklist.why.${item.code}` as MessageKey);

/** The open items as a Markdown list, with the checks that did not run and why. */
export function asMarkdown(
  title: string,
  styleTitle: string,
  report: ChecklistReport,
  items: ListedItem[],
): string {
  const lines = [`# ${t('checklist.title')}: ${title}`, '', styleLine(styleTitle)];
  for (const check of report.checks) {
    const open = items.filter((i) => i.check === check.check && !i.dismissal);
    const count = check.skipped ? '' : ` (${open.length})`;
    lines.push('', `## ${checkName(check.check)}${count}`, '');
    if (check.skipped) lines.push(skipText(check.skipped));
    else if (open.length === 0) lines.push(t('checklist.group_clear'));
    for (const item of open) {
      lines.push(`- [ ] ${headline(item)}${item.text ? `: ${item.text}` : ''}`);
    }
  }
  return `${lines.join('\n')}\n`;
}
