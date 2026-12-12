// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';

export const CustomTable = Table.configure({
  resizable: true,
  HTMLAttributes: {
    class:
      'notebarn-table w-full border-collapse border border-border my-3 rounded overflow-hidden',
  },
});

export const CustomTableRow = TableRow.configure({
  HTMLAttributes: {
    class: 'border-b border-border',
  },
});

export const CustomTableHeader = TableHeader.configure({
  HTMLAttributes: {
    class: 'border border-border bg-hover/50 p-2 font-semibold text-left text-xs',
  },
});

export const CustomTableCell = TableCell.configure({
  HTMLAttributes: {
    class: 'border border-border p-2 text-xs align-top relative',
  },
});
