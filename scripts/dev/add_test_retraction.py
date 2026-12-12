# SPDX-FileCopyrightText: 2026 The Notebarn contributors
# SPDX-License-Identifier: GPL-3.0-or-later

"""Adds a made-up retraction notice to a downloaded retraction list.

For watching the scheduled check work, on a throwaway library only (see "Try it yourself" in
prompts/09-phase-7-integrity-discovery.md). It writes one row to the list file on this computer
and sends nothing.

    python -I scripts/dev/add_test_retraction.py <data folder> [doi]

<data folder> is the folder NOTEBARN_DATA_DIR points at. Give a test reference the same DOI.
"""

import datetime
import os
import sqlite3
import sys

TEST_DOI = "10.5555/notebarn-test-notice"


def main(arguments):
    if not arguments:
        return __doc__
    data = os.path.realpath(arguments[0])
    doi = (arguments[1] if len(arguments) > 1 else TEST_DOI).strip().lower()
    appdata = os.environ.get("APPDATA") or os.path.expanduser("~/Library/Application Support")
    if os.path.normcase(data) == os.path.normcase(os.path.realpath(os.path.join(appdata, "Notebarn"))):
        return "That is your real library. Use a throwaway folder (NOTEBARN_DATA_DIR)."
    path = os.path.join(data, "library", "index", "retractions.sqlite")
    if not os.path.isfile(path):
        return f"No list at {path}. Download it in Settings, Online lookups first."
    today = datetime.date.today().isoformat()
    connection = sqlite3.connect(path)
    with connection:
        connection.execute(
            "INSERT INTO notice (record_id, nature, original_doi, original_pmid, notice_doi, "
            "notice_date, reasons) VALUES ('test', 'retraction', ?, NULL, ?, ?, ?)",
            (doi, f"{doi}.notice", today, "Test notice added by hand"),
        )
    connection.close()
    print(f"Added a test retraction for {doi} to {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
