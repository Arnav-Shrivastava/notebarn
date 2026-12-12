// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  inferColumns,
  memoryImportSource,
  parseLooseDate,
  parseNotionExport,
  parseObsidianVault,
  resolveAttachment,
  resolvePageKey,
} from './workspace-import';

const hex = (c: string) => c.repeat(32);
const HUB = hex('a');
const LIT = hex('b');
const LIST = hex('c');
const PAPER_A = hex('d');
const PAPER_B = hex('e');

const notionFiles = {
  [`Export-1/Research Hub ${HUB}.md`]: `# Research Hub\n\nSee [Literature Notes](Research%20Hub%20${HUB}/Literature%20Notes%20${LIT}.md) and ![chart](Research%20Hub%20${HUB}/chart.png).\nAlso [the list](Reading%20List%20${LIST}.md).`,
  [`Export-1/Research Hub ${HUB}/Literature Notes ${LIT}.md`]: `# Literature Notes\n\nBack to [hub](../Research%20Hub%20${HUB}.md).\n\n- a\n- b`,
  [`Export-1/Research Hub ${HUB}/chart.png`]: new Uint8Array([1, 2, 3]),
  [`Export-1/Reading List ${LIST}.csv`]: 'Name,Status\nPaper A,Read',
  [`Export-1/Reading List ${LIST}_all.csv`]: [
    'Name,Status,Year,Read,Link,Tags,Due,Related',
    `Paper A,Read,2017,Yes,https://example.org/a,"ml, nlp","November 20, 2026",Paper B (Reading%20List%20${LIST}/Paper%20B%20${PAPER_B}.md)`,
    'Paper B,Reading,2015,No,https://example.org/b,"ml, vision","December 1, 2026",',
    'Paper C,Read,2016,Yes,https://example.org/c,"nlp, theory","January 3, 2027",',
  ].join('\n'),
  [`Export-1/Reading List ${LIST}/Paper A ${PAPER_A}.md`]:
    '# Paper A\n\nStatus: Read\nYear: 2017\n\nMy notes on paper A.',
  [`Export-1/Reading List ${LIST}/Paper B ${PAPER_B}.md`]:
    '# Paper B\n\nStatus: Reading\n\nNotes on B.',
  [`Export-1/Archive/Old idea ${hex('f')}.md`]: '# Old idea\n\ntext',
};

