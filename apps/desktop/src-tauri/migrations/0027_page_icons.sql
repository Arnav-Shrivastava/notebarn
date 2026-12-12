-- SPDX-FileCopyrightText: 2026 The Notebarn contributors
-- SPDX-License-Identifier: GPL-3.0-or-later

-- Migration 0027: emoji for the pages an import made
--
-- The importers stored the name of an icon on the pages they made (the import report, and the
-- notes brought from Zotero). A page icon is an emoji, so the sidebar printed the name as text.
-- Only those two exact values are changed, and no column or table. An emoji a person chose is
-- left alone.
--
-- The way back is the backup the runner makes first (docs/db-schema.md).

UPDATE page SET icon = '📋' WHERE icon = 'clipboard-check';
UPDATE page SET icon = '📝' WHERE icon = 'sticky-note';
