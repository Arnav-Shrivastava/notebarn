// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { strToU8, zipSync } from 'fflate';

const hex = (c: string) => c.repeat(32);
export const HUB = hex('a');
export const LIT = hex('b');
export const LIST = hex('c');
const PAPER_A = hex('d');
const PAPER_B = hex('e');

// A one-pixel PNG, so images are real files.
export const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

/** A Notion "Markdown & CSV" export: nested pages, a database with row pages, an image. */
export function notionZip(): Buffer {
  const files: Record<string, Uint8Array> = {
    [`Export-2026/Research Hub ${HUB}.md`]: strToU8(
      `# Research Hub\n\nStart with [Literature Notes](Research%20Hub%20${HUB}/Literature%20Notes%20${LIT}.md).\n\n![chart](Research%20Hub%20${HUB}/chart.png)\n\nAlso see [the reading list](Reading%20List%20${LIST}.md) and **bold** with $x^2$.\n\n- first\n- second\n  - nested\n\n- [ ] a task\n- [x] a finished task\n`,
    ),
    [`Export-2026/Research Hub ${HUB}/Literature Notes ${LIT}.md`]: strToU8(
      `# Literature Notes\n\nBack to the [hub](../Research%20Hub%20${HUB}.md).\n\n| Paper | Year |\n| --- | --- |\n| Attention | 2017 |\n`,
    ),
    [`Export-2026/Research Hub ${HUB}/chart.png`]: PNG,
    [`Export-2026/Reading List ${LIST}_all.csv`]: strToU8(
      [
        'Name,Status,Year,Read,Link,Tags,Due,Related',
        `Paper A,Read,2017,Yes,https://example.org/a,"ml, nlp","November 20, 2026",Paper B (Reading%20List%20${LIST}/Paper%20B%20${PAPER_B}.md)`,
        'Paper B,Reading,2015,No,https://example.org/b,"ml, vision","December 1, 2026",',
        'Paper C,Read,2016,Yes,https://example.org/c,"nlp, theory","January 3, 2027",',
      ].join('\n'),
    ),
    [`Export-2026/Reading List ${LIST}/Paper A ${PAPER_A}.md`]: strToU8(
      '# Paper A\n\nStatus: Read\nYear: 2017\n\nMy notes on paper A.',
    ),
    [`Export-2026/Reading List ${LIST}/Paper B ${PAPER_B}.md`]: strToU8(
      '# Paper B\n\nStatus: Reading\n\nNotes on B.',
    ),
    [`Export-2026/Archive/Old idea ${hex('f')}.md`]: strToU8(
      '# Old idea\n\nAn idea kept for later.',
    ),
  };
  return Buffer.from(zipSync(files));
}

/** An Obsidian vault on disk, including the `.obsidian` folder and a canvas. */
export function writeVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'notebarn-vault-'));
  const vault = join(root, 'My Vault');
  const write = (path: string, content: string | Uint8Array) => {
    const full = join(vault, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  };
  write('.obsidian/app.json', '{}');
  write(
    'Notes/Attention.md',
    '---\ntags: [ml, reading]\naliases:\n  - Transformers paper\nstatus: draft\n---\nSee [[Methods]] and [[Transformers paper|the paper]] and ![[fig.png]].\n\n> [!tip] Remember\n> Read the appendix.\n\n#ml #todo\n',
  );
  write('Notes/Methods.md', 'Methods body with `code` and a [web link](https://example.org).');
  write('Projects/Projects.md', 'Overview of projects. Next: [[Survey]]');
  write('Projects/Survey.md', 'Survey body, back to [[Methods]] and [[Missing note]].');
  write('Projects/Methods.md', 'A different Methods, nearer to Survey');
  write('Daily/2026-11-20.md', '- [ ] write\n- [x] read');
  write('attachments/fig.png', PNG);
  write('Board.canvas', '{}');
  return vault;
}
