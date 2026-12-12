# 0005 — Zotero Migration: Atomic Temp Snapshotting and Schema v1 Domain Mapping

## Decision

We adopt an **Atomic Temporary Snapshotting strategy** for reading local Zotero databases, and map Zotero's polymorphic entity-attribute-value (EAV) schema into NoteBarn's domain model using **Indexed Core Columns combined with an `extra_fields` JSON column** for zero data loss.

## Context & Rationale

In Spike S3, we tested migrating a real user Zotero library (3,000 items, 17,449 creators, 40,615 metadata fields, 35,446 tags) into NoteBarn Schema v1.

1. **Lock-Free Concurrency**: Live Zotero instances hold shared locks and uncheckpointed write-ahead logs (`zotero.sqlite-wal`). Connecting directly risks `SQLITE_BUSY` crashes, while copying files into the project repository risks polluting git history with private user research. NoteBarn copies `zotero.sqlite` and `zotero.sqlite-wal` into an isolated OS temp directory (`os.tmpdir()`), opens read-only, lets SQLite automatically apply uncheckpointed WAL frames, and immediately purges the temp directory upon migration completion.
2. **Polymorphic Routing**: Zotero's `items` table contains references, standalone notes (`itemTypeID = 28`), file attachments (`itemTypeID = 3`), and annotations (`itemTypeID = 1`). NoteBarn routes each polymorphic record cleanly into its respective Schema v1 table (`reference`, `page`, `attachment`, `annotation`).
3. **Zero Field Loss (`extra_fields` JSON)**: Academic citation models contain dozens of specialized attributes (`PMID`, `PMCID`, `callNumber`, `rights`, `series`, etc.). NoteBarn indexes primary academic fields as core columns (`title`, `doi`, `abstract`, `publication_title`, `date`, `citation_key`, `url`) and serializes all remaining fields into an `extra_fields JSON` column, achieving $100\%$ preservation with $0$ unmapped attributes.
4. **Topological Tree Sorting**: Hierarchical collections (`parentCollectionID`) are ingested via multi-pass topological sort to guarantee foreign key integrity, with circular-reference detection reparenting orphan loops to the root.
5. **High Throughput**: The pipeline imported 3,000 items in $2.35\text{ seconds}$ (**$1,278\text{ items/sec}$**) with zero foreign key violations and instant SQLite FTS5 search indexing.
