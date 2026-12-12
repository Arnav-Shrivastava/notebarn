// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Makes the public repository's first commit: the files of one revision, with no history, authored
 * with a GitHub noreply address, in a new bare repository. This repository is only read: no branch,
 * tag or commit of it changes, and it stays private as the archive (docs/maintainers.md).
 *
 *   node tools/export-public.mjs --to <new folder> --email <id+login@users.noreply.github.com>
 *        [--name "<author name>"] [--from <revision, default main>]
 *
 * It publishes nothing. Scan the result, then push it yourself.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MESSAGE = 'Initial public release';

function git(cwd, args, options = {}) {
  return execFileSync('git', args, { cwd, maxBuffer: 1024 * 1024 * 1024, ...options });
}

const text = (cwd, args, options) => git(cwd, args, options).toString().trim();

export function exportPublic({ source, target, email, name, from = 'main' }) {
  if (!/^[^@\s]+@users\.noreply\.github\.com$/.test(email ?? '')) {
    throw new Error('Give a GitHub noreply address: --email <id+login@users.noreply.github.com>.');
  }
  if (!target) throw new Error('Give the folder to create: --to <new folder>.');
  if (existsSync(target) && readdirSync(target).length > 0) {
    throw new Error(`${target} is not empty. Give a folder that does not exist yet.`);
  }

  const tree = text(source, ['rev-parse', `${from}^{tree}`]);
  const author = name || 'The Notebarn contributors';
  const identity = {
    GIT_AUTHOR_NAME: author,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: author,
    GIT_COMMITTER_EMAIL: email,
  };
  // A commit with no parent: nothing of the history is reachable from it. No branch points to it
  // here, so the source repository is unchanged.
  const commit = text(source, ['-c', 'commit.gpgsign=false', 'commit-tree', tree, '-m', MESSAGE], {
    env: { ...process.env, ...identity },
  });

  git(source, ['init', '--quiet', '--bare', '--initial-branch=main', target]);
  // Only the objects of this one commit are copied: no push, so no hooks and no refs here.
  const pack = git(source, ['pack-objects', '--stdout', '--revs', '--quiet'], {
    input: `${commit}\n`,
  });
  git(target, ['index-pack', '--stdin', '--fix-thin'], { input: pack, stdio: ['pipe', 'ignore', 'pipe'] });
  git(target, ['update-ref', 'refs/heads/main', commit]);
  return { commit, tree };
}

/** Runs a scanner if it is installed. Returns false only when it ran and found something. */
function scan(label, command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error?.code === 'ENOENT') {
    console.log(`${label}: not installed here. Run it before you publish.`);
    return true;
  }
  return result.status === 0;
}

function argument(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function main() {
  const source = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const to = argument('--to');
  const target = to && resolve(to);
  const from = argument('--from') ?? 'main';
  const { commit } = exportPublic({
    source,
    target,
    email: argument('--email'),
    name: argument('--name'),
    from,
  });
  console.log(`Exported ${from} to ${target} as one commit, ${commit.slice(0, 10)}.`);

  const config = resolve(source, '.gitleaks.toml');
  const clean = [
    scan('gitleaks', 'gitleaks', ['git', target, '--config', config, '--no-banner', '--redact']),
    scan('trufflehog', process.env.TRUFFLEHOG ?? 'trufflehog', [
      ...['git', `file://${target.replaceAll('\\', '/')}`],
      ...['--bare', '--no-update', '--fail', '--no-verification'],
    ]),
  ].every(Boolean);

  if (!clean) {
    console.error('A scanner found something. Do not publish this export.');
    process.exitCode = 1;
    return;
  }
  console.log(`To publish, from ${target}: git push <the new repository's address> main`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
