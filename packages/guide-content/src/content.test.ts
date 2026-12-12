// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { GUIDE_ARTICLES } from './articles';
import { TOUR_EXAMPLE } from './example';
import guideImages from './images.json';
import { articleToMarkdown, guideToMarkdownFiles } from './markdown';
import { type GuideKey, guideMessages } from './messages';
import { searchGuide } from './search';
import { TOUR_SIGNALS } from './signals';
import { stepSentenceKeys, TOUR_STEPS, TOUR_TARGETS } from './tourSteps';

const text = (key: GuideKey) => guideMessages[key];
const sentences = (value: string) => value.split(/[.!?](?:\s|$)/).filter((s) => s.trim());

/** Every key the tour, the guide and the example data point at. */
function referencedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const step of TOUR_STEPS) {
    keys.add(step.titleKey);
    keys.add(step.tryKey);
    keys.add(step.showKey);
    for (const k of [...stepSentenceKeys(step, true), ...stepSentenceKeys(step, false)])
      keys.add(k);
    for (const goal of step.goals) keys.add(goal.labelKey);
  }
  for (const article of GUIDE_ARTICLES) {
    keys.add(article.titleKey);
    for (const section of article.sections) {
      keys.add(section.headingKey);
      for (const k of section.paragraphKeys) keys.add(k);
      for (const k of section.stepKeys ?? []) keys.add(k);
    }
  }
  for (const value of Object.values(TOUR_EXAMPLE)) {
    if (typeof value === 'string' && value.startsWith('guide.')) keys.add(value);
    if (Array.isArray(value)) for (const k of value) keys.add(k);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const k of Object.values(value)) keys.add(String(k));
    }
  }
  return keys;
}

describe('the tour', () => {
  it('has 6 to 8 steps with unique ids', () => {
    expect(TOUR_STEPS.length).toBeGreaterThanOrEqual(6);
    expect(TOUR_STEPS.length).toBeLessThanOrEqual(8);
    expect(new Set(TOUR_STEPS.map((s) => s.id)).size).toBe(TOUR_STEPS.length);
  });

  it('gives every step two or three plain sentences, in both lookup settings', () => {
    for (const step of TOUR_STEPS) {
      for (const lookups of [false, true]) {
        const body = stepSentenceKeys(step, lookups).map(text).join(' ');
        const count = sentences(body).length;
        expect(count, `${step.id} (lookups ${lookups})`).toBeGreaterThanOrEqual(2);
        expect(count, `${step.id} (lookups ${lookups})`).toBeLessThanOrEqual(3);
        for (const one of sentences(body)) {
          expect(one.split(/\s+/).length, `${step.id}: ${one}`).toBeLessThanOrEqual(28);
        }
      }
    }
  });

  it('gives every step something to try, a way to be shown, and at least one goal', () => {
    for (const step of TOUR_STEPS) {
      expect(text(step.tryKey).length).toBeGreaterThan(0);
      expect(text(step.showKey).length).toBeGreaterThan(0);
      expect(step.goals.length).toBeGreaterThan(0);
    }
  });

  it('points only at named targets, and every signal belongs to exactly one goal', () => {
    const seen: string[] = [];
    for (const step of TOUR_STEPS) {
      for (const goal of step.goals) {
        expect(TOUR_TARGETS).toContain(goal.target);
        seen.push(goal.signal);
      }
    }
    expect([...seen].sort()).toEqual([...TOUR_SIGNALS].sort());
  });

  it('offers the AI step last and says nothing is required or paid', () => {
    const last = TOUR_STEPS[TOUR_STEPS.length - 1];
    expect(last?.id).toBe('ai');
    expect(
      stepSentenceKeys(last as (typeof TOUR_STEPS)[number], false)
        .map(text)
        .join(' '),
    ).toMatch(/nothing in it is paid for/);
  });
});

describe('the messages', () => {
  it('has no message that nothing points at, and none that is missing', () => {
    const used = referencedKeys();
    const loose = Object.keys(guideMessages).filter(
      (key) =>
        /^guide\.(tour|article|example)\./.test(key) &&
        !used.has(key) &&
        // Labels the app builds the example pages from, named in docs/guide-content.md.
        !['guide.example.highlight_quote', 'guide.example.highlight_note'].includes(key),
    );
    expect(loose).toEqual([]);
    for (const key of used) expect(guideMessages, key).toHaveProperty([key]);
  });

  it('never claims the installers are signed, verified or trusted, or mentions a price', () => {
    for (const [key, value] of Object.entries(guideMessages)) {
      expect(value, key).not.toMatch(/\b(upgrade|premium|subscribe|subscription|billing)\b/i);
      expect(value, key).not.toMatch(/\$\d|€\d|£\d/);
      // The checking article names the status "Verified" because the app does; it must also say
      // what that does not mean (see the test below). It is the one place "verified" may stand.
      const withoutStatusName = key.startsWith('guide.article.check.')
        ? value.replace(/\bVerified\b/g, '')
        : value;
      if (/signed|verified|trusted/i.test(withoutStatusName)) {
        // The only place the word belongs: saying the installers are not code-signed.
        expect(value, key).toMatch(/not code-signed|cannot afford code-signing/);
      }
    }
  });

  it('tells the person the sample workspace can come back after it is deleted', () => {
    expect(text('guide.sample.deleted')).toMatch(/Help/);
    expect(text('guide.sample.deleted')).toMatch(/Restore the sample workspace/);
  });

  it('quotes the PDF sentence exactly, so the tour can find it to highlight', () => {
    expect(text('guide.example.pdf_p2')).toContain(
      text('guide.example.highlight_quote').replace(/\.$/, ''),
    );
  });
});

