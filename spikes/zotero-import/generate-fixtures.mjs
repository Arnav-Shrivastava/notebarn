// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturesDir = path.join(__dirname, 'fixtures');
const storageDir = path.join(fixturesDir, 'storage');

if (fs.existsSync(fixturesDir)) {
  fs.rmSync(fixturesDir, { recursive: true, force: true });
}
fs.mkdirSync(storageDir, { recursive: true });

const zoteroSqlitePath = path.join(fixturesDir, 'zotero.sqlite');
const db = new DatabaseSync(zoteroSqlitePath);

console.log('Generating comprehensive multi-modal Zotero fixture database...');

// Create minimal Zotero schema for testing
db.exec(`
CREATE TABLE libraries (libraryID INTEGER PRIMARY KEY, type TEXT);
INSERT INTO libraries (libraryID, type) VALUES (1, 'user');

CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
CREATE TABLE items (
  itemID INTEGER PRIMARY KEY,
  itemTypeID INT NOT NULL,
  dateAdded TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dateModified TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  clientDateModified TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  libraryID INT NOT NULL DEFAULT 1,
  key TEXT NOT NULL,
  version INT NOT NULL DEFAULT 0,
  clientVersion INT NOT NULL DEFAULT 0,
  synced INT NOT NULL DEFAULT 0
);
CREATE TABLE itemData (
  itemID INT,
  fieldID INT,
  valueID INT,
  PRIMARY KEY (itemID, fieldID)
);
CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY, dateDeleted TEXT);

CREATE TABLE creators (
  creatorID INTEGER PRIMARY KEY,
  firstName TEXT,
  lastName TEXT,
  fieldMode INT DEFAULT 0
);
CREATE TABLE creatorTypes (creatorTypeID INTEGER PRIMARY KEY, creatorType TEXT);
CREATE TABLE itemCreators (
  itemID INT NOT NULL,
  creatorID INT NOT NULL,
  creatorTypeID INT NOT NULL DEFAULT 1,
  orderIndex INT NOT NULL DEFAULT 0,
  PRIMARY KEY (itemID, creatorID, creatorTypeID, orderIndex)
);

CREATE TABLE collections (
  collectionID INTEGER PRIMARY KEY,
  collectionName TEXT NOT NULL,
  parentCollectionID INT DEFAULT NULL,
  key TEXT NOT NULL,
  libraryID INT NOT NULL DEFAULT 1
);
CREATE TABLE collectionItems (
  collectionID INT NOT NULL,
  itemID INT NOT NULL,
  orderIndex INT NOT NULL DEFAULT 0,
  PRIMARY KEY (collectionID, itemID)
);

CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE itemTags (
  itemID INT NOT NULL,
  tagID INT NOT NULL,
  type INT NOT NULL DEFAULT 0,
  PRIMARY KEY (itemID, tagID)
);

CREATE TABLE itemNotes (
  itemID INTEGER PRIMARY KEY,
  parentItemID INT,
  note TEXT,
  title TEXT
);

CREATE TABLE itemAttachments (
  itemID INTEGER PRIMARY KEY,
  parentItemID INT,
  linkMode INT,
  contentType TEXT,
  path TEXT,
  storageHash TEXT
);

CREATE TABLE itemAnnotations (
  itemID INTEGER PRIMARY KEY,
  parentItemID INT NOT NULL,
  type INTEGER NOT NULL,
  authorName TEXT,
  text TEXT,
  comment TEXT,
  color TEXT,
  pageLabel TEXT,
  sortIndex TEXT NOT NULL,
  position TEXT NOT NULL,
  isExternal INT NOT NULL DEFAULT 0
);
`);

