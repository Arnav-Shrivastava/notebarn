// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function resolveDbPath(): string {
  if (process.argv[2]) return process.argv[2];
  if (process.platform === 'win32' && process.env.APPDATA) {
    return join(process.env.APPDATA, 'Notebarn', 'notebarn.db');
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Notebarn', 'notebarn.db');
  }
  return join(homedir(), '.local', 'share', 'Notebarn', 'notebarn.db');
}

function normalizeTitle(raw: string): string {
  let lower = raw.trim().toLowerCase();
  if (lower.startsWith('the ')) lower = lower.slice(4);
  else if (lower.startsWith('a ')) lower = lower.slice(2);
  else if (lower.startsWith('an ')) lower = lower.slice(3);

  return lower.replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeAuthor(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const token = trimmed.includes(',') ? trimmed.split(',')[0] : trimmed.split(/\s+/).pop();
  return (token || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function extractYear(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const match = dateStr.match(/\b(18\d{2}|19\d{2}|20\d{2}|2100)\b/);
  return match ? parseInt(match[1]!, 10) : null;
}

function levenshteinDistance(s1: string, s2: string): number {
  if (s1 === s2) return 0;
  const l1 = s1.length;
  const l2 = s2.length;
  if (l1 === 0) return l2;
  if (l2 === 0) return l1;

  let prev = Array.from({ length: l2 + 1 }, (_, i) => i);
  let curr = new Array(l2 + 1).fill(0);

  for (let i = 1; i <= l1; i++) {
    curr[0] = i;
    const c1 = s1[i - 1];
    for (let j = 1; j <= l2; j++) {
      const cost = c1 === s2[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    const temp = prev;
    prev = curr;
    curr = temp;
  }
  return prev[l2]!;
}

function stringSimilarity(s1: string, s2: string): number {
  if (s1 === s2) return 1.0;
  const dist = levenshteinDistance(s1, s2);
  const maxLen = Math.max(s1.length, s2.length);
  return Math.max(0, 1.0 - dist / maxLen);
}

export function runDuplicateBenchmark() {
  const dbPath = resolveDbPath();
  console.log(`\n======================================================`);
  console.log(`NOTEBARN DUPLICATE DETECTION BENCHMARK`);
  console.log(`Target: Detect duplicates among 20,000 items in < 5.0 s`);
  console.log(`Database: ${dbPath}`);
  console.log(`======================================================\n`);

  let db: DatabaseSync;
  try {
    db = new DatabaseSync(dbPath);
  } catch (err) {
    console.log(`Could not open ${dbPath}, falling back to in-memory seeded benchmark database.`);
    db = new DatabaseSync(':memory:');
    seedInMemory20k(db);
  }

  // Count active items
  const countRow = db.prepare("SELECT count(*) as cnt FROM reference WHERE deleted_at IS NULL").get() as { cnt: number | bigint };
  const itemCount = Number(countRow.cnt);
  console.log(`Library item count: ${itemCount.toLocaleString()} references`);

  const t0 = performance.now();

  // 1. Identifiers match
  const idMap = new Map<string, string[]>();
  try {
    const identRows = db.prepare(`
      SELECT ri.identifier_type, ri.normalized_value, ri.reference_id
      FROM reference_identifier ri
      JOIN reference r ON ri.reference_id = r.id
      WHERE ri.deleted_at IS NULL AND r.deleted_at IS NULL AND trim(ri.normalized_value) != ''
    `).all() as { identifier_type: string; normalized_value: string; reference_id: string }[];

    for (const r of identRows) {
      const key = `${r.identifier_type}:${r.normalized_value}`;
      const arr = idMap.get(key) || [];
      arr.push(r.reference_id);
      idMap.set(key, arr);
    }
  } catch (_e) {
    // If reference_identifier not populated yet, use reference.doi
  }

  const refRows = db.prepare(`
    SELECT r.id, r.title, r.date, r.doi,
      coalesce((
        SELECT coalesce(c.last_name, c.literal_name)
        FROM creator c
        WHERE c.reference_id = r.id AND c.deleted_at IS NULL AND c.position = 0
      ), '') as first_author
    FROM reference r
    WHERE r.deleted_at IS NULL
  `).all() as { id: string; title: string; date: string | null; doi: string | null; first_author: string }[];

  for (const r of refRows) {
    if (r.doi) {
      const key = `doi:${r.doi.toLowerCase().trim()}`;
      const arr = idMap.get(key) || [];
      if (!arr.includes(r.id)) arr.push(r.id);
      idMap.set(key, arr);
    }
  }

  const seenPairs = new Set<string>();
  let identifierDuplicatesCount = 0;

  for (const [_key, ids] of idMap.entries()) {
    if (ids.length >= 2) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = ids[i]!;
          const b = ids[j]!;
          const pairKey = a < b ? `${a}:${b}` : `${b}:${a}`;
          if (!seenPairs.has(pairKey)) {
            seenPairs.add(pairKey);
            identifierDuplicatesCount++;
          }
        }
      }
    }
  }

  // 2. Title + Author + Year blocking & fuzzy matching
  const exactTitleIndex = new Map<string, number[]>();
  const authorYearIndex = new Map<string, number[]>();

  const items = refRows.map((r) => ({
    id: r.id,
    normTitle: normalizeTitle(r.title || ''),
    normAuthor: normalizeAuthor(r.first_author || ''),
    year: extractYear(r.date),
  }));

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx]!;
    if (!item.normTitle) continue;

    const arr = exactTitleIndex.get(item.normTitle) || [];
    arr.push(idx);
    exactTitleIndex.set(item.normTitle, arr);

    if (item.normAuthor && item.year) {
      const key = `${item.normAuthor}:${item.year}`;
      const ayArr = authorYearIndex.get(key) || [];
      ayArr.push(idx);
      authorYearIndex.set(key, ayArr);
    }
  }

  let titleExactGroupsCount = 0;
  for (const [_t, indices] of exactTitleIndex.entries()) {
    if (indices.length >= 2) {
      titleExactGroupsCount++;
      for (const idx of indices) {
        seenPairs.add(items[idx]!.id);
      }
    }
  }

  let fuzzyGroupsCount = 0;
  for (const [_key, indices] of authorYearIndex.entries()) {
    if (indices.length >= 2) {
      for (let i = 0; i < indices.length; i++) {
        for (let j = i + 1; j < indices.length; j++) {
          const a = items[indices[i]!]!;
          const b = items[indices[j]!]!;
          if (seenPairs.has(a.id) && seenPairs.has(b.id)) continue;

          if (Math.abs(a.normTitle.length - b.normTitle.length) > 15) continue;
          const sim = stringSimilarity(a.normTitle, b.normTitle);
          if (sim >= 0.85) {
            seenPairs.add(a.id);
            seenPairs.add(b.id);
            fuzzyGroupsCount++;
          }
        }
      }
    }
  }

  const elapsedMs = performance.now() - t0;
  const totalDuplicates = seenPairs.size;

  console.log(`Results:`);
  console.log(`  - Identifier matches:   ${identifierDuplicatesCount.toLocaleString()} items`);
  console.log(`  - Exact title groups:   ${titleExactGroupsCount.toLocaleString()} groups`);
  console.log(`  - Fuzzy title matches:  ${fuzzyGroupsCount.toLocaleString()} matches`);
  console.log(`  - Total duplicate items: ${totalDuplicates.toLocaleString()} items`);
  console.log(`  - Detection time:       ${elapsedMs.toFixed(2)} ms (${(elapsedMs / 1000).toFixed(3)} s)`);
  console.log(`  - Budget:               5,000.00 ms (5.0 s)`);

  if (elapsedMs < 5000) {
    console.log(`\n>>> SUCCESS: Detected duplicates among ${itemCount.toLocaleString()} items in ${elapsedMs.toFixed(1)} ms (< 5 s budget)! <<<\n`);
  } else {
    console.error(`\n>>> FAILURE: Duplicate detection exceeded budget: ${elapsedMs.toFixed(1)} ms > 5000 ms <<<\n`);
    process.exit(1);
  }
}

