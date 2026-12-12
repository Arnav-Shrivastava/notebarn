// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Writes THIRD_PARTY_LICENSES: every third-party package, font, model, data file and style that a
 * Notebarn installer contains, with the licence texts. The file is committed, copied into the
 * installers and shown in the app (Settings, About).
 *
 *   node tools/third-party-licenses.mjs           write the file
 *   node tools/third-party-licenses.mjs --check   fail if it no longer matches the lock files
 *
 * The package lists come from Cargo and pnpm, so a new dependency appears by itself. What neither
 * knows about (fonts, the model, C libraries compiled in) is listed in `BUNDLED` below.
 *
 * Needs the dependencies installed (`pnpm install`); Cargo fetches missing crates itself.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = join(ROOT, 'THIRD_PARTY_LICENSES');
const MANIFEST = 'apps/desktop/src-tauri/Cargo.toml';
const TARGETS = ['x86_64-pc-windows-msvc', 'aarch64-apple-darwin', 'x86_64-apple-darwin'];
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense|copyright)/i;

/**
 * Listed by pnpm as production dependencies but not in any installer: pdf.js asks for a canvas
 * library when it runs under Node. The app runs it in the system web view, which has its own.
 */
const NOT_SHIPPED_NPM = /^@napi-rs\/canvas/;

/**
 * Packages whose package.json names no licence, with the licence read from their licence file.
 * pnpm only guesses it where the file system ignores case, so the guess is not used.
 */
const NAMED_HERE = { 'khroma@2.1.0': 'MIT' };

/** For a package that ships no licence file: the licence we take it under, first match wins. */
const TEMPLATES = ['Apache-2.0', 'MIT', 'BSD-3-Clause', 'MPL-2.0', '0BSD'];

/** Everything in the installers that no package manager lists. */
const BUNDLED = [
  {
    name: 'Inter (font)',
    licence: 'SIL Open Font License 1.1',
    source: 'https://github.com/rsms/inter',
    note: 'Interface font, bundled as woff2.',
    texts: ['packages/ui/src/fonts/OFL-Inter.txt'],
  },
  {
    name: 'Source Serif 4 (font)',
    licence: 'SIL Open Font License 1.1, Reserved Font Name "Source"',
    source: 'https://github.com/adobe-fonts/source-serif',
    note: 'Interface font and the font of exported PDF files, which embed the letters they use.',
    texts: ['apps/desktop/src-tauri/resources/fonts/OFL-SourceSerif4.txt'],
  },
  {
    name: 'JetBrains Mono (font)',
    licence: 'SIL Open Font License 1.1',
    source: 'https://github.com/JetBrains/JetBrainsMono',
    note: 'Code font in the interface and in exported PDF files.',
    texts: ['apps/desktop/src-tauri/resources/fonts/OFL-JetBrainsMono.txt'],
  },
  {
    name: 'Lucide icons',
    licence: 'ISC; some icons derive from Feather (MIT)',
    source: 'https://github.com/lucide-icons/lucide',
    note: 'Interface icons, from the lucide-react package listed under npm packages.',
    texts: [],
  },
  {
    name: 'BAAI bge-small-en-v1.5 (embedding model)',
    licence: 'MIT',
    source: 'https://huggingface.co/BAAI/bge-small-en-v1.5',
    note:
      'Runs search by meaning on your computer. Files onnx/model.onnx and tokenizer.json at ' +
      'revision 5c38ec7c405ec4b44b94cc5a9bb96e735b38267a, unchanged. The model card states ' +
      '"license: mit"; the repository has no separate licence file.',
    template: { id: 'MIT', holders: 'the Beijing Academy of Artificial Intelligence (BAAI)' },
  },
  {
    name: 'Tesseract OCR 5.5.5',
    licence: 'Apache-2.0',
    source: 'https://github.com/tesseract-ocr/tesseract',
    note: 'Reads scanned pages. Compiled into the program, unchanged.',
    texts: ['tools/licenses/Apache-2.0.txt'],
  },
  {
    name: 'Tesseract English data (eng.traineddata, tessdata_fast)',
    licence: 'Apache-2.0',
    source: 'https://github.com/tesseract-ocr/tessdata_fast',
    note: 'Embedded in the program, unchanged.',
    texts: ['tools/licenses/Apache-2.0.txt'],
  },
  {
    name: 'Leptonica 1.87.0',
    licence: 'BSD-2-Clause',
    source: 'https://github.com/DanBloomberg/leptonica',
    note: 'Image handling for Tesseract. Compiled into the program, unchanged.',
    texts: ['tools/licenses/leptonica.txt'],
  },
  {
    name: 'SQLite',
    licence: 'Public domain',
    source: 'https://sqlite.org/copyright.html',
    note: 'The database, compiled into the program by the libsqlite3-sys crate.',
    texts: [],
  },
  {
    name: 'Microsoft WebView2 loader (Windows only)',
    licence: 'BSD-3-Clause',
    source: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
    note:
      'Linked into the Windows program by the webview2-com-sys crate. The WebView2 Runtime ' +
      'itself is a Windows component: Microsoft installs it under its own terms.',
    texts: ['tools/licenses/webview2-loader.txt'],
  },
  {
    name: 'Rust standard library',
    licence: 'Apache-2.0 OR MIT',
    source: 'https://github.com/rust-lang/rust',
    note: 'Linked into the program.',
    texts: ['tools/licenses/Apache-2.0.txt'],
  },
  {
    name: 'Citation Style Language styles and locales',
    licence: 'Creative Commons Attribution-ShareAlike 3.0, https://creativecommons.org/licenses/by-sa/3.0/',
    source:
      'https://github.com/citation-style-language/styles (commit df0f8b62d64dccc09ccf4ce1a315ebd5c475310b) ' +
      'and https://github.com/citation-style-language/locales (commit 1d8cae8dcf374f0afc637d4b2085ccba99efde97)',
    note:
      'Shipped unchanged as separate data files in resources/csl/; not part of the program. ' +
      'Each file names its authors and contributors in its <info> section.',
    texts: [],
  },
];