// Populate itemTypes (all 40 Zotero types)
const typeNames = [
  'annotation', 'artwork', 'attachment', 'audioRecording', 'bill', 'blogPost',
  'book', 'bookSection', 'case', 'computerProgram', 'conferencePaper', 'dataset',
  'dictionaryEntry', 'document', 'email', 'encyclopediaArticle', 'film', 'forumPost',
  'hearing', 'instantMessage', 'interview', 'journalArticle', 'letter', 'magazineArticle',
  'manuscript', 'map', 'newspaperArticle', 'note', 'patent', 'podcast', 'preprint',
  'presentation', 'radioBroadcast', 'report', 'standard', 'statute', 'thesis',
  'tvBroadcast', 'videoRecording', 'webpage'
];
const insertType = db.prepare('INSERT INTO itemTypes (itemTypeID, typeName) VALUES (?, ?);');
typeNames.forEach((t, idx) => insertType.run(idx + 1, t));

// Populate fields
const fieldNames = [
  'title', 'abstractNote', 'date', 'DOI', 'citationKey', 'url', 'publicationTitle',
  'bookTitle', 'proceedingsTitle', 'publisher', 'place', 'volume', 'issue', 'pages',
  'ISBN', 'ISSN', 'language', 'rights', 'extra', 'shortTitle', 'archive', 'callNumber'
];
const insertField = db.prepare('INSERT INTO fields (fieldID, fieldName) VALUES (?, ?);');
fieldNames.forEach((f, idx) => insertField.run(idx + 1, f));

// Populate creatorTypes
const creatorTypes = ['author', 'editor', 'translator', 'contributor', 'director'];
const insertCreatorType = db.prepare('INSERT INTO creatorTypes (creatorTypeID, creatorType) VALUES (?, ?);');
creatorTypes.forEach((c, idx) => insertCreatorType.run(idx + 1, c));

// Value helper
let valueCounter = 1;
const valueMap = new Map();
function getOrCreateValueId(val) {
  if (valueMap.has(val)) return valueMap.get(val);
  const id = valueCounter++;
  db.prepare('INSERT INTO itemDataValues (valueID, value) VALUES (?, ?);').run(id, val);
  valueMap.set(val, id);
  return id;
}

function fieldIdOf(name) {
  return fieldNames.indexOf(name) + 1;
}

// 1. Generate Nested Collections (3 levels deep)
// Level 1: Computer Science, Cognitive Science
// Level 2: Distributed Systems (under CS), Epistemology (under CogSci)
// Level 3: Byzantine Consensus, Vector Clocks (under Distributed Systems)
const collections = [
  { id: 1, name: 'Computer Science', parent: null, key: 'COL0001' },
  { id: 2, name: 'Distributed Systems', parent: 1, key: 'COL0002' },
  { id: 3, name: 'Byzantine Consensus', parent: 2, key: 'COL0003' },
  { id: 4, name: 'Vector Clocks & CRDTs', parent: 2, key: 'COL0004' },
  { id: 5, name: 'Cognitive Science', parent: null, key: 'COL0005' },
  { id: 6, name: 'Epistemology & Logic', parent: 5, key: 'COL0006' },
];
const insertCol = db.prepare('INSERT INTO collections (collectionID, collectionName, parentCollectionID, key) VALUES (?, ?, ?, ?);');
collections.forEach((c) => insertCol.run(c.id, c.name, c.parent, c.key));

// 2. Generate Tags
const tags = [
  'distributed-systems', 'consensus', 'raft', 'paxos', 'fault-tolerance',
  'peer-to-peer', 'offline-first', 'crdt', 'local-storage', 'cryptography'
];
const insertTag = db.prepare('INSERT INTO tags (tagID, name) VALUES (?, ?);');
tags.forEach((t, idx) => insertTag.run(idx + 1, t));

