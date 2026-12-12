// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Everything axe can check for WCAG 2.2 AA, including 4.5:1 contrast and 24 px targets. */
export const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Elements with a click handler that the keyboard cannot use, which axe does not look for. Read
 * from React's props, so this works on the dev server only.
 */
function clickOnlyElements(): string[] {
  const native = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY']);
  const found: string[] = [];
  for (const element of document.querySelectorAll<HTMLElement>('body *')) {
    if (native.has(element.tagName) || element.closest('[aria-hidden="true"]')) continue;
    const key = Object.keys(element).find((name) => name.startsWith('__reactProps$'));
    if (!key) continue;
    const props = (element as unknown as Record<string, Record<string, unknown>>)[key];
    const click = props?.onClick;
    if (typeof click !== 'function' || element.offsetParent === null) continue;
    // A handler that only keeps a click from reaching its parent does nothing of its own.
    if (/^\(?\w*\)?\s*=>\s*\w+\.stopPropagation\(\)$/.test(String(click).trim())) continue;
    if (element.tabIndex >= 0 && (props?.onKeyDown || props?.onKeyUp)) continue;
    // A grid moves between its own rows and cells with the arrow keys.
    if (element.closest('[role="grid"], [role="tablist"], [role="menu"], [role="listbox"]')) {
      continue;
    }
    // A pointer shortcut on a container whose content is reachable by itself.
    if (element.dataset.pointerShortcut !== undefined) continue;
    found.push(element.outerHTML.slice(0, 150));
  }
  return found;
}

/**
 * Collects the violations of every surface a test visits, so one run reports all of them
 * instead of stopping at the first.
 */
export function createAudit(page: Page) {
  const found: string[] = [];
  let surfaces = 0;
  return {
    async check(surface: string) {
      // Colours are read mid-fade otherwise, which reports contrast that nobody sees.
      await page.evaluate(() =>
        Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished),
        ),
      );
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
      surfaces += 1;
      for (const html of await page.evaluate(clickOnlyElements)) {
        const entry = `[${surface}] click-only: ${html}`;
        if (!found.some((other) => other.endsWith(html))) found.push(entry);
      }
      for (const v of violations) {
        for (const node of v.nodes.slice(0, 4)) {
          found.push(
            `[${surface}] ${v.id} (${v.impact}): ${node.target.join(' ')}\n      ${node.html.slice(0, 160)}\n      ${node.failureSummary?.split('\n')[1]?.trim() ?? v.help}`,
          );
        }
      }
    },
    finish() {
      console.log(`A11Y AUDIT surfaces=${surfaces} violations=${found.length}`);
      expect(found, `Accessibility violations:\n${found.join('\n')}`).toEqual([]);
    },
  };
}