describe('the guide', () => {
  it('has unique article ids and unique section ids inside each article', () => {
    expect(new Set(GUIDE_ARTICLES.map((a) => a.id)).size).toBe(GUIDE_ARTICLES.length);
    for (const article of GUIDE_ARTICLES) {
      expect(new Set(article.sections.map((s) => s.id)).size).toBe(article.sections.length);
    }
  });

  it('finds real pages for words a person would search for', () => {
    const find = (q: string) => searchGuide(q, text).map((h) => `${h.articleId}/${h.sectionId}`);
    expect(find('zotero')).toContain('library/zotero');
    expect(find('backup')).toContain('backups/make');
    expect(find('highlight')[0]).toMatch(/^reading\//);
    expect(find('openai key')).toContain('ai/own');
    expect(find('shortcut')).toContain('shortcuts/main');
    expect(find('doi')).toContain('library/add');
  });

  it('finds nothing for a word that is not there, and nothing for an empty search', () => {
    expect(searchGuide('zzzqqq', text)).toEqual([]);
    expect(searchGuide('   ', text)).toEqual([]);
  });

  it('makes Markdown for the website from the same keys', () => {
    const files = guideToMarkdownFiles(text);
    expect(Object.keys(files)).toHaveLength(GUIDE_ARTICLES.length);
    const first = GUIDE_ARTICLES[0];
    if (!first) throw new Error('no articles');
    const md = articleToMarkdown(first, text);
    expect(md.startsWith(`# ${text(first.titleKey)}\n`)).toBe(true);
    expect(md).toContain(`## ${text(first.sections[0]?.headingKey as GuideKey)}`);
  });
});

describe('the guide pages the website needs', () => {
  const ids = GUIDE_ARTICLES.map((a) => a.id);

  it('has every page the website promises, and the three worked examples', () => {
    for (const id of [
      'start',
      'library',
      'reading',
      'writing',
      'canvas',
      'cite',
      'check',
      'discover',
      'backups',
      'ai',
      'shortcuts',
      'troubleshooting',
      'faq',
      'example_zotero',
      'example_review',
      'example_recover',
    ]) {
      expect(ids, id).toContain(id);
    }
  });

  it('answers the seven questions of the FAQ', () => {
    const faq = GUIDE_ARTICLES.find((a) => a.id === 'faq');
    const questions = (faq?.sections ?? []).map((s) => text(s.headingKey));
    for (const q of [
      /free/i,
      /where is my data/i,
      /what does ai send/i,
      /account/i,
      /offline/i,
      /get my data out/i,
      /fork/i,
    ]) {
      expect(
        questions.some((x) => q.test(x)),
        String(q),
      ).toBe(true);
    }
  });

  it('numbers the steps of a worked example in order', () => {
    for (const id of ['example_zotero', 'example_review']) {
      const article = GUIDE_ARTICLES.find((a) => a.id === id);
      const numbers = (article?.sections ?? [])
        .map((s) => /^Step (\d+):/.exec(text(s.headingKey))?.[1])
        .filter(Boolean)
        .map(Number);
      expect(numbers.length, id).toBeGreaterThan(4);
      expect(numbers, id).toEqual(numbers.map((_, i) => i + 1));
    }
  });

  it('shows a picture for every step of the Zotero and literature review examples', () => {
    for (const id of ['example_zotero', 'example_review']) {
      const article = GUIDE_ARTICLES.find((a) => a.id === id);
      for (const section of article?.sections ?? []) {
        if (!/^Step \d+:/.test(text(section.headingKey))) continue;
        const shown = guideImages.images.some(
          (i) =>
            (i.article === id && i.section === section.id) ||
            (i.also ?? []).some((p) => p.article === id && p.section === section.id),
        );
        expect(shown, `${id}/${section.id}`).toBe(true);
      }
    }
  });

  it('has a picture on every article that is not the shortcuts table or the FAQ', () => {
    for (const article of GUIDE_ARTICLES) {
      const shown = guideImages.images.some(
        (i) => i.article === article.id || (i.also ?? []).some((p) => p.article === article.id),
      );
      expect(shown, article.id).toBe(true);
    }
  });
});

describe('the guide pictures', () => {
  it('are placed in a section that exists', () => {
    for (const image of guideImages.images) {
      const places = [{ article: image.article, section: image.section }, ...(image.also ?? [])];
      for (const place of places) {
        const article = GUIDE_ARTICLES.find((a) => a.id === place.article);
        expect(
          article?.sections.some((s) => s.id === place.section),
          `${image.name}: ${place.article}/${place.section}`,
        ).toBe(true);
      }
    }
  });

  it('belong to a real article, have unique names, alt text and a caption', () => {
    const articles = GUIDE_ARTICLES.map((a) => a.id);
    const names = guideImages.images.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
    for (const image of guideImages.images) {
      expect(articles, image.name).toContain(image.article);
      expect(image.alt.length, image.name).toBeGreaterThan(20);
      expect(image.caption.length, image.name).toBeGreaterThan(10);
    }
  });

  it('are made at 1440 by 900 at 2x', () => {
    expect(guideImages.viewport).toEqual({ width: 1440, height: 900, scale: 2 });
  });
});