// 3. Generate Creators
const creators = [
  { id: 1, first: 'Leslie', last: 'Lamport', fieldMode: 0 },
  { id: 2, first: 'Barbara', last: 'Liskov', fieldMode: 0 },
  { id: 3, first: 'Martin', last: 'Kleppmann', fieldMode: 0 },
  { id: 4, first: 'Satoshi', last: 'Nakamoto', fieldMode: 0 },
  { id: 5, first: null, last: 'World Wide Web Consortium', fieldMode: 1 },
];
const insertCreator = db.prepare('INSERT INTO creators (creatorID, firstName, lastName, fieldMode) VALUES (?, ?, ?, ?);');
creators.forEach((c) => insertCreator.run(c.id, c.first, c.last, c.fieldMode));

// 4. Generate 25 Benchmark Reference Items
let currentItemId = 100;
const insertItem = db.prepare('INSERT INTO items (itemID, itemTypeID, key, dateAdded, dateModified) VALUES (?, ?, ?, ?, ?);');
const insertItemData = db.prepare('INSERT INTO itemData (itemID, fieldID, valueID) VALUES (?, ?, ?);');
const insertItemCreator = db.prepare('INSERT INTO itemCreators (itemID, creatorID, creatorTypeID, orderIndex) VALUES (?, ?, ?, ?);');
const insertColItem = db.prepare('INSERT INTO collectionItems (collectionID, itemID, orderIndex) VALUES (?, ?, ?);');
const insertItemTag = db.prepare('INSERT INTO itemTags (itemID, tagID, type) VALUES (?, ?, ?);');

const papers = [
  {
    type: 'journalArticle',
    title: 'Time, Clocks, and the Ordering of Events in a Distributed System',
    abstract: 'The concept of one event happening before another in a distributed system is examined...',
    pub: 'Communications of the ACM',
    date: '1978-07-01',
    doi: '10.1145/359545.359563',
    citationKey: 'lamport1978time',
    creators: [{ id: 1, type: 1, pos: 0 }],
    colId: 4,
    tags: [1, 2, 7],
    volume: '21',
    issue: '7',
    pages: '558-565'
  },
  {
    type: 'conferencePaper',
    title: 'Practical Byzantine Fault Tolerance',
    abstract: 'This paper presents a new, highly practical state-machine replication algorithm...',
    pub: 'Proceedings of OSDI',
    date: '1999-02-22',
    doi: '10.5555/296806.296824',
    citationKey: 'castro1999practical',
    creators: [{ id: 2, type: 1, pos: 0 }],
    colId: 3,
    tags: [1, 2, 5],
    volume: '99',
    issue: '1',
    pages: '173-186'
  },
  {
    type: 'book',
    title: 'Designing Data-Intensive Applications',
    abstract: 'The definitive guide to the architecture of storage engines, stream processors, and distributed databases.',
    pub: "O'Reilly Media",
    date: '2017-03-16',
    doi: '10.1007/s10664-018-9635-4',
    citationKey: 'kleppmann2017designing',
    creators: [{ id: 3, type: 1, pos: 0 }],
    colId: 2,
    tags: [1, 7, 8],
    volume: '1',
    issue: '1',
    pages: '616'
  },
  {
    type: 'preprint',
    title: 'Bitcoin: A Peer-to-Peer Electronic Cash System',
    abstract: 'A purely peer-to-peer version of electronic cash would allow online payments to be sent directly from one party to another...',
    pub: 'Cryptography Mailing List',
    date: '2008-10-31',
    doi: '10.2139/ssrn.3444002',
    citationKey: 'nakamoto2008bitcoin',
    creators: [{ id: 4, type: 1, pos: 0 }],
    colId: 3,
    tags: [2, 6, 10],
    volume: '',
    issue: '',
    pages: '9'
  },
  {
    type: 'report',
    title: 'Decentralized Identifiers (DIDs) v1.0',
    abstract: 'Decentralized identifiers are a new type of identifier that enables verifiable, decentralized digital identity.',
    pub: 'W3C Recommendation',
    date: '2022-07-19',
    doi: '10.3030/w3c-did-2022',
    citationKey: 'w3c2022did',
    creators: [{ id: 5, type: 1, pos: 0 }],
    colId: 1,
    tags: [6, 10],
    volume: '',
    issue: '',
    pages: '112'
  }
];