function seedInMemory20k(db: DatabaseSync) {
  console.log('Seeding 20,000 items in memory...');
  db.exec(`
    CREATE TABLE reference (
      id TEXT PRIMARY KEY,
      workspace_id TEXT,
      item_type TEXT,
      title TEXT,
      date TEXT,
      doi TEXT,
      deleted_at TEXT
    );
    CREATE TABLE reference_identifier (
      id TEXT PRIMARY KEY,
      workspace_id TEXT,
      reference_id TEXT,
      identifier_type TEXT,
      normalized_value TEXT,
      deleted_at TEXT
    );
    CREATE TABLE creator (
      id TEXT PRIMARY KEY,
      workspace_id TEXT,
      reference_id TEXT,
      creator_type TEXT,
      first_name TEXT,
      last_name TEXT,
      literal_name TEXT,
      position INTEGER,
      deleted_at TEXT
    );
    BEGIN TRANSACTION;
  `);

  const refStmt = db.prepare("INSERT INTO reference (id, workspace_id, item_type, title, date, doi, deleted_at) VALUES (?, 'default-ws', 'journalArticle', ?, ?, ?, NULL)");
  const idStmt = db.prepare("INSERT INTO reference_identifier (id, workspace_id, reference_id, identifier_type, normalized_value, deleted_at) VALUES (?, 'default-ws', ?, 'doi', ?, NULL)");
  const crStmt = db.prepare("INSERT INTO creator (id, workspace_id, reference_id, creator_type, first_name, last_name, position, deleted_at) VALUES (?, 'default-ws', ?, 'author', 'Alice', ?, 0, NULL)");

  // 500 identifier pairs (1,000 items)
  for (let i = 0; i < 500; i++) {
    const idA = `ref-doi-${i}-a`;
    const idB = `ref-doi-${i}-b`;
    const doi = `10.1038/nature${String(i).padStart(5, '0')}`;
    refStmt.run(idA, `Genome Sequencing Region ${i}`, '2021', doi);
    idStmt.run(`id-${i}-a`, idA, doi);
    crStmt.run(`cr-${i}-a`, idA, `Smith${i}`);

    refStmt.run(idB, `Genome Sequencing Region ${i} (Preprint)`, '2021', doi);
    idStmt.run(`id-${i}-b`, idB, doi);
    crStmt.run(`cr-${i}-b`, idB, `Smith${i}`);
  }

  // 500 fuzzy pairs (1,000 items)
  for (let i = 0; i < 500; i++) {
    const idA = `ref-fuzzy-${i}-a`;
    const idB = `ref-fuzzy-${i}-b`;
    const author = `Scientist${i}`;
    refStmt.run(idA, `Deep Reinforcement Learning for Robotic Manipulation Task Number ${i}`, '2022', null);
    crStmt.run(`cr-f-${i}-a`, idA, author);

    refStmt.run(idB, `Deep Reinforcement Learning for Robotic Manipulation Task No ${i}`, '2022', null);
    crStmt.run(`cr-f-${i}-b`, idB, author);
  }

  // 18,000 unique items
  for (let i = 0; i < 18000; i++) {
    const id = `ref-uniq-${i}`;
    refStmt.run(id, `Unique Academic Paper in Field ${i % 100} Paper Number ${i}`, String(1980 + (i % 44)), null);
    crStmt.run(`cr-u-${i}`, id, `Researcher${i}`);
  }

  db.exec('COMMIT;');
  console.log('Seeded 20,000 items successfully.');
}

if (process.argv[1]?.endsWith('bench-duplicates.ts')) {
  runDuplicateBenchmark();
}