const OPENING = `THIRD-PARTY SOFTWARE AND DATA IN NOTEBARN

Notebarn is free software under the GNU General Public License, version 3 or later (see LICENSE).
It includes the work of other people, listed here with the licences that apply to it. Each of
those parts stays under its own licence.

Where a part offers a choice of licences, Notebarn uses it as follows:
  - "MIT OR Apache-2.0" and similar: under the Apache License 2.0 or the MIT License.
  - dompurify (MPL-2.0 OR Apache-2.0): under the Apache License 2.0.
  - elkjs (EPL-2.0 OR GPL-3.0-or-later): under GPL-3.0-or-later.

Parts under the Mozilla Public License 2.0 are used unchanged. Their source code is available at
the address listed with each of them.

This file is generated by tools/third-party-licenses.mjs. Do not edit it by hand.
`;

function read(path) {
  return readFileSync(path, 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    ...options,
  });
}

function crates() {
  const shipped = new Set();
  for (const target of TARGETS) {
    const tree = run('cargo', [
      ...['tree', '--manifest-path', MANIFEST, '--locked', '--target', target],
      ...['-e', 'normal', '--prefix', 'none', '--format', '{p}'],
    ]);
    for (const line of tree.split('\n')) {
      const [name, version] = line.split(' ');
      if (version) shipped.add(`${name}@${version.slice(1)}`);
    }
  }
  const metadata = JSON.parse(
    run('cargo', ['metadata', '--manifest-path', MANIFEST, '--locked', '--format-version', '1']),
  );
  const root = metadata.resolve.root;
  return metadata.packages
    .filter((p) => p.id !== root && shipped.has(`${p.name}@${p.version}`))
    .map((p) => ({
      name: p.name,
      version: p.version,
      licence: p.license ?? 'see its licence file',
      source: p.repository ?? `https://crates.io/crates/${p.name}/${p.version}`,
      holders: p.authors.map((a) => a.replace(/\s*<[^>]*>/, '')).join(', '),
      directory: dirname(p.manifest_path),
    }));
}

function npmPackages() {
  // The trailing dots take in what the workspace packages the app uses depend on.
  const command = 'pnpm --filter desktop... licenses list --prod --json';
  const listed = JSON.parse(run(command, [], { shell: true }));
  return Object.values(listed)
    .flat()
    .filter((p) => !NOT_SHIPPED_NPM.test(p.name))
    .flatMap((p) =>
      p.versions.map((version, index) => ({
        name: p.name,
        version,
        licence: npmLicence(p, version, p.paths[index]),
        source: `https://www.npmjs.com/package/${p.name}/v/${version}`,
        holders: typeof p.author === 'string' ? p.author : '',
        directory: p.paths[index],
      })),
    );
}