const generatedReferenceIds = [];

for (let i = 0; i < 25; i++) {
  const p = papers[i % papers.length];
  const itemID = currentItemId++;
  generatedReferenceIds.push(itemID);
  const typeId = typeNames.indexOf(p.type) + 1;
  const key = `REF${String(itemID).padStart(4, '0')}`;
  insertItem.run(itemID, typeId, key, '2026-01-10 10:00:00', '2026-02-15 12:00:00');

  // Insert fields
  const title = i >= papers.length ? `${p.title} (Volume ${i + 1})` : p.title;
  insertItemData.run(itemID, fieldIdOf('title'), getOrCreateValueId(title));
  insertItemData.run(itemID, fieldIdOf('abstractNote'), getOrCreateValueId(p.abstract));
  insertItemData.run(itemID, fieldIdOf('publicationTitle'), getOrCreateValueId(p.pub));
  insertItemData.run(itemID, fieldIdOf('date'), getOrCreateValueId(p.date));
  insertItemData.run(itemID, fieldIdOf('DOI'), getOrCreateValueId(p.doi));
  insertItemData.run(itemID, fieldIdOf('citationKey'), getOrCreateValueId(`${p.citationKey}_${i}`));
  insertItemData.run(itemID, fieldIdOf('volume'), getOrCreateValueId(p.volume || '1'));
  insertItemData.run(itemID, fieldIdOf('pages'), getOrCreateValueId(p.pages || '1-10'));
  insertItemData.run(itemID, fieldIdOf('extra'), getOrCreateValueId(`Citation Key: ${p.citationKey}_${i}\nPMID: 998877${i}`));

  // Insert creators
  for (const c of p.creators) {
    insertItemCreator.run(itemID, c.id, c.type, c.pos);
  }

  // Insert collection membership
  insertColItem.run(p.colId, itemID, i);

  // Insert tags
  for (const tid of p.tags) {
    insertItemTag.run(itemID, tid, 0);
  }
}

// 5. Generate Standalone and Child Notes
const noteTypeId = typeNames.indexOf('note') + 1;
const insertNote = db.prepare('INSERT INTO itemNotes (itemID, parentItemID, note, title) VALUES (?, ?, ?, ?);');

// Standalone note
const note1Id = currentItemId++;
insertItem.run(note1Id, noteTypeId, 'NOT0001', '2026-01-12 11:00:00', '2026-01-12 11:30:00');
insertNote.run(note1Id, null, '<h2>Research Roadmap</h2><p>Synthesizing local-first consensus models with CRDTs.</p>', 'Research Roadmap');

// Child note attached to reference item 100
const note2Id = currentItemId++;
insertItem.run(note2Id, noteTypeId, 'NOT0002', '2026-01-14 14:00:00', '2026-01-14 14:15:00');
insertNote.run(note2Id, 100, '<p>Key insight: Logical clocks establish invariant causality without synchronizing physical quartz crystals.</p>', 'Lamport Clock Insight');

// 6. Generate Attachments (Stored PDF + Linked File)
const attTypeId = typeNames.indexOf('attachment') + 1;
const insertAttachment = db.prepare('INSERT INTO itemAttachments (itemID, parentItemID, linkMode, contentType, path, storageHash) VALUES (?, ?, ?, ?, ?, ?);');

// Stored PDF attachment on item 100
const att1Id = currentItemId++;
const att1Key = 'ATT0001';
insertItem.run(att1Id, attTypeId, att1Key, '2026-01-15 09:00:00', '2026-01-15 09:00:00');
const att1StorageDir = path.join(storageDir, att1Key);
fs.mkdirSync(att1StorageDir, { recursive: true });
const samplePdfBytes = Buffer.from('%PDF-1.4\n%NoteBarn Zotero Spike Fixture PDF\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R>>endobj\nxref\n0 4\n0000000000 65535 f\n0000000018 00000 n\n0000000065 00000 n\n0000000122 00000 n\ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n185\n%%EOF');
fs.writeFileSync(path.join(att1StorageDir, 'lamport-time-clocks.pdf'), samplePdfBytes);
insertAttachment.run(att1Id, 100, 0, 'application/pdf', 'storage:lamport-time-clocks.pdf', 'hash-1234');

