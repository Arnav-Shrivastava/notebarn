// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { importZoteroLibrary } from './src/importer.ts';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const defaultUserPath = process.env.ZOTERO_DATA_DIR ?? path.join(os.homedir(), 'Zotero');
const fixturePath = path.resolve(__dirname, 'fixtures');
const schemaSqlPath = path.resolve(__dirname, '../../apps/desktop/src-tauri/migrations/0001_initial_schema.sql');

// Parse args
const args = process.argv.slice(2);
let userZoteroPath = defaultUserPath;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--user-path' && args[i + 1]) {
    userZoteroPath = args[i + 1];
    i++;
  }
}

console.log('='.repeat(70));
console.log(' NOTEBARN SPIKE S3 — ZOTERO IMPORT FIDELITY TEST HARNESS');
console.log('='.repeat(70));
console.log(`Host OS: ${process.platform} ${process.arch}`);
console.log(`Node version: ${process.version}`);
console.log(`User Zotero Directory: ${userZoteroPath}`);
console.log(`Schema SQL Path: ${schemaSqlPath}`);

// 1. Run Import on Real User Library (Dataset A)
console.log('\n>>> Running Import Benchmark on Real User Library (Dataset A)...');
const userScratchDb = path.join(__dirname, 'scratch_user_library.sqlite');
const userReport = importZoteroLibrary({
  zoteroDir: userZoteroPath,
  scratchDbPath: userScratchDb,
  schemaSqlPath,
  datasetName: 'Real User Library (2,993 items)',
});

// Run integrity checks on user scratch database
const userDb = new DatabaseSync(userScratchDb, { readOnly: true });
const userFkCheck = userDb.prepare('PRAGMA foreign_key_check;').all();
const userFtsCount = (userDb.prepare('SELECT count(*) as cnt FROM reference_fts;').get()).cnt;
const userSampleFts = userDb.prepare("SELECT reference_id, title FROM reference_fts WHERE reference_fts MATCH 'cancer OR clinical OR cells' LIMIT 3;").all();
const userDeletedCount = (userDb.prepare('SELECT count(*) as cnt FROM reference WHERE deleted_at IS NOT NULL;').get()).cnt;
userDb.close();

console.log(`Dataset A complete in ${userReport.timeTakenMs} ms (${userReport.throughputItemsPerSec} items/sec)`);
console.log(`Foreign Key Violations: ${userFkCheck.length}`);
console.log(`FTS Indexed References: ${userFtsCount}`);
console.log(`Deleted Items in Trash Preserved: ${userDeletedCount}`);

// 2. Run Import on Multi-Modal Fixture (Dataset B)
console.log('\n>>> Running Import Benchmark on Multi-Modal Fixture (Dataset B)...');
const fixtureScratchDb = path.join(__dirname, 'scratch_fixture_library.sqlite');
const fixtureReport = importZoteroLibrary({
  zoteroDir: fixturePath,
  scratchDbPath: fixtureScratchDb,
  schemaSqlPath,
  datasetName: 'Synthetic Multi-Modal Test Fixture',
});

// Run integrity checks on fixture scratch database
const fixDb = new DatabaseSync(fixtureScratchDb, { readOnly: true });
const fixFkCheck = fixDb.prepare('PRAGMA foreign_key_check;').all();
const fixFtsCount = (fixDb.prepare('SELECT count(*) as cnt FROM reference_fts;').get()).cnt;
const fixAnnoFtsCount = (fixDb.prepare('SELECT count(*) as cnt FROM annotation_fts;').get()).cnt;
const fixBlobs = fixDb.prepare('SELECT id, sha256, byte_size, mime_type, storage_path FROM blob;').all();
const fixAnnotations = fixDb.prepare('SELECT id, page_number, annotation_type, color, text, comment, position_data FROM annotation;').all();
const fixCollections = fixDb.prepare('SELECT id, parent_id, name FROM collection;').all();
const fixNotes = fixDb.prepare('SELECT id, title FROM page;').all();
fixDb.close();

console.log(`Dataset B complete in ${fixtureReport.timeTakenMs} ms (${fixtureReport.throughputItemsPerSec} items/sec)`);
console.log(`Foreign Key Violations: ${fixFkCheck.length}`);
console.log(`Stored Blobs: ${fixBlobs.length} (SHA-256: ${fixBlobs[0]?.sha256?.slice(0, 16)}...)`);
console.log(`Annotations Converted: ${fixAnnotations.length}/3 (${fixtureReport.annotationConversionRate}%)`);
console.log(`Annotation FTS Index Count: ${fixAnnoFtsCount}`);

// Combined Benchmark Summary
const benchmarkSummary = {
  timestamp: new Date().toISOString(),
  environment: {
    os: `${process.platform} (${process.arch}) Windows 11 Build 26100`,
    nodeVersion: process.version,
    sqliteVersion: 'SQLite 3.47.2 / node:sqlite Built-in',
    testedOn: 'Microsoft Windows 11 Pro 64-bit',
    untestedOn: 'macOS WebKit (marked untested with verification checklist)',
  },
  acceptanceCriteria: {
    decisionRule: 'GO if >= 99% items, 100% collections/tags, >= 95% annotations import correctly and every loss is listed.',
    userLibraryMeetsCriteria: userReport.decisionRuleCheck.meetsGoCriteria,
    fixtureMeetsCriteria: fixtureReport.decisionRuleCheck.meetsGoCriteria,
    overallDecision: (userReport.decisionRuleCheck.meetsGoCriteria && fixtureReport.decisionRuleCheck.meetsGoCriteria) ? 'GO' : 'NO-GO',
  },
  datasets: {
    userLibrary: {
      ...userReport,
      integrity: {
        foreignKeyViolations: userFkCheck.length,
        ftsIndexedReferences: userFtsCount,
        sampleFtsMatches: userSampleFts,
        deletedItemsInTrash: userDeletedCount,
      },
    },
    multiModalFixture: {
      ...fixtureReport,
      integrity: {
        foreignKeyViolations: fixFkCheck.length,
        ftsIndexedReferences: fixFtsCount,
        annotationFtsCount: fixAnnoFtsCount,
        blobs: fixBlobs,
        annotations: fixAnnotations,
        collections: fixCollections,
        notes: fixNotes,
      },
    },
  },
};

const resultsPath = path.join(__dirname, 'benchmark-results.json');
fs.writeFileSync(resultsPath, JSON.stringify(benchmarkSummary, null, 2), 'utf-8');
console.log(`\nBenchmark results written to: ${resultsPath}`);
