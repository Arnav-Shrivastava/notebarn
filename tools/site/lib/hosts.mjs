// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Reads the list of every internet host the app can contact from the app's own source, so the
// privacy page is generated from the code and cannot drift from it:
//   - the hosts and when each is called: apps/desktop/src-tauri/src/net_hosts.rs
//   - the plain-language wording per host: apps/desktop/src/locales/en.ts (net.host.<id>.*)

import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.mjs';

const RUST = 'apps/desktop/src-tauri/src/net_hosts.rs';
const LOCALE = 'apps/desktop/src/locales/en.ts';

/** Hosts the Rust list names by a constant in another file: the constant's text is read from there. */
const CONSTANTS = {
  'crate::integrity::source_hints::doaj::FILE_HOST': [
    'apps/desktop/src-tauri/src/integrity/source_hints/doaj.rs',
    /pub const FILE_HOST: &str = "([^"]+)"/,
  ],
  'crate::ai::provider_host()': [
    'apps/desktop/src-tauri/src/ai/provider/openai.rs',
    /const HOST: &str = "([^"]+)"/,
  ],
};

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** A TypeScript string literal, as the text it holds. */
function literal(source) {
  // The locale file is part of this repository; the literal is a plain quoted string.
  return new Function(`return ${source};`)();
}

export function readHostWording() {
  const text = read(LOCALE);
  const wording = {};
  const pattern = /'net\.host\.([a-z_]+)\.(name|used|sent)':\s*((?:'(?:[^'\\]|\\.)*')|(?:"(?:[^"\\]|\\.)*"))/g;
  for (const match of text.matchAll(pattern)) {
    const [, id, part, source] = match;
    wording[id] ??= {};
    wording[id][part] = literal(source);
  }
  return wording;
}

export function readHosts() {
  const source = read(RUST);
  const list = source.slice(source.indexOf('pub const HOSTS'), source.indexOf('pub const NOT_REQUESTED'));
  const blocks = [...list.matchAll(/NetHost \{([\s\S]*?)\n    \},/g)].map((m) => m[1]);
  const wording = readHostWording();
  const hosts = blocks.map((block) => {
    const id = /id: "([^"]+)"/.exec(block)?.[1];
    const hostField = /host: (.+),\n/.exec(block)?.[1].trim();
    let host;
    if (hostField.startsWith('"')) host = hostField.slice(1, -1);
    else {
      const [file, pattern] = CONSTANTS[hostField] ?? [];
      if (!file) throw new Error(`net_hosts.rs: no way to read the host of ${id}: ${hostField}`);
      host = pattern.exec(read(file))?.[1];
      if (!host) throw new Error(`could not read the host of ${id} from ${file}`);
    }
    const switchKind = /switch: Switch::(\w+)/.exec(block)?.[1];
    const automatic = /When::OnActionOrAutomatic\("([^"]+)"\)/.exec(block)?.[1] ?? null;
    const words = wording[id];
    if (!words?.name || !words.used || !words.sent) throw new Error(`en.ts has no wording for host ${id}`);
    return { id, host, switchKind, automatic, ...words };
  });
  if (hosts.length === 0) throw new Error('read no hosts from net_hosts.rs');
  return hosts;
}

export const HOSTS_SOURCE = RUST;
export const WORDING_SOURCE = LOCALE;
