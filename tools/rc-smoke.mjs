#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Installs a build on a throwaway machine, starts it, upgrades it over the same library and removes
// it again. Every host the app asks for goes into the report, through a proxy this script runs.
//
//   node tools/rc-smoke.mjs --first release-out --next release-out-next --out smoke
//
// It installs software and uses the real library folder, so it runs on a CI runner only. It does not
// stand in for a person following INSTALL.md: a file built on the machine that runs it carries no
// "from the internet" mark, so SmartScreen and Gatekeeper never ask (docs/qa/rc-checklist.md).

import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { homedir, release, tmpdir, version as osName } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sums, versionFields } from './release.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGE_TITLE = 'Kept across the update';
/** The only hosts an update check may reach: GitHub and where it keeps release files. */
const UPDATE_HOSTS = /^(github\.com|[a-z-]+\.githubusercontent\.com):443$/;

const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : fallback;
};
const first = resolve(option('--first', 'release-out'));
const next = resolve(option('--next', 'release-out-next'));
const out = resolve(option('--out', 'smoke'));

const report = [];
const say = (line) => {
  report.push(line);
  console.log(line);
};
const check = (ok, line) => {
  say(`${ok ? 'pass' : 'FAIL'}: ${line}`);
  if (!ok) process.exitCode = 1;
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (command, args) => spawnSync(command, args, { encoding: 'utf8' });

const asked = [];
function startProxy() {
  const server = createServer((request, response) => {
    asked.push(request.url);
    response.writeHead(502).end();
  });
  server.on('connect', (request, client, head) => {
    asked.push(request.url);
    const [host, port] = request.url.split(':');
    const upstream = connect(Number(port), host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

const file = (folder, suffix) => join(folder, readdirSync(folder).find((n) => n.endsWith(suffix)));
const versionIn = (path) => /Notebarn_(.+?)_(x64|universal)/.exec(path)[1];

function checksum(folder, path, command, args) {
  const printed = run(command, args).stdout.toLowerCase().replaceAll(' ', '');
  const listed = sums(folder)
    .split('\n')
    .find((line) => line.endsWith(path.slice(folder.length + 1)));
  check(printed.includes(listed.slice(0, 64)), `SHA-256 matches SHA256SUMS: ${listed}`);
}

function launch(exe, env) {
  const child = spawn(exe, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (child.output += d));
  return child;
}

async function stop(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') run('taskkill', ['/PID', String(child.pid)]);
  else child.kill('SIGTERM');
  for (let i = 0; i < 40 && child.exitCode === null; i += 1) await sleep(250);
  if (child.exitCode === null) child.kill('SIGKILL');
  await sleep(1500);
}

/** Moves every version field to the next release candidate, so there is something to update to. */
function bump() {
  for (const [path, version] of versionFields()) {
    const later = version.replace(/-rc\.(\d+)$/, (_, n) => `-rc.${Number(n) + 1}`);
    if (later === version) throw new Error(`${path} says ${version}, which is not a release candidate`);
    const text = readFileSync(join(ROOT, path), 'utf8');
    writeFileSync(join(ROOT, path), text.replace(`"${version}"`, `"${later}"`));
  }
  const tauri = join(ROOT, 'apps/desktop/src-tauri');
  spawnSync('cargo', ['update', '--workspace', '--offline'], { cwd: tauri, stdio: 'inherit' });
}

/** Windows: the app's web view answers on a debugging port, so the screens can be driven. */
async function windows(proxyUrl) {
  const need = createRequire(join(ROOT, 'apps/desktop/package.json'));
  const { chromium } = need('@playwright/test');
  const env = {
    ...process.env,
    HTTPS_PROXY: proxyUrl,
    HTTP_PROXY: proxyUrl,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333',
  };
  // The runner is an administrator, and there WebView2 may only take this from the machine.
  run('reg', [
    'add',
    'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments',
    '/v',
    'notebarn.exe',
    '/t',
    'REG_SZ',
    '/d',
    '--remote-debugging-port=9333',
    '/f',
  ]);
  const installed = join(process.env.LOCALAPPDATA, 'Notebarn');
  const exe = join(installed, 'notebarn.exe');
  const library = join(process.env.APPDATA, 'Notebarn');

  const open = async (program) => {
    const app = launch(program, env);
    let browser;
    for (let i = 0; i < 60 && !browser; i += 1) {
      await sleep(1000);
      browser = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null);
    }
    if (!browser) {
      const views = run('powershell', [
        '-NoProfile',
        '-Command',
        "@(Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\").CommandLine",
      ]).stdout;
      say(`web view processes: ${views.slice(0, 1500) || 'none'}`);
      say(`library made: ${existsSync(join(library, 'notebarn.db'))}`);
      throw new Error(`The app did not answer (exit code ${app.exitCode}) ${app.output}`);
    }
    let page;
    for (let i = 0; i < 40 && !page; i += 1) {
      // The hidden quick-capture window is a page too.
      page = browser.contexts()[0].pages().find((p) => !p.url().includes('capture'));
      if (!page) await sleep(250);
    }
    page.setDefaultTimeout(30000);
    await page.getByTestId('help-button').waitFor({ state: 'attached', timeout: 60000 });
    return { app, browser, page };
  };
  const close = async ({ app, browser }) => {
    await browser.close().catch(() => {});
    await stop(app);
  };
  // The box changes once the choice is saved, not at the click itself.
  const setBox = async (box, wanted) => {
    if ((await box.isChecked()) !== wanted) await box.click();
    for (let i = 0; i < 40 && (await box.isChecked()) !== wanted; i += 1) await sleep(250);
    if ((await box.isChecked()) !== wanted) throw new Error(`The setting did not save as ${wanted}`);
  };
  const about = async (page) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await page.getByRole('tab', { name: 'About' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByTestId('updates').waitFor();
    return dialog;
  };

  const setup = file(first, '-setup.exe');
  checksum(first, setup, 'certutil', ['-hashfile', setup, 'SHA256']);
  check(run(setup, ['/S']).status === 0 && existsSync(exe), `installed ${versionIn(setup)} (silent)`);

  let session = await open(exe);
  let { page } = session;
  const welcome = page.getByTestId('welcome-dialog');
  await welcome.waitFor();
  check(!(await welcome.getByRole('checkbox').first().isChecked()), 'update checks start off');
  await welcome.getByRole('button', { name: 'Start empty' }).click();
  await page.getByTestId('tour-offer').getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Add a page' }).first().click({ force: true });
  await page.locator('textarea[placeholder="Untitled"]').fill(PAGE_TITLE);
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type('Written before the update.');
  await sleep(3000);
  check(asked.length === 0, `no request before anything was asked for: [${asked.join(', ')}]`);

  let dialog = await about(page);
  check((await dialog.innerText()).includes(versionIn(setup)), `About shows ${versionIn(setup)}`);
  const updates = dialog.getByTestId('updates');
  await setBox(updates.getByRole('checkbox'), true);
  await updates.getByRole('button', { name: 'Check now' }).click();
  await sleep(15000);
  say(`Check now said: ${(await updates.locator('[aria-live]').innerText()).trim()}`);
  const hosts = [...new Set(asked)];
  check(
    hosts.length > 0 && hosts.every((host) => UPDATE_HOSTS.test(host)),
    `an update check reached only GitHub: [${hosts.join(', ')}]`,
  );
  await setBox(updates.getByRole('checkbox'), false);
  await page.screenshot({ path: join(out, 'windows-about.png') });
  await close(session);

  asked.length = 0;
  const later = file(next, '-setup.exe');
  check(run(later, ['/S']).status === 0, `installed ${versionIn(later)} over it`);
  session = await open(exe);
  page = session.page;
  check((await page.getByTestId('welcome-dialog').count()) === 0, 'the welcome did not come back');
  const kept = page.locator('aside [role="treeitem"]').filter({ hasText: PAGE_TITLE });
  check((await kept.count()) === 1, 'the page written before the update is there');
  dialog = await about(page);
  check((await dialog.innerText()).includes(versionIn(later)), `About shows ${versionIn(later)}`);
  await sleep(5000);
  check(asked.length === 0, `no request after checks were turned off: [${asked.join(', ')}]`);
  await close(session);

  run(join(installed, 'uninstall.exe'), ['/S']);
  for (let i = 0; i < 60 && existsSync(exe); i += 1) await sleep(1000);
  check(!existsSync(exe), 'uninstall removed the program');
  check(existsSync(join(library, 'notebarn.db')), 'uninstall kept the library');

  const zip = file(next, '-portable.zip');
  checksum(next, zip, 'certutil', ['-hashfile', zip, 'SHA256']);
  const folder = join(tmpdir(), 'notebarn-portable-smoke');
  mkdirSync(folder, { recursive: true });
  // Windows' own tar reads zip files; the one in Git for Windows does not.
  run(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', folder]);
  session = await open(join(folder, readdirSync(folder)[0], 'notebarn.exe'));
  page = session.page;
  check(
    (await page.locator('aside [role="treeitem"]').filter({ hasText: PAGE_TITLE }).count()) === 1,
    'the portable copy starts and opens the same library',
  );
  await close(session);
}

/** macOS: the web view cannot be driven from outside, so this checks that it starts and stays up. */
async function mac(proxyUrl) {
  const env = { ...process.env, HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl };
  const app = '/Applications/Notebarn.app';
  const database = join(homedir(), 'Library/Application Support/Notebarn/notebarn.db');
  const query = (sql) => run('sqlite3', [database, sql]).stdout.trim();

  const install = (folder) => {
    const dmg = file(folder, '.dmg');
    checksum(folder, dmg, 'shasum', ['-a', '256', dmg]);
    const volume = join(tmpdir(), `notebarn-volume-${Date.now()}`);
    check(
      run('hdiutil', ['attach', dmg, '-nobrowse', '-mountpoint', volume]).status === 0,
      `opened the disk image of ${versionIn(dmg)}`,
    );
    rmSync(app, { recursive: true, force: true });
    check(run('cp', ['-R', join(volume, 'Notebarn.app'), app]).status === 0, 'copied to Applications');
    run('hdiutil', ['detach', volume]);
    return dmg;
  };
  const startAndLook = async (picture) => {
    const binary = join(app, 'Contents/MacOS', readdirSync(join(app, 'Contents/MacOS'))[0]);
    const child = launch(binary, env);
    await sleep(45000);
    check(child.exitCode === null, 'still running after 45 seconds');
    run('screencapture', ['-x', join(out, picture)]);
    await stop(child);
    check(existsSync(database) && statSync(database).size > 0, 'the library database exists');
    check(query('PRAGMA integrity_check') === 'ok', 'the database passes its integrity check');
    const errors = child.output.split('\n').filter((line) => /panic|ERROR/.test(line));
    say(`log lines with an error: ${errors.length ? errors.join(' | ') : 'none'}`);
  };

  install(first);
  const binary = join(app, 'Contents/MacOS', readdirSync(join(app, 'Contents/MacOS'))[0]);
  say(`architectures: ${run('lipo', ['-archs', binary]).stdout.trim()}`);
  check(run('codesign', ['--verify', '--deep', '--strict', app]).status === 0, 'ad-hoc seal holds');
  // What a browser download adds, to see what Gatekeeper then says.
  run('xattr', ['-w', 'com.apple.quarantine', '0081;00000000;Safari;', app]);
  say(`Gatekeeper on a marked copy: ${run('spctl', ['--assess', '-vv', app]).stderr.trim()}`);
  run('xattr', ['-dr', 'com.apple.quarantine', app]);

  await startAndLook('macos-first.png');
  const workspace = query('SELECT id FROM workspace ORDER BY id');
  check(workspace !== '', 'the first start made a workspace');
  check(asked.length === 0, `no request on the first start: [${asked.join(', ')}]`);

  install(next);
  await startAndLook('macos-upgraded.png');
  check(query('SELECT id FROM workspace ORDER BY id') === workspace, 'the same library after the update');
  check(asked.length === 0, `no request after the update: [${asked.join(', ')}]`);

  rmSync(app, { recursive: true, force: true });
  check(existsSync(database), 'removing the app kept the library');
}

if (!process.env.CI) {
  console.error('tools/rc-smoke.mjs installs the app and uses the real library folder: CI only.');
  process.exit(1);
}
if (process.argv.includes('--bump')) {
  bump();
  process.exit(0);
}
mkdirSync(out, { recursive: true });
const proxy = await startProxy();
say(`${osName()} ${release()} (${process.arch})`);
try {
  const smoke = process.platform === 'win32' ? windows : mac;
  await smoke(`http://127.0.0.1:${proxy.address().port}`);
} catch (error) {
  check(false, error.message.split('\n').slice(0, 6).join(' '));
}
writeFileSync(join(out, 'report.txt'), `${report.join('\n')}\n`);
process.exit(process.exitCode ?? 0);
