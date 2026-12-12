// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const TOTAL_ITEMS = 20_000;
const WORKSPACE_ID = 'default-ws';

function resolveDbPath(): string {
  // 1. Argument passed directly
  if (process.argv[2]) {
    return process.argv[2];
  }

  // 2. Platform default path for Notebarn
  if (process.platform === 'win32' && process.env.APPDATA) {
    return join(process.env.APPDATA, 'Notebarn', 'notebarn.db');
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Notebarn', 'notebarn.db');
  }
  return join(homedir(), '.local', 'share', 'Notebarn', 'notebarn.db');
}

function runMigrations(db: DatabaseSync, migrationsDir: string) {
  // Check if migrations table exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS _sqlx_migrations (
      version INTEGER PRIMARY KEY,
      description TEXT NOT NULL,
      installed_on TEXT NOT NULL DEFAULT (datetime('now')),
      success INTEGER NOT NULL,
      checksum BLOB NOT NULL,
      execution_time INTEGER NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM _sqlx_migrations WHERE success = 1').all() as {
    version: number;
  }[];
  const appliedVersions = new Set(appliedRows.map((r) => r.version));

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const match = file.match(/^(\d+)_/);
    if (!match) continue;
    const version = parseInt(match[1], 10);
    if (appliedVersions.has(version)) continue;

    console.log(`Applying migration ${file}...`);
    const sql = readFileSync(join(migrationsDir, file), 'utf-8');
    db.exec('BEGIN TRANSACTION;');
    try {
      db.exec(sql);
      const stmt = db.prepare(
        "INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) VALUES (?, ?, 1, X'', 0);",
      );
      stmt.run(version, file);
      db.exec('COMMIT;');
      console.log(`Applied migration ${file}`);
    } catch (err) {
      db.exec('ROLLBACK;');
      console.error(`Failed migration ${file}:`, err);
      throw err;
    }
  }
}

// Data generators
const ADJECTIVES = [
  'Deep',
  'Scalable',
  'Robust',
  'Efficient',
  'Adaptive',
  'Optimal',
  'Fast',
  'Distributed',
  'Stochastic',
  'Neural',
  'Quantum',
  'Unified',
  'Asynchronous',
  'Sparse',
  'Iterative',
  'Generative',
  'Provable',
  'Parallel',
  'Dynamic',
  'Explainable',
];

const NOUNS = [
  'Attention',
  'Transformer',
  'Representation',
  'Optimization',
  'Diffusion',
  'Surface Code',
  'Graph Algorithm',
  'Reinforcement Learning',
  'Inference',
  'Convergence',
  'Backpropagation',
  'Kernel Method',
  'Clustering',
  'Regularization',
  'Sampling',
  'Architecture',
  'Embedding',
  'Memory Model',
  'Manifold',
  'Heuristic',
];

const TOPICS = [
  'in Large Language Models',
  'for High-Throughput Sequencing',
  'under Covariate Shift',
  'with Constant Overhead',
  'in Continuous Control',
  'on Distributed Topologies',
  'for Computer Vision',
  'across Multimodal Streams',
  'with Finite Sample Guarantees',
  'in Multi-Agent Systems',
  'at Scale',
  'with Latent Variables',
  'under Adversarial Perturbations',
  'for Automated Reasoning',
  'via Variational Bounds',
];

const AUTHORS = [
  { first: 'Ashish', last: 'Vaswani' },
  { first: 'Noam', last: 'Shazeer' },
  { first: 'Kaiming', last: 'He' },
  { first: 'Geoffrey', last: 'Hinton' },
  { first: 'Yann', last: 'LeCun' },
  { first: 'Yoshua', last: 'Bengio' },
  { first: 'Richard', last: 'Sutton' },
  { first: 'David', last: 'Silver' },
  { first: 'Ian', last: 'Goodfellow' },
  { first: 'Demis', last: 'Hassabis' },
  { first: 'Ilya', last: 'Sutskever' },
  { first: 'Andrej', last: 'Karpathy' },
  { first: 'Terence', last: 'Tao' },
  { first: 'Claude', last: 'Shannon' },
  { first: 'John', last: 'von Neumann' },
  { first: 'Alan', last: 'Turing' },
  { first: 'Leslie', last: 'Lamport' },
  { first: 'Barbara', last: 'Liskov' },
  { first: 'Donald', last: 'Knuth' },
  { first: 'Ada', last: 'Lovelace' },
];

