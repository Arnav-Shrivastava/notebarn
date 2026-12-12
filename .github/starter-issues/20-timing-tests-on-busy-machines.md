---
title: "Stop time-limit tests from failing on a busy computer"
labels: ["good first issue", "help wanted", "testing"]
---

Some tests assert that work finishes within a time limit and fail when the computer is loaded. One example: `reading_what_a_long_draft_needs_stays_far_inside_a_second` in `apps/desktop/src-tauri/src/integrity/checklist/tests.rs` took 582 ms against a limit of 500 ms in a full run, and about 220 ms alone.

**Do not just raise limits.** Propose a way to keep catching real slowdowns without failing at random (for example measuring several times, or running the timed tests apart), and say what you measured.

**Done when:** a full `cargo test` run under load does not fail for timing alone, and a real slowdown still fails.
