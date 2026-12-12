#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Makes the pictures for the user guide from the running app, in the sample workspace only.
//
//   pnpm guide:screenshots                 every picture: each one from the source named by its
//                                          "target" in images.json (default: the real desktop app,
//                                          from the debug build; "web" for the pictures that must
//                                          not use the real app, see the docs)
//   pnpm guide:screenshots --target web    only the browser stand-in, starting the dev server
//   pnpm guide:screenshots --target app    only the real desktop app (Windows only)
//   pnpm guide:screenshots --check         lists pictures older than the app version
//
// See docs/guide-screenshots.md for what it does, what it refuses to do and how to capture by hand
// where it cannot.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureExtras } from './extra.mjs';
import {
  checkDefinitions,
  currentIdentity,
  findPersonalText,
  imageFileName,
  manifestEntry,
  namesFor,
  pngSize,
  scanPng,
  staleImages,
} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const desktop = path.join(root, 'apps', 'desktop');
const config = JSON.parse(
  fs.readFileSync(path.join(root, 'packages/guide-content/src/images.json'), 'utf8'),
);
const appVersion = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8')).version;

function parseArgs(argv) {
  const args = {
    target: 'all',
    out: path.join(root, 'docs', 'guide', 'images'),
    themes: ['light', 'dark'],
    only: null,
    check: false,
    exe: null,
    cdp: null,
    url: 'http://127.0.0.1:1420',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, inline] = argv[i].split('=');
    const value = () => inline ?? argv[++i];
    if (flag === '--target') args.target = value();
    else if (flag === '--out') args.out = path.resolve(value());
    else if (flag === '--themes') args.themes = value().split(',');
    else if (flag === '--only') args.only = value().split(',');
    else if (flag === '--exe') args.exe = path.resolve(value());
    else if (flag === '--cdp') args.cdp = value();
    else if (flag === '--url') args.url = value();
    else if (flag === '--check') args.check = true;
    else throw new Error(`Unknown option ${flag}`);
  }
  return args;
}

const readManifest = (dir) => {
  const file = path.join(dir, 'images.json');
  if (!fs.existsSync(file)) return { appVersion, target: null, images: [] };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};

function check(args) {
  const problems = checkDefinitions(config);
  if (problems.length) {
    console.error(`The image list has problems:\n- ${problems.join('\n- ')}`);
    return 1;
  }
  const stale = staleImages({
    manifest: readManifest(args.out).images,
    definitions: config.images,
    themes: args.themes,
    appVersion,
    exists: (file) => fs.existsSync(path.join(args.out, file)),
  });
  if (stale.length === 0) {
    console.log(`All guide pictures are for Notebarn ${appVersion}.`);
    return 0;
  }
  console.log(`These guide pictures need to be made again (app version ${appVersion}):`);
  for (const item of stale) console.log(`- ${item.image}: ${item.reason}`);
  console.log('Run: pnpm guide:screenshots');
  return 1;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(url, what, ms = 90000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status < 500) return;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  throw new Error(`${what} did not start at ${url}`);
}

