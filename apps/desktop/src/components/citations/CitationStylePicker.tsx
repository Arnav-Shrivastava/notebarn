// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { RenderedCitations } from '@notebarn/core';
import * as React from 'react';
import {
  CITATION_LOCALES,
  DEFAULT_STYLE_ID,
  reloadCitationStyles,
  useCitationStyles,
} from '../../lib/citationStyle';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { Runs } from './Runs';

interface CitationStylePickerProps {
  styleId: string;
  locale: string | null;
  onStyle: (styleId: string) => void;
  onLocale: (locale: string | null) => void;
  /** Makes the ids and radio names unique when two pickers can be open. */
  name: string;
}

const KIND_LABEL = {
  author_date: t('citationStylePicker.author_and_year'),
  numeric: t('citationStylePicker.numbered'),
  note: t('citationStylePicker.footnotes'),
} as const;

const BUTTON =
  'rounded-md border border-border px-2 py-1 text-xs hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';
const FIELD =
  'w-full rounded-md border border-border bg-surface px-2 py-1 text-xs focus:outline-none focus-visible:ring-1 focus-visible:ring-accent';

function languageName(code: string): string {
  return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
}

function message(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String((error as { message: unknown }).message)
    : t('citationStylePicker.that_did_not_work_try_again');
}

/** Choose a citation style and its language, see an example, and add or remove style files. */
export function CitationStylePicker({
  styleId,
  locale,
  onStyle,
  onLocale,
  name,
}: CitationStylePickerProps) {
  const styles = useCitationStyles();
  const [query, setQuery] = React.useState('');
  const [preview, setPreview] = React.useState<RenderedCitations | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const file = React.useRef<HTMLInputElement>(null);
  const chosen = styles.find((s) => s.id === styleId);
  const wanted = query.trim().toLowerCase();
  const shown = styles.filter((s) => !wanted || s.title.toLowerCase().includes(wanted));

  React.useEffect(() => {
    let cancelled = false;
    setConfirming(false);
    ipc.previewCitationStyle(styleId, locale).then(
      (result) => {
        if (!cancelled) setPreview(result);
      },
      (error) => {
        if (cancelled) return;
        setPreview(null);
        setProblem(message(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [styleId, locale]);

  const addFile = async (chosenFile: File) => {
    setProblem(null);
    try {
      const added = await ipc.importCitationStyle(await chosenFile.text());
      await reloadCitationStyles();
      onStyle(added.id);
    } catch (error) {
      setProblem(message(error));
    }
  };

  const remove = async () => {
    setProblem(null);
    try {
      await ipc.removeCitationStyle(styleId);
      onStyle(DEFAULT_STYLE_ID);
      await reloadCitationStyles();
    } catch (error) {
      setProblem(message(error));
    }
  };

  return (
    <div className="space-y-2" data-testid="citation-style-picker">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('citationStylePicker.search_styles')}
        aria-label={t('citationStylePicker.search_citation_styles')}
        className={FIELD}
      />
      <fieldset className="max-h-44 overflow-y-auto rounded-md border border-border p-1">
        <legend className="sr-only">{t('citationStylePicker.citation_style')}</legend>
        {shown.map((style) => (
          <label
            key={style.id}
            data-testid={`citation-style-${style.id}`}
            className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-hover ${
              style.id === styleId ? 'bg-accent/10 font-semibold' : ''
            }`}
          >
            <input
              type="radio"
              name={name}
              checked={style.id === styleId}
              onChange={() => onStyle(style.id)}
            />
            <span className="min-w-0 flex-1">{style.title}</span>
            <span className="shrink-0 font-normal text-text-secondary">
              {KIND_LABEL[style.kind]}
              {style.custom ? t('citationStylePicker.added_by_you') : ''}
            </span>
          </label>
        ))}
        {shown.length === 0 && (
          <p className="px-2 py-1 text-xs">{t('citationStylePicker.no_style_matches_that')}</p>
        )}
      </fieldset>

      {preview && (
        <div
          className="space-y-1 rounded-md border border-border bg-sidebar p-2 text-xs"
          data-testid="citation-style-preview"
        >
          <p className="font-semibold">
            {t('citationStylePicker.example_of')} {chosen?.title ?? preview.styleTitle}
          </p>
          <p>
            <Runs runs={preview.clusters[0] ?? []} />
          </p>
          {preview.bibliography.map((entry) => (
            <p key={entry.referenceId}>
              <Runs runs={entry.label} />
              {entry.label.length > 0 ? ' ' : ''}
              <Runs runs={entry.runs} />
            </p>
          ))}
        </div>
      )}

      <label className="block space-y-1 text-xs">
        <span>{t('citationStylePicker.language_of_the_words_the_style')}</span>
        <select
          value={locale ?? ''}
          onChange={(e) => onLocale(e.target.value || null)}
          data-testid="citation-locale"
          className={FIELD}
        >
          <option value="">{t('citationStylePicker.the_styles_own')}</option>
          {CITATION_LOCALES.map((code) => (
            <option key={code} value={code}>
              {languageName(code)}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={() => file.current?.click()}>
          {t('citationStylePicker.add_a_style_file')}
        </button>
        <input
          ref={file}
          type="file"
          accept=".csl,.xml"
          aria-label={t('citationStylePicker.citation_style_file')}
          data-testid="citation-style-file"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (picked) void addFile(picked);
          }}
        />
        {chosen?.custom && !confirming && (
          <button type="button" className={BUTTON} onClick={() => setConfirming(true)}>
            {t('citationStylePicker.remove_this_style')}
          </button>
        )}
        {chosen?.custom && confirming && (
          <>
            <span className="text-xs">
              {t('citationStylePicker.remove_your_copy_of_this_style')}
            </span>
            <button type="button" className={BUTTON} onClick={() => void remove()}>
              {t('citationStylePicker.remove')}
            </button>
            <button type="button" className={BUTTON} onClick={() => setConfirming(false)}>
              {t('citationStylePicker.keep_it')}
            </button>
          </>
        )}
      </div>
      <p className="text-xs text-text-secondary">
        {t('citationStylePicker.style_files_end_in_csl_and')}
      </p>
      {problem && (
        <p role="alert" className="text-xs text-amber-800 dark:text-amber-300">
          {problem}
        </p>
      )}
    </div>
  );
}