const JOURNALS = [
  'Nature',
  'Science',
  'Physical Review Letters',
  'Journal of Machine Learning Research',
  'NeurIPS',
  'ICLR',
  'ICML',
  'CVPR',
  'Communications of the ACM',
  'IEEE Transactions on Pattern Analysis and Machine Intelligence',
  'Bioinformatics',
  'SIAM Journal on Computing',
  'Annals of Mathematics',
];

const ITEM_TYPES = [
  'journalArticle',
  'conferencePaper',
  'preprint',
  'book',
  'bookChapter',
  'dataset',
];

const STATUSES = ['to_read', 'reading', 'done'] as const;

export function seedDatabase(targetPath?: string): { count: number; timeMs: number } {
  const dbPath = targetPath || resolveDbPath();
  const dbDir = dirname(dbPath);
  if (!existsSync(dbDir)) {
    mkdirSync(dbDir, { recursive: true });
  }

  console.log(`Connecting to database at: ${dbPath}`);
  const db = new DatabaseSync(dbPath);

  // Pragmas for ultra-fast bulk loading
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');

  // Run migrations
  const migrationsDir = join(import.meta.dirname || process.cwd(), '../apps/desktop/src-tauri/migrations');
  if (existsSync(migrationsDir)) {
    runMigrations(db, migrationsDir);
  }

  console.log(`Seeding ${TOTAL_ITEMS.toLocaleString()} items...`);
  const startTime = performance.now();

  // 1. Ensure Workspace
  db.prepare(`
    INSERT OR IGNORE INTO workspace (id, name, created_at, updated_at, hlc)
    VALUES (?, 'Personal Library', datetime('now'), datetime('now'), '0');
  `).run(WORKSPACE_ID);

  // 2. Create Collections
  const collectionsData = [
    { id: 'col-ml', name: 'Machine Learning', parentId: null },
    { id: 'col-dl', name: 'Deep Learning', parentId: 'col-ml' },
    { id: 'col-rl', name: 'Reinforcement Learning', parentId: 'col-ml' },
    { id: 'col-qc', name: 'Quantum Computing', parentId: null },
    { id: 'col-qec', name: 'Error Correction', parentId: 'col-qc' },
    { id: 'col-bio', name: 'Computational Biology', parentId: null },
    { id: 'col-gen', name: 'Genomics', parentId: 'col-bio' },
    { id: 'col-sys', name: 'Systems & Distributed', parentId: null },
  ];

  const insertCol = db.prepare(`
    INSERT OR REPLACE INTO collection (id, workspace_id, parent_id, name, description, created_at, updated_at, deleted_at, hlc)
    VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'), NULL, '0');
  `);

  for (const c of collectionsData) {
    insertCol.run(c.id, WORKSPACE_ID, c.parentId, c.name, `Collection for ${c.name}`);
  }

  // 3. Create Tags
  const tagsData = [
    { id: 'tag-transformer', name: 'transformer', color: '#3b82f6' },
    { id: 'tag-vision', name: 'vision', color: '#10b981' },
    { id: 'tag-rl', name: 'rl', color: '#f59e0b' },
    { id: 'tag-theory', name: 'theory', color: '#8b5cf6' },
    { id: 'tag-hardware', name: 'hardware', color: '#ef4444' },
    { id: 'tag-survey', name: 'survey', color: '#06b6d4' },
    { id: 'tag-benchmark', name: 'benchmark', color: '#ec4899' },
    { id: 'tag-quantum', name: 'quantum', color: '#6366f1' },
    { id: 'tag-nlp', name: 'nlp', color: '#14b8a6' },
    { id: 'tag-foundational', name: 'foundational', color: '#f97316' },
  ];

  const insertTag = db.prepare(`
    INSERT OR REPLACE INTO tag (id, workspace_id, name, color, created_at, updated_at, deleted_at, hlc)
    VALUES (?, ?, ?, ?, datetime('now'), datetime('now'), NULL, '0');
  `);

  for (const t of tagsData) {
    insertTag.run(t.id, WORKSPACE_ID, t.name, t.color);
  }

  // 4. Prepared Statements for Items & Relational Data
  const insertRef = db.prepare(`
    INSERT INTO reference (
      id, workspace_id, item_type, title, abstract, publication_title,
      date, volume, issue, pages, publisher, language, doi, isbn, arxiv_id,
      pmid, url, citation_key, extra_fields, status, created_at, updated_at, deleted_at, hlc
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, NULL, '0'
    );
  `);

  const insertCreator = db.prepare(`
    INSERT INTO creator (
      id, workspace_id, reference_id, creator_type, first_name, last_name,
      literal_name, orcid, position, created_at, updated_at, deleted_at, hlc
    ) VALUES (
      ?, ?, ?, 'author', ?, ?,
      NULL, NULL, ?, ?, ?, NULL, '0'
    );
  `);

  const insertColItem = db.prepare(`
    INSERT INTO collection_item (
      id, workspace_id, collection_id, reference_id, created_at, updated_at, deleted_at, hlc
    ) VALUES (
      ?, ?, ?, ?, ?, ?, NULL, '0'
    );
  `);

  const insertRefTag = db.prepare(`
    INSERT INTO reference_tag (
      id, workspace_id, reference_id, tag_id, created_at, updated_at, deleted_at, hlc
    ) VALUES (
      ?, ?, ?, ?, ?, ?, NULL, '0'
    );
  `);

  const insertAttachment = db.prepare(`
    INSERT INTO attachment (
      id, workspace_id, reference_id, attachment_type, path, filename,
      mime_type, file_size, content_hash, created_at, updated_at, deleted_at, hlc
    ) VALUES (
      ?, ?, ?, 'pdf', ?, ?,
      'application/pdf', ?, NULL, ?, ?, NULL, '0'
    );
  `);

  // Temporarily disable AI triggers for ultra-fast bulk insertion
  db.exec('DROP TRIGGER IF EXISTS trg_reference_ai;');
  db.exec('DROP TRIGGER IF EXISTS trg_creator_ai;');
  db.exec('DROP TRIGGER IF EXISTS trg_reference_tag_ai;');

  // Clear existing items in workspace if re-seeding
  db.exec('BEGIN TRANSACTION;');
  db.prepare('DELETE FROM reference WHERE workspace_id = ?').run(WORKSPACE_ID);
  db.prepare('DELETE FROM creator WHERE workspace_id = ?').run(WORKSPACE_ID);
  db.prepare('DELETE FROM collection_item WHERE workspace_id = ?').run(WORKSPACE_ID);
  db.prepare('DELETE FROM reference_tag WHERE workspace_id = ?').run(WORKSPACE_ID);
  db.prepare('DELETE FROM attachment WHERE workspace_id = ?').run(WORKSPACE_ID);

  const now = new Date();

  // Batch insert 20,000 items
  for (let i = 1; i <= TOTAL_ITEMS; i++) {
    const id = `item-${i.toString().padStart(6, '0')}`;
    const adj = ADJECTIVES[i % ADJECTIVES.length];
    const noun = NOUNS[(i * 3) % NOUNS.length];
    const topic = TOPICS[(i * 7) % TOPICS.length];
    const title = `${adj} ${noun} ${topic}`;
    const itemType = ITEM_TYPES[i % ITEM_TYPES.length];
    const journal = JOURNALS[i % JOURNALS.length];
    const year = (1998 + (i % 29)).toString();
    const status = STATUSES[i % STATUSES.length];

    // Timestamps spread across past year
    const itemDate = new Date(now.getTime() - (i % 365) * 86_400_000).toISOString();
    const doi = `10.1038/s41586-${(10000 + i).toString()}`;
    const url = `https://doi.org/${doi}`;
    const citeKey = `${noun.toLowerCase().replace(/\s+/g, '')}${year}_${i}`;
    const abstract = `We present a novel formulation of ${noun.toLowerCase()} ${topic.toLowerCase()}. Our empirical results demonstrate robust convergence and a significant performance improvement over established baselines.`;

    insertRef.run(
      id,
      WORKSPACE_ID,
      itemType,
      title,
      abstract,
      journal,
      year,
      ((i % 50) + 1).toString(),
      ((i % 12) + 1).toString(),
      `${(i % 500) + 1}-${(i % 500) + 15}`,
      'Academic Press',
      'en',
      doi,
      null,
      i % 4 === 0 ? `2106.${(10000 + i).toString().slice(0, 5)}` : null,
      null,
      url,
      citeKey,
      null,
      status,
      itemDate,
      itemDate,
    );

    // 1-3 Creators per item
    const creatorCount = (i % 3) + 1;
    for (let c = 0; c < creatorCount; c++) {
      const author = AUTHORS[(i + c) % AUTHORS.length];
      insertCreator.run(
        `cr-${id}-${c}`,
        WORKSPACE_ID,
        id,
        author.first,
        author.last,
        c,
        itemDate,
        itemDate,
      );
    }

    // Assign to collection (70% assigned, 30% unfiled)
    if (i % 10 < 7) {
      const col = collectionsData[i % collectionsData.length];
      insertColItem.run(`ci-${id}-${col.id}`, WORKSPACE_ID, col.id, id, itemDate, itemDate);
    }

    // Assign 1-2 tags (80% tagged)
    if (i % 5 !== 0) {
      const tag1 = tagsData[i % tagsData.length];
      insertRefTag.run(`rt-${id}-${tag1.id}`, WORKSPACE_ID, id, tag1.id, itemDate, itemDate);

      if (i % 2 === 0) {
        const tag2 = tagsData[(i + 3) % tagsData.length];
        if (tag2.id !== tag1.id) {
          insertRefTag.run(`rt-${id}-${tag2.id}`, WORKSPACE_ID, id, tag2.id, itemDate, itemDate);
        }
      }
    }

    // Attach PDF to 45% of items
    if (i % 10 < 5) {
      insertAttachment.run(
        `att-${id}`,
        WORKSPACE_ID,
        id,
        `papers/${id}.pdf`,
        `${title.slice(0, 30).trim().replace(/\s+/g, '_')}.pdf`,
        BigInt(1024 * 1024 + (i * 1234) % 5_000_000),
        itemDate,
        itemDate,
      );
    }
  }

  db.exec('COMMIT;');
  db.exec('PRAGMA foreign_keys = ON;');

  console.log('Populating FTS5 full-text index...');
  db.exec(`
    DELETE FROM reference_fts;
    INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
    SELECT
      r.id,
      coalesce(r.title, ''),
      coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
      coalesce(r.abstract, ''),
      coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
      ''
    FROM reference r WHERE r.workspace_id = '${WORKSPACE_ID}' AND r.deleted_at IS NULL;
  `);

  console.log('Restoring FTS5 triggers...');
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_reference_ai AFTER INSERT ON reference BEGIN
        INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
        VALUES (
            new.id,
            coalesce(new.title, ''),
            coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = new.id AND c.deleted_at IS NULL), ''),
            coalesce(new.abstract, ''),
            coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = new.id AND rt.deleted_at IS NULL), ''),
            coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = new.id AND rn.deleted_at IS NULL), '')
        );
    END;

    CREATE TRIGGER IF NOT EXISTS trg_creator_ai AFTER INSERT ON creator BEGIN
        DELETE FROM reference_fts WHERE reference_id = new.reference_id;
        INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
        SELECT
            r.id,
            coalesce(r.title, ''),
            coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
            coalesce(r.abstract, ''),
            coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
            coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
        FROM reference r WHERE r.id = new.reference_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_reference_tag_ai AFTER INSERT ON reference_tag BEGIN
        DELETE FROM reference_fts WHERE reference_id = new.reference_id;
        INSERT INTO reference_fts(reference_id, title, creators, abstract, tags, notes)
        SELECT
            r.id,
            coalesce(r.title, ''),
            coalesce((SELECT group_concat(coalesce(c.literal_name, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))), ' ') FROM creator c WHERE c.reference_id = r.id AND c.deleted_at IS NULL), ''),
            coalesce(r.abstract, ''),
            coalesce((SELECT group_concat(t.name, ' ') FROM reference_tag rt JOIN tag t ON rt.tag_id = t.id WHERE rt.reference_id = r.id AND rt.deleted_at IS NULL), ''),
            coalesce((SELECT group_concat(coalesce(rn.title, '') || ' ' || rn.content, ' ') FROM reference_note rn WHERE rn.reference_id = r.id AND rn.deleted_at IS NULL), '')
        FROM reference r WHERE r.id = new.reference_id;
    END;
  `);

  const elapsed = performance.now() - startTime;
  console.log(`Successfully seeded ${TOTAL_ITEMS.toLocaleString()} items in ${elapsed.toFixed(1)} ms!`);

  // Verification count
  const countRow = db.prepare('SELECT COUNT(*) as total FROM reference WHERE workspace_id = ?').get(WORKSPACE_ID) as { total: number };
  console.log(`Verified reference count in database: ${countRow.total.toLocaleString()} rows`);

  db.close();
  return { count: countRow.total, timeMs: elapsed };
}

// When executed directly via node
if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('seed.ts')) {
  seedDatabase();
}
