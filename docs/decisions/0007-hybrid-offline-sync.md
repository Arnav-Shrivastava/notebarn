# 0007 — Offline Merge & Sync: Hybrid Clock (HLC) Field-Level LWW and Yjs CRDT

## Decision

We adopt a **Hybrid Sync Architecture** combining:
1. **Fixed-Width Hex Hybrid Logical Clocks (HLC)** (`TTTTTTTTTTTT:CCCC:NODEID`).
2. **Field-Level Last-Writer-Wins (LWW)** backed by a dedicated `field_hlc` table for relational metadata.
3. **Yjs CRDT Document Synchronization** for long-form prose and notes.
4. **Fractional Indexing** (`(position ASC, id ASC)`) for hierarchical item reordering.
5. **Causal Tombstone Arbitration** (`deleted_at = deleteHlc`) adhering to the "No Data Loss" principle (edits after deletion resurrect the record).
6. **Out-of-Order Causality Repair** for robust ingestion of network ops arriving out of causal order.

## Context & Rationale

In Spike S5, we tested whether two simulated offline desktop replicas could reconcile concurrent edits, field modifications, deletions, and sibling reorders deterministically without data loss.

1. **Relational Metadata vs Prose**: Applying CRDTs to entire relational rows is overly complex and produces unexplainable field merging. Conversely, row-level LWW destroys valid orthogonal edits (e.g. Device A edits abstract on a plane; Device B edits DOI in the lab). Tracking timestamps per field in a `field_hlc` table allows orthogonal modifications to merge seamlessly, while Yjs handles character-level text interleaving for note bodies.
2. **Hex Fixed-Width HLC Performance**: Fixed-width hex encoding (`018bcfe56800:0001:client-a`) aligns lexicographical string comparison with mathematical tuple comparison, allowing SQLite native operators (`<`, `>`, `ORDER BY`) to execute in native C without triggers or extension libraries. Monotonicity protects against physical clock drift or jumps.
3. **Causal Tombstone Arbitration**: In offline collaboration, if Device A deletes an item while Device B edits it offline, naive LWW might permanently destroy Device B's work. By comparing $HLC(\text{edit})$ against $HLC(\text{delete})$, edits subsequent to deletion automatically resurrect the item with updates preserved.
4. **Out-of-Order Causality Repair**: Property testing exposed that if a field update arrives before its parent row insertion (due to network partitioning or batch chunking), naive insertion could overwrite the newer field. We implemented placeholder stubs that preserve higher-HLC field values when the delayed `INSERT_ROW` arrives.
5. **Property-Tested Convergence**: Replicas achieved **$100.00\%$ bit-for-bit convergence** across 16,000 randomized operations, 508 sync rounds, and 27 mid-batch network fault drops with zero duplicate rows and zero foreign key violations.