/** Starts what the pictures are taken from, and returns how to stop it. */
async function launch(args, playwright) {
  const cleanup = [];
  if (args.target === 'web') {
    let started = null;
    try {
      await waitFor(args.url, 'the dev server', 1500);
    } catch {
      started = spawn('pnpm', ['exec', 'vite', '--host', '127.0.0.1', '--port', '1420', '--strictPort'], {
        cwd: desktop,
        shell: true,
        stdio: 'ignore',
      });
      cleanup.push(() => started.kill());
      await waitFor(args.url, 'the dev server');
    }
    const browser = await playwright.chromium.launch();
    cleanup.push(() => browser.close());
    const context = await browser.newContext({
      viewport: { width: config.viewport.width, height: config.viewport.height },
      deviceScaleFactor: config.viewport.scale,
    });
    const page = await context.newPage();
    await page.goto(`${args.url}/?fresh=1`);
    return { page, cleanup, cdp: null };
  }

  if (process.platform !== 'win32' && !args.cdp) {
    throw new Error(
      'The real app can only be driven on Windows, where its web view can be reached. ' +
        'On macOS and Linux, capture by hand: see docs/guide-screenshots.md (the checklist).',
    );
  }
  let endpoint = args.cdp;
  if (!endpoint) {
    if (!args.exe || !fs.existsSync(args.exe)) {
      throw new Error('Give --exe <path to a built notebarn.exe>, or --cdp <address of a running one>.');
    }
    // A blank library in a folder of its own, so nothing of anyone's is opened.
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'notebarn-guide-'));
    const webview = fs.mkdtempSync(path.join(os.tmpdir(), 'notebarn-guide-webview-'));
    const port = 9333;
    // Something else answering on this port would be driven instead of the app we start.
    const taken = await fetch(`http://127.0.0.1:${port}/json/version`).then(
      () => true,
      () => false,
    );
    if (taken) {
      throw new Error(`Port ${port} is already in use, perhaps by an earlier run. Close it and retry.`);
    }
    const child = spawn(args.exe, [], {
      env: {
        ...process.env,
        NOTEBARN_DATA_DIR: data,
        WEBVIEW2_USER_DATA_FOLDER: webview,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      },
      stdio: 'ignore',
    });
    // Run in reverse: the app is stopped first, then its folders are removed.
    cleanup.push(async () => {
      await sleep(1500);
      fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      fs.rmSync(webview, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    });
    // The app starts web view processes of its own: stop the whole tree, only what we started.
    cleanup.push(() => {
      if (process.platform === 'win32' && child.pid) {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        child.kill();
      }
    });
    endpoint = `http://127.0.0.1:${port}`;
    await waitFor(`${endpoint}/json/version`, 'the app');
  }
  const browser = await playwright.chromium.connectOverCDP(endpoint);
  cleanup.push(() => browser.close());
  const context = browser.contexts()[0];
  let page = context?.pages()[0];
  const end = Date.now() + 30000;
  while (!page && Date.now() < end) {
    await sleep(300);
    page = browser.contexts()[0]?.pages()[0];
  }
  if (!page) throw new Error('The app has no window to take pictures of.');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: config.viewport.width,
    height: config.viewport.height,
    deviceScaleFactor: config.viewport.scale,
    mobile: false,
  });
  return { page, cleanup, cdp };
}

// ---- Helpers that act on the page ------------------------------------------------------------

// The tour's card and ring, and the passing notices (such as "reading your PDFs"), are left out
// of the guide pictures that are about something else.
const HIDE_TOUR = `
  [data-tour-card], [data-testid="tour-spotlight"], [data-radix-toast-viewport],
  [role="region"][aria-label^="Notifications"], li[data-state][role="status"] {
    visibility: hidden !important;
  }
`;

async function hideTour(page) {
  await page.evaluate((css) => {
    const style = document.createElement('style');
    style.id = 'guide-hide-tour';
    style.textContent = css;
    document.head.appendChild(style);
    document.documentElement.dataset.guideWasRunning = document.documentElement.hasAttribute(
      'data-tour-running',
    )
      ? '1'
      : '';
    // Settings sits to one side while the tour is on; a guide picture shows it centred.
    document.documentElement.removeAttribute('data-tour-running');
  }, HIDE_TOUR);
}

async function showTour(page) {
  await page.evaluate(() => {
    document.getElementById('guide-hide-tour')?.remove();
    if (document.documentElement.dataset.guideWasRunning) {
      document.documentElement.setAttribute('data-tour-running', '');
    }
  });
}

/** Replaces anything personal that is on screen with an ellipsis, then checks nothing is left. */
async function maskPersonal(page, identity) {
  const patterns = [];
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const home of [identity.home, identity.home.replaceAll('\\', '/')]) {
    if (home) patterns.push(escape(home));
  }
  if (identity.username && identity.username.length >= 3) patterns.push(escape(identity.username));
  patterns.push('[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}');
  patterns.push('\\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{12,})\\b');
  await page.evaluate((sources) => {
    const regexes = sources.map((source) => new RegExp(source, 'gi'));
    const clean = (text) => regexes.reduce((out, re) => out.replace(re, '…'), text);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const cleaned = clean(node.textContent ?? '');
      if (cleaned !== node.textContent) node.textContent = cleaned;
    }
    for (const element of document.querySelectorAll('*')) {
      for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'value']) {
        const value = element.getAttribute(name);
        if (value) {
          const cleaned = clean(value);
          if (cleaned !== value) element.setAttribute(name, cleaned);
        }
      }
    }
  }, patterns);
  const left = await page.evaluate(() => {
    const parts = [document.body.innerText];
    for (const input of document.querySelectorAll('input, textarea')) parts.push(input.value);
    return parts.join('\n');
  });
  const found = findPersonalText(left, identity);
  if (found.length > 0) {
    throw new Error(`Personal details are still on screen (${found.join(', ')}); nothing was saved.`);
  }
}