function npmLicence(listed, version, directory) {
  const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  if (typeof manifest.license === 'string') return listed.license;
  const named = NAMED_HERE[`${listed.name}@${version}`];
  if (named) return named;
  throw new Error(
    `${listed.name} ${version} names no licence. Read its licence file and add it to NAMED_HERE.`,
  );
}

function licenceTexts(entry) {
  const files = existsSync(entry.directory)
    ? readdirSync(entry.directory, { withFileTypes: true })
        .filter((file) => file.isFile() && LICENSE_FILE.test(file.name))
        .map((file) => file.name)
        .sort()
    : [];
  if (files.length > 0) return files.map((file) => read(join(entry.directory, file)));

  const id = TEMPLATES.find((candidate) => entry.licence.includes(candidate));
  if (!id) throw new Error(`No licence text for ${entry.name} ${entry.version} (${entry.licence})`);
  const holders = entry.holders || `the authors of ${entry.name}`;
  return [template(id, holders)];
}

function template(id, holders) {
  if (id === 'MPL-2.0') return read(join(ROOT, 'tools/licenses/MPL-2.0.txt'));
  return read(join(ROOT, `tools/licenses/${id}.txt`)).replace('{holders}', holders);
}

const byName = (a, b) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : 1;

export function build() {
  /** One entry per distinct text, with everything it applies to. */
  const texts = new Map();
  const add = (text, appliesTo) => {
    const key = createHash('sha256').update(text.replace(/\s+/g, ' ')).digest('hex');
    if (!texts.has(key)) texts.set(key, { text, appliesTo: new Set() });
    texts.get(key).appliesTo.add(appliesTo);
  };

  const out = [OPENING, section('1. Bundled components')];
  for (const part of BUNDLED) {
    out.push(
      `${part.name}\n  Licence: ${part.licence}\n  Source: ${part.source}\n  ${part.note}`,
      '',
    );
    for (const file of part.texts ?? []) add(read(join(ROOT, file)), part.name);
    if (part.template) add(template(part.template.id, part.template.holders), part.name);
  }

  const lists = [
    ['2. Rust crates compiled into the program', crates()],
    ['3. JavaScript packages in the interface', npmPackages()],
  ];
  for (const [title, entries] of lists) {
    out.push(section(`${title} (${entries.length})`));
    for (const entry of entries.sort(byName)) {
      const label = `${entry.name} ${entry.version}`;
      out.push(`${label}\n  Licence: ${entry.licence}\n  Source: ${entry.source}`);
      for (const text of licenceTexts(entry)) add(text, label);
    }
  }

  out.push('', section('4. Licence texts'));
  for (const { text, appliesTo } of texts.values()) {
    out.push(`${'-'.repeat(78)}\nApplies to: ${[...appliesTo].join(', ')}\n${'-'.repeat(78)}`);
    out.push('', text, '');
  }
  return `${out.join('\n')}\n`;
}

function section(title) {
  return `\n${'='.repeat(78)}\n${title}\n${'='.repeat(78)}\n`;
}

/** The installers must carry both texts; this is the list Tauri bundles them from. */
function missingFromInstaller() {
  const config = JSON.parse(readFileSync(join(ROOT, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const bundled = Object.values(config.bundle.resources);
  return ['LICENSE', 'THIRD_PARTY_LICENSES'].filter((name) => !bundled.includes(name));
}

function main() {
  const missing = missingFromInstaller();
  if (missing.length > 0) {
    console.error(`tauri.conf.json does not put ${missing.join(' and ')} in the installers.`);
    process.exitCode = 1;
    return;
  }
  const built = build();
  if (!process.argv.includes('--check')) {
    writeFileSync(OUTPUT, built);
    console.log(`THIRD_PARTY_LICENSES written (${Math.round(built.length / 1024)} KB).`);
    return;
  }
  const committed = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (committed === built) {
    console.log('THIRD_PARTY_LICENSES matches the dependencies.');
    return;
  }
  console.error(
    'THIRD_PARTY_LICENSES is out of date. Run: node tools/third-party-licenses.mjs and commit it.',
  );
  report('Only in the committed file', committed, built);
  report('Only in a fresh run', built, committed);
  process.exitCode = 1;
}

/** The first few lines one text has and the other lacks, so a failure says what changed. */
function report(title, text, other) {
  const known = new Set(other.split('\n'));
  const lines = text.split('\n').filter((line) => !known.has(line));
  if (lines.length === 0) return;
  console.error(`${title} (${lines.length} lines):`);
  for (const line of lines.slice(0, 20)) console.error(`  ${line.slice(0, 200)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
