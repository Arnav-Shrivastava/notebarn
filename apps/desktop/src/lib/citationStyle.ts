// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** The citation style and language the person chose. They apply to every page. */
import type { CitationStyleId } from '@notebarn/citations';
import type { StyleInfo } from '@notebarn/core';
import * as React from 'react';
import { ipc } from './ipc';
import { emitTourSignal } from './tour/signals';

const STYLE_KEY = 'notebarn_citation_style';
const LOCALE_KEY = 'notebarn_citation_locale';
export const DEFAULT_STYLE_ID = 'apa';

/** Ids stored by earlier versions that are now named after their style file. */
const RENAMED: Record<string, string> = { chicago: 'chicago-author-date' };

export const CITATION_LOCALES = [
  'en-US',
  'en-GB',
  'de-DE',
  'es-ES',
  'fr-FR',
  'it-IT',
  'pt-BR',
] as const;

export interface CitationSettings {
  styleId: string;
  /** `null` uses the language the style itself asks for. */
  locale: string | null;
}

type Listener = () => void;
const listeners = new Set<Listener>();

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // Storage can be unavailable; the defaults apply.
    return null;
  }
}

function keep(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // The choice still applies for this session.
  }
}

const storedStyle = stored(STYLE_KEY);
let current: CitationSettings = {
  styleId: storedStyle ? (RENAMED[storedStyle] ?? storedStyle) : DEFAULT_STYLE_ID,
  locale: stored(LOCALE_KEY),
};

export function getCitationSettings(): CitationSettings {
  return current;
}

function change(next: CitationSettings): void {
  if (next.styleId === current.styleId && next.locale === current.locale) return;
  current = next;
  for (const listener of listeners) listener();
}

/** Changes the active citation style; every chip and bibliography re-renders. */
export function setCitationStyle(styleId: string): void {
  const changed = styleId !== current.styleId;
  keep(STYLE_KEY, styleId);
  change({ ...current, styleId });
  // The first-run tour waits for this; it does nothing when no tour is running.
  if (changed) emitTourSignal('style-switched');
}

export function setCitationLocale(locale: string | null): void {
  keep(LOCALE_KEY, locale);
  change({ ...current, locale });
}

export function subscribeCitationSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCitationSettings(): CitationSettings {
  return React.useSyncExternalStore(
    subscribeCitationSettings,
    getCitationSettings,
    getCitationSettings,
  );
}

let styles: StyleInfo[] = [];
let stylesLoaded = false;
const styleListeners = new Set<Listener>();

export async function reloadCitationStyles(): Promise<void> {
  try {
    styles = await ipc.listCitationStyles();
  } catch (error) {
    console.error('Could not list the citation styles:', error);
    styles = [];
  }
  for (const listener of styleListeners) listener();
}

const getStyles = () => styles;
const subscribeStyles = (listener: Listener) => {
  styleListeners.add(listener);
  if (!stylesLoaded) {
    stylesLoaded = true;
    void reloadCitationStyles();
  }
  return () => styleListeners.delete(listener);
};

/** Every style on this computer, by title. Empty while it is being read. */
export function useCitationStyles(): StyleInfo[] {
  return React.useSyncExternalStore(subscribeStyles, getStyles, getStyles);
}

/**
 * The pre-submission checks know the rules of four style families. A style outside them is checked
 * as the family it is closest to.
 */
export function checklistFamily(styleId: string, style?: StyleInfo): CitationStyleId {
  if (styleId.startsWith('chicago')) return 'chicago';
  if (styleId === 'nature') return 'nature';
  if (styleId === 'ieee' || style?.kind === 'numeric') return 'ieee';
  return 'apa';
}