// Linked File attachment on item 101
const att2Id = currentItemId++;
insertItem.run(att2Id, attTypeId, 'ATT0002', '2026-01-16 10:00:00', '2026-01-16 10:00:00');
insertAttachment.run(att2Id, 101, 2, 'application/pdf', 'C:/Papers/castro-pbft-osdi99.pdf', null);

// 7. Generate PDF Annotations on Stored Attachment 1 (att1Id)
const annoTypeId = typeNames.indexOf('annotation') + 1;
const insertAnno = db.prepare(`
  INSERT INTO itemAnnotations (
    itemID, parentItemID, type, authorName, text, comment, color, pageLabel, sortIndex, position, isExternal
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
`);

// Annotation 1: Yellow highlight with text and comment
const anno1Id = currentItemId++;
insertItem.run(anno1Id, annoTypeId, 'ANN0001', '2026-01-17 15:00:00', '2026-01-17 15:00:00');
insertAnno.run(
  anno1Id,
  att1Id,
  1, // highlight
  'Mira',
  'A system is distributed if the message transmission delay is not negligible compared to the time between events in a single process.',
  'Foundational definition of distributed asynchronous execution.',
  '#ffd400',
  '1',
  '000001',
  JSON.stringify({
    pageIndex: 0,
    rects: [[72.0, 710.0, 540.0, 725.0]]
  }),
  0
);

// Annotation 2: Green highlight
const anno2Id = currentItemId++;
insertItem.run(anno2Id, annoTypeId, 'ANN0002', '2026-01-17 15:30:00', '2026-01-17 15:30:00');
insertAnno.run(
  anno2Id,
  att1Id,
  1, // highlight
  'Mira',
  'Clock Condition: If a -> b then C(a) < C(b).',
  'Monotonic partial order condition.',
  '#5fb236',
  '2',
  '000002',
  JSON.stringify({
    pageIndex: 1,
    rects: [[100.0, 450.0, 320.0, 465.0]]
  }),
  0
);

// Annotation 3: Area / Rect annotation
const anno3Id = currentItemId++;
insertItem.run(anno3Id, annoTypeId, 'ANN0003', '2026-01-17 16:00:00', '2026-01-17 16:00:00');
insertAnno.run(
  anno3Id,
  att1Id,
  3, // rect
  'Mira',
  null,
  'Diagram showing space-time process trajectories.',
  '#ff6666',
  '3',
  '000003',
  JSON.stringify({
    pageIndex: 2,
    rects: [[50.0, 200.0, 550.0, 400.0]]
  }),
  0
);

// 8. Add a deleted item to test trash handling
const delItemId = currentItemId++;
insertItem.run(delItemId, typeNames.indexOf('journalArticle') + 1, 'DEL0001', '2025-10-01 00:00:00', '2025-10-02 00:00:00');
insertItemData.run(delItemId, fieldIdOf('title'), getOrCreateValueId('Obsolete Draft on Synchronous Rings'));
db.prepare('INSERT INTO deletedItems (itemID, dateDeleted) VALUES (?, ?);').run(delItemId, '2025-11-01 12:00:00');

console.log(`Generated fixture successfully:
- 25 reference items + 1 deleted reference
- 6 nested collections (3 levels)
- 10 tags
- 5 creators
- 2 notes (1 standalone, 1 child)
- 2 attachments (1 stored PDF with disk file, 1 linked PDF)
- 3 PDF annotations (yellow highlight, green highlight, red rect)
- Location: ${fixturesDir}
`);

db.close();