/** Draws numbered boxes over the controls a picture talks about. */
async function annotate(page, annotations) {
  const missing = await page.evaluate((items) => {
    const lost = [];
    items.forEach((item, index) => {
      const candidates = item.text
        ? [...document.querySelectorAll('button, a, [role="tab"]')].filter(
            (el) => (el.textContent ?? '').trim() === item.text,
          )
        : [...document.querySelectorAll(item.selector)];
      const target = candidates.find((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      });
      if (!target) {
        lost.push(item.selector ?? item.text);
        return;
      }
      const box = target.getBoundingClientRect();
      const frame = document.createElement('div');
      frame.dataset.guideAnnotation = '';
      Object.assign(frame.style, {
        position: 'fixed',
        left: `${box.left - 4}px`,
        top: `${box.top - 4}px`,
        width: `${box.width + 8}px`,
        height: `${box.height + 8}px`,
        border: '3px solid #b42318',
        borderRadius: '8px',
        zIndex: '2147483647',
        pointerEvents: 'none',
        boxSizing: 'border-box',
      });
      const badge = document.createElement('span');
      badge.textContent = String(index + 1);
      Object.assign(badge.style, {
        position: 'absolute',
        left: '-14px',
        top: '-14px',
        width: '24px',
        height: '24px',
        borderRadius: '12px',
        background: '#b42318',
        color: '#ffffff',
        font: '700 14px/24px system-ui, sans-serif',
        textAlign: 'center',
      });
      frame.appendChild(badge);
      document.body.appendChild(frame);
    });
    return lost;
  }, annotations);
  if (missing.length > 0) {
    throw new Error(`Cannot mark ${missing.join(', ')}: it is not on screen. Fix the list in images.json.`);
  }
}

const clearAnnotations = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-guide-annotation]')) el.remove();
  });

/** Shows the screen in a theme for a moment, without changing the person's setting. */
async function setTheme(page, theme) {
  await page.emulateMedia({ colorScheme: theme });
  await page.evaluate((name) => document.documentElement.setAttribute('data-theme', name), theme);
}

/** Never take a picture of anyone's own library. */
async function assertSample(page, what) {
  const inSample = await page
    .getByTestId('tour-sample-banner')
    .isVisible()
    .catch(() => false);
  if (!inSample) {
    throw new Error(
      `${what}: the sample workspace is not the one open. The tool will not take a picture of a ` +
        'library that is not the sample.',
    );
  }
}

// ---- The pictures ------------------------------------------------------------------------------

