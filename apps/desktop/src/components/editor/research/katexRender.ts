// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { t } from '../../../lib/i18n';

type KatexModule = typeof import('katex').default;

let katex: KatexModule | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/**
 * KaTeX and its stylesheet/fonts are bundled with the app and loaded on first use, so pages
 * without math never pay for them and rendering never touches the network.
 */
export function loadKatex(): Promise<void> {
  if (!loading) {
    loading = Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([mod]) => {
      katex = mod.default;
      for (const listener of listeners) listener();
    });
  }
  return loading;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useKatexReady(): boolean {
  React.useEffect(() => {
    void loadKatex();
  }, []);
  return React.useSyncExternalStore(
    subscribe,
    () => katex !== null,
    () => katex !== null,
  );
}

export type MathRender = { ok: true; html: string } | { ok: false; error: string };

const CACHE_LIMIT = 300;
const cache = new Map<string, MathRender>();

/** Renders TeX to HTML. Returns an error result instead of throwing so editors can show feedback. */
export function renderMath(tex: string, displayMode: boolean): MathRender {
  if (!katex) return { ok: false, error: t('katexRender.math_renderer_is_loading') };
  const key = `${displayMode ? 'd' : 'i'}:${tex}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let result: MathRender;
  try {
    result = {
      ok: true,
      html: katex.renderToString(tex, {
        displayMode,
        throwOnError: true,
        trust: false,
        strict: 'ignore',
        output: 'htmlAndMathml',
      }),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : t('katexRender.invalid_latex');
    result = { ok: false, error: message.replace(/^KaTeX parse error:\s*/, '') };
  }

  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
  return result;
}