describe('parseNotionExport', () => {
  it('rebuilds the page hierarchy, folders and attachments, ignoring the export folder', async () => {
    const source = memoryImportSource(notionFiles);
    const plan = await parseNotionExport(source);
    // Paths in the plan lose the top folder; the prefix gets them back to the real file.
    expect(plan.sourcePrefix).toBe('Export-1/');
    expect(
      (await source.readBytes(`${plan.sourcePrefix}${plan.attachments[0]?.path}`)).length,
    ).toBe(3);
    const byTitle = (t: string) => plan.pages.find((p) => p.title === t);
    const hub = byTitle('Research Hub');
    const lit = byTitle('Literature Notes');
    expect(hub?.parentKey).toBeNull();
    expect(lit?.parentKey).toBe(hub?.key);
    expect(lit?.markdown).toContain('- a');
    const archive = plan.pages.find((p) => p.kind === 'folder');
    expect(archive?.title).toBe('Archive');
    expect(byTitle('Old idea')?.parentKey).toBe(archive?.key);
    expect(plan.attachments.map((a) => a.name)).toEqual(['chart.png']);
    expect(plan.attachments[0]?.isImage).toBe(true);
  });

  it('reads the database from the full export and infers column types and options', async () => {
    const plan = await parseNotionExport(memoryImportSource(notionFiles));
    expect(plan.databases).toHaveLength(1);
    const db = plan.databases[0];
    expect(db?.title).toBe('Reading List');
    expect(db?.rows).toHaveLength(3);
    const types = Object.fromEntries((db?.columns ?? []).map((c) => [c.name, c.type]));
    expect(types).toEqual({
      Name: 'text',
      Status: 'select',
      Year: 'number',
      Read: 'checkbox',
      Link: 'url',
      Tags: 'multi_select',
      Due: 'date',
      Related: 'text',
    });
    const status = db?.columns.find((c) => c.name === 'Status');
    expect(status?.options.sort()).toEqual(['Read', 'Reading']);
    const tags = db?.columns.find((c) => c.name === 'Tags');
    expect(tags?.options.sort()).toEqual(['ml', 'nlp', 'theory', 'vision']);
  });

  it('says which columns could not be mapped', async () => {
    const plan = await parseNotionExport(memoryImportSource(notionFiles));
    expect(plan.unmapped.join(' ')).toContain('Related');
  });

  it('matches table rows to their pages and removes the property lines Notion prints', async () => {
    const plan = await parseNotionExport(memoryImportSource(notionFiles));
    const db = plan.databases[0];
    const rowA = db?.rows.find((r) => r.title === 'Paper A');
    const page = plan.pages.find((p) => p.key === rowA?.pageKey);
    expect(page?.markdown.trim()).toBe('My notes on paper A.');
    expect(page?.properties).toMatchObject({ Status: 'Read', Year: '2017' });
    const rowC = db?.rows.find((r) => r.title === 'Paper C');
    expect(rowC?.pageKey).toBeNull();
  });

  it('resolves links between pages by path, by id and with the parent folder', async () => {
    const plan = await parseNotionExport(memoryImportSource(notionFiles));
    const hub = plan.pages.find((p) => p.title === 'Research Hub');
    const lit = plan.pages.find((p) => p.title === 'Literature Notes');
    expect(
      resolvePageKey(
        plan,
        hub?.sourcePath ?? '',
        `Research%20Hub%20${HUB}/Literature%20Notes%20${LIT}.md`,
        'link',
      ),
    ).toBe(lit?.key);
    expect(
      resolvePageKey(plan, lit?.sourcePath ?? '', `../Research%20Hub%20${HUB}.md`, 'link'),
    ).toBe(hub?.key);
    // A link that only carries the id still finds the page.
    expect(
      resolvePageKey(plan, 'Elsewhere/x.md', `https://www.notion.so/Research-Hub-${HUB}`, 'link'),
    ).toBe(hub?.key);
    expect(resolvePageKey(plan, hub?.sourcePath ?? '', 'Nothing%20here.md', 'link')).toBeNull();
  });

  it('finds an attachment by path or by file name', async () => {
    const plan = await parseNotionExport(memoryImportSource(notionFiles));
    const hub = plan.pages.find((p) => p.title === 'Research Hub');
    expect(
      resolveAttachment(plan, hub?.sourcePath ?? '', `Research%20Hub%20${HUB}/chart.png`)?.name,
    ).toBe('chart.png');
    expect(resolveAttachment(plan, 'x/y.md', 'chart.png')?.name).toBe('chart.png');
    expect(resolveAttachment(plan, 'x/y.md', 'missing.png')).toBeNull();
  });

  it('copes with an empty export and with a table that has no rows', async () => {
    const empty = await parseNotionExport(memoryImportSource({}));
    expect(empty.pages).toEqual([]);
    const plan = await parseNotionExport(memoryImportSource({ [`Solo ${hex('1')}.csv`]: '' }));
    expect(plan.warnings[0]?.message).toContain('empty');
  });
});

describe('column inference', () => {
  const rows = (name: string, values: string[]) => values.map((v) => ({ Title: 'x', [name]: v }));

  it('prefers numbers, dates and checkboxes over free text', () => {
    expect(inferColumns(['Title', 'N'], rows('N', ['1', '2.5', '1,200']))[1]?.type).toBe('number');
    expect(inferColumns(['Title', 'D'], rows('D', ['2026-11-20', 'May 3, 2026']))[1]?.type).toBe(
      'date',
    );
    expect(inferColumns(['Title', 'C'], rows('C', ['Yes', 'No']))[1]?.type).toBe('checkbox');
  });

  it('keeps long free text as text and a mixed column as text', () => {
    const notes = Array.from({ length: 8 }, (_, i) => `A different sentence number ${i}`);
    expect(inferColumns(['Title', 'Notes'], rows('Notes', notes))[1]?.type).toBe('text');
    expect(inferColumns(['Title', 'M'], rows('M', ['1', 'two', '3']))[1]?.type).toBe('select');
  });

  it('reads Notion date forms', () => {
    expect(parseLooseDate('November 20, 2026')).toBe('2026-11-20');
    expect(parseLooseDate('November 5, 2026 9:30 PM')).toBe('2026-11-05T21:30');
    expect(parseLooseDate('2026/11/20')).toBe('2026-11-20');
    expect(parseLooseDate('next week')).toBeNull();
  });
});