async function run(args) {
  const problems = checkDefinitions(config);
  if (problems.length) throw new Error(`The image list has problems:\n- ${problems.join('\n- ')}`);
  const createRequireFromDesktop = createRequire(path.join(desktop, 'package.json'));
  const playwright = createRequireFromDesktop('@playwright/test');
  const identity = currentIdentity();
  fs.mkdirSync(args.out, { recursive: true });

  const { page, cleanup, cdp } = await launch(args, playwright);
  const wanted = (name) => !args.only || args.only.includes(name);
  const made = [];

  const capture = async (name) => {
    if (!wanted(name)) return;
    const definition = config.images.find((image) => image.name === name);
    if (!definition) throw new Error(`${name} is not in images.json`);
    await assertSample(page, name);
    for (const theme of args.themes) {
      await setTheme(page, theme);
      await sleep(450);
      await annotate(page, definition.annotations ?? []);
      await maskPersonal(page, identity);
      const file = path.join(args.out, imageFileName(name, theme));
      // The real app's window has the computer's own scaling, so its picture is asked for at the
      // fixed size directly.
      const buffer = cdp
        ? Buffer.from(
            (
              await cdp.send('Page.captureScreenshot', {
                format: 'png',
                clip: {
                  x: 0,
                  y: 0,
                  width: config.viewport.width,
                  height: config.viewport.height,
                  // The window already renders at the fixed pixel ratio (see launch).
                  scale: 1,
                },
              })
            ).data,
            'base64',
          )
        : await page.screenshot({ type: 'png' });
      const size = pngSize(buffer);
      if (size.width !== config.viewport.width * config.viewport.scale) {
        throw new Error(`${name}: the picture is ${size.width} pixels wide, not the fixed size.`);
      }
      const bad = scanPng(buffer, identity);
      if (bad.length > 0) throw new Error(`${name}: ${bad.join('; ')}`);
      fs.writeFileSync(file, buffer);
      await clearAnnotations(page);
      made.push(manifestEntry({
          definition,
          theme,
          appVersion,
          size,
          scale: config.viewport.scale,
          target: args.target,
        }));
      console.log(`  ${imageFileName(name, theme)}`);
    }
    await setTheme(page, 'light');
  };

  const card = page.getByTestId('tour-card');
  const step = async (id) => {
    for (let guard = 0; guard < 9; guard += 1) {
      if ((await card.getAttribute('data-step')) === id) return;
      await page.getByTestId('tour-next').click();
      await sleep(250);
    }
    throw new Error(`The tour never reached the ${id} step.`);
  };
  const showMe = async () => {
    await page.getByTestId('tour-show-me').click();
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="tour-card"] [data-goal][data-done="false"]'),
      null,
      { timeout: 30000 },
    );
  };
  const quiet = async (work) => {
    await hideTour(page);
    try {
      await work();
    } finally {
      await showTour(page);
    }
  };

  try {
    // A blank profile: the welcome is the first thing, and the only library is empty.
    const welcome = page.getByTestId('welcome-dialog');
    await welcome.waitFor({ timeout: 30000 }).catch(async () => {
      const where = await page.evaluate(() => `${location.href} | ${document.body.innerText.slice(0, 120)}`).catch(() => 'unreadable');
      console.error(`  (the window shows: ${where})`);
      throw new Error(
        'This is not a blank profile (the first-run welcome did not appear). The tool only works ' +
          'from a blank library, so it can never photograph anyone\'s own.',
      );
    });
    if (args.target === 'app') {
      // This is a blank profile of the tool's own, so it can switch the public lookups off in
      // it: the check picture is then made without anything leaving the computer.
      await page.evaluate(async () => {
        const ipc = window.__notebarn_ipc;
        const settings = await ipc.getResolverSettings();
        const off = Object.fromEntries(Object.keys(settings.providerEnabled).map((k) => [k, false]));
        await ipc.saveResolverSettings({ ...settings, providerEnabled: off });
      });
    }
    await welcome.getByRole('button', { name: 'Start empty' }).click();
    await page
      .getByTestId('tour-offer')
      .getByRole('button', { name: 'Start the tour' })
      .click();
    await card.waitFor({ timeout: 30000 });
    await page.getByTestId('tour-sample-banner').waitFor();
    await sleep(900);
    await capture('onboarding-tour');

    // Library: the Add item window.
    await quiet(async () => {
      if (wanted('library-import')) {
        await page.locator('[data-tour="library-add"]').first().click();
        await page.getByRole('dialog').waitFor();
        await sleep(400);
        await capture('library-import');
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'detached' });
      }
    });

    await step('reader');
    await showMe();
    await sleep(4000);
    await quiet(() => capture('reader-highlight'));

    await step('canvas');
    await showMe();
    await sleep(1500);
    await quiet(() => capture('canvas-connect'));

    await step('cite');
    await showMe();
    await sleep(1500);
    await quiet(() => capture('citations-insert'));

    await step('check');
    await page.getByTestId('tour-show-me').click();
    const dialog = page.getByTestId('check-references-dialog');
    await dialog.getByTestId('verify-plan').waitFor();
    if (args.target === 'app') {
      const asksTheNetwork = await page.evaluate(async () => {
        const ipc = window.__notebarn_ipc;
        const ws = (await ipc.listWorkspaces()).find((w) => w.slug.startsWith('notebarn-tour-sample'));
        const ids = (await ipc.listItems(ws.id)).map((item) => item.id);
        const plan = await ipc.planVerification(ids);
        return plan.loads.some((load) => !load.switchedOff && load.requests > 0);
      });
      if (asksTheNetwork) {
        throw new Error(
          'Checking would ask public services. The tool never sends anything: switch online ' +
            'lookups off, or leave this picture out with --only.',
        );
      }
    }
    await dialog.getByTestId('verify-start').click();
    await dialog.getByTestId('verify-finished').waitFor({ timeout: 60000 });
    const later = page.getByTestId('offer-no');
    if (await later.isVisible().catch(() => false)) await later.click();
    await dialog.getByTestId('verify-view-results').click();
    await page.getByTestId('verification-results').waitFor();
    await sleep(600);
    if (await page.getByTestId('verification-results-empty').isVisible().catch(() => false)) {
      // A picture of an empty list teaches nothing. The real app, with lookups switched off,
      // lists each reference as "could not check", with the reason.
      console.warn(
        '  verify-results: nothing to show here (the stand-in finds nothing to flag), so no ' +
          'picture was made. Take it with --target app.',
      );
    } else {
      await quiet(() => capture('verify-results'));
    }
    await page.keyboard.press('Escape');

    await step('backups');
    await showMe();
    await sleep(1000);
    await quiet(() => capture('backup-restore'));

    await step('ai');
    await showMe();
    if (wanted('ai-settings')) {
      await page.getByTestId('ai-key-state').waitFor();
      const keyState = (await page.getByTestId('ai-key-state').textContent()) ?? '';
      if (!/no key/i.test(keyState)) {
        throw new Error(
          'A key is saved on this computer, so the AI settings picture would say so. Take this one ' +
            'on a computer, or a profile, with no key saved. Nothing was written for ai-settings.',
        );
      }
      await sleep(500);
      await quiet(() => capture('ai-settings'));

    }

    await page.getByTestId('tour-next').click();
    await page.getByTestId('tour-finished').waitFor();
    await page.getByTestId('tour-finished').getByRole('button', { name: 'Done' }).click();
    await page.keyboard.press('Escape');

    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+/' : 'Control+/');
    await page.getByTestId('shortcuts-sheet').waitFor();
    await sleep(400);
    await capture('shortcuts-sheet');
    await page.keyboard.press('Escape');
    await sleep(400);

    await captureExtras({ page, capture, quiet, wanted, sleep });
  } finally {
    for (const undo of cleanup.reverse()) {
      try {
        await undo();
      } catch {
        // already closed
      }
    }
  }

  // The manifest: what was made now, with what was made before for the pictures not redone.
  const previous = readManifest(args.out);
  const kept = previous.images.filter((entry) => !made.some((m) => m.image === entry.image));
  const manifest = {
    appVersion,
    target: args.target,
    viewport: config.viewport,
    images: [...kept, ...made].sort((a, b) => a.image.localeCompare(b.image)),
  };
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  const found = findPersonalText(text, identity);
  if (found.length > 0) throw new Error(`The manifest holds personal details (${found.join(', ')}).`);
  fs.writeFileSync(path.join(args.out, 'images.json'), text);
  console.log(`Wrote ${made.length} pictures and images.json to ${args.out}`);
}