const vault = {
  'My Vault/.obsidian/app.json': '{}',
  'My Vault/Notes/Attention.md':
    '---\ntags: [ml, reading]\naliases:\n  - Transformers paper\nstatus: draft\n---\nSee [[Methods]] and [[Transformers paper]] and ![[fig.png]].\n\n#ml #todo',
  'My Vault/Notes/Methods.md': 'Methods body',
  'My Vault/Projects/Projects.md': 'Overview of projects',
  'My Vault/Projects/Survey.md': 'Survey body, back to [[Methods]]',
  'My Vault/Projects/Methods.md': 'A different Methods, nearer to Survey',
  'My Vault/Daily/2026-11-20.md': 'Today',
  'My Vault/attachments/fig.png': new Uint8Array([9]),
  'My Vault/Board.canvas': '{}',
};

describe('parseObsidianVault', () => {
  it('keeps the folder hierarchy, using a note named like its folder as the folder page', async () => {
    const plan = await parseObsidianVault(memoryImportSource(vault));
    const page = (t: string, from?: string) =>
      plan.pages.find(
        (p) => p.title === t && (from === undefined || p.sourcePath.startsWith(from)),
      );
    const folders = plan.pages
      .filter((p) => p.kind === 'folder')
      .map((p) => p.title)
      .sort();
    expect(folders).toEqual(['Daily', 'Notes']);
    const projects = page('Projects');
    expect(projects?.kind).toBe('page');
    expect(projects?.parentKey).toBeNull();
    expect(page('Survey')?.parentKey).toBe(projects?.key);
    expect(page('Attention')?.parentKey).toBe(plan.pages.find((p) => p.title === 'Notes')?.key);
  });

  it('skips the .obsidian settings, reports canvases, and lists attachments', async () => {
    const plan = await parseObsidianVault(memoryImportSource(vault));
    expect(plan.pages.some((p) => p.sourcePath.includes('.obsidian'))).toBe(false);
    expect(plan.unmapped.join(' ')).toContain('Board.canvas');
    expect(plan.attachments.map((a) => a.name)).toEqual(['fig.png']);
  });

  it('reads frontmatter into properties and keeps the body', async () => {
    const plan = await parseObsidianVault(memoryImportSource(vault));
    const attention = plan.pages.find((p) => p.title === 'Attention');
    expect(attention?.properties).toMatchObject({ tags: ['ml', 'reading'], status: 'draft' });
    expect(attention?.markdown).toContain('See [[Methods]]');
    expect(attention?.markdown).not.toContain('---');
  });

  it('resolves wikilinks by title and alias, preferring the nearest note', async () => {
    const plan = await parseObsidianVault(memoryImportSource(vault));
    const key = (path: string) => plan.pages.find((p) => p.sourcePath === path)?.key;
    expect(resolvePageKey(plan, 'Notes/Attention.md', 'Transformers paper', 'wikilink')).toBe(
      key('Notes/Attention.md'),
    );
    expect(resolvePageKey(plan, 'Notes/Attention.md', 'Methods', 'wikilink')).toBe(
      key('Notes/Methods.md'),
    );
    expect(resolvePageKey(plan, 'Projects/Survey.md', 'Methods', 'wikilink')).toBe(
      key('Projects/Methods.md'),
    );
    expect(resolvePageKey(plan, 'Notes/Attention.md', 'Projects/Methods', 'wikilink')).toBe(
      key('Projects/Methods.md'),
    );
    expect(resolvePageKey(plan, 'Notes/Attention.md', 'Missing', 'wikilink')).toBeNull();
  });
});