const DEBUG_EXE = path.join(desktop, 'src-tauri', 'target', 'debug', 'notebarn.exe');

/** Every picture: first from the real app, then the ones that must come from the browser. */
async function runAll(args) {
  const exe = args.exe ?? (fs.existsSync(DEBUG_EXE) ? DEBUG_EXE : null);
  for (const target of ['app', 'web']) {
    const only = namesFor(target, config.images, args.only);
    if (only.length === 0) continue;
    if (target === 'app' && !exe && !args.cdp) {
      throw new Error(
        'The real app is needed for most pictures. Build it with `pnpm --filter desktop tauri build --debug`, ' +
          'or give --exe <notebarn.exe>. To take only the browser pictures: --target web. ' +
          'Where the real app cannot be driven (macOS, Linux), use the hand checklist in docs/guide-screenshots.md.',
      );
    }
    console.log(`\n-- ${only.length} picture(s) from ${target === 'app' ? 'the real app' : 'the browser stand-in'}`);
    await run({ ...args, target, only, exe });
  }
}

const args = parseArgs(process.argv.slice(2));
if (args.check) {
  process.exit(check(args));
} else {
  (args.target === 'all' ? runAll : run)(args).catch((error) => {
    console.error(`\nguide:screenshots stopped: ${error.message}`);
    process.exit(1);
  });
}
