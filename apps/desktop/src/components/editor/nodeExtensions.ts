// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import StarterKit from '@tiptap/starter-kit';
import { CalloutBlock } from './extensions/CalloutBlock';
import { CodeBlockShiki } from './extensions/CodeBlockShiki';
import { Column, Columns } from './extensions/ColumnsBlock';
import { DatabaseBlock } from './extensions/DatabaseBlock';
import { BookmarkBlock, EmbedBlock, FileBlock, ImageBlock } from './extensions/MediaBlocks';
import { SyncedBlock } from './extensions/SyncedBlock';
import {
  CustomTable,
  CustomTableCell,
  CustomTableHeader,
  CustomTableRow,
} from './extensions/TableExtensions';
import { ToggleBlock } from './extensions/ToggleBlock';
import { WikiLinkNode } from './links/WikiLinkNode';
import { BibliographyBlock } from './research/BibliographyBlock';
import { CitationNode } from './research/CitationNode';
import { CrossRefNode } from './research/CrossRefNode';
import { DrawingBlock } from './research/DrawingBlock';
import { FigureBlock } from './research/FigureBlock';
import { FootnoteRef } from './research/Footnotes';
import { MathBlock, MathInline } from './research/MathNodes';
import { MermaidBlock } from './research/MermaidBlock';
import { QuoteBlock } from './research/QuoteBlock';
import { TableOfContents } from './research/TableOfContents';
import { TheoremBlock } from './research/TheoremBlock';

/** Every block and inline node the page editor understands, without any editor behaviour. */
export const NODE_EXTENSIONS = [
  TaskList.configure({ HTMLAttributes: { 'data-type': 'taskList' } }),
  TaskItem.configure({ nested: true }),
  ToggleBlock,
  CalloutBlock,
  Columns,
  Column,
  CustomTable,
  CustomTableRow,
  CustomTableHeader,
  CustomTableCell,
  CodeBlockShiki,
  ImageBlock,
  FileBlock,
  BookmarkBlock,
  EmbedBlock,
  SyncedBlock,
  DatabaseBlock,
  CitationNode,
  QuoteBlock,
  MathInline,
  MathBlock,
  TheoremBlock,
  CrossRefNode,
  FigureBlock,
  FootnoteRef,
  TableOfContents,
  MermaidBlock,
  DrawingBlock,
  BibliographyBlock,
  WikiLinkNode,
];

/** The starter kit as the page editor configures it. */
export function createStarterKit() {
  return StarterKit.configure({
    undoRedo: false, // Managed by y-prosemirror
    codeBlock: false, // Managed by CodeBlockShiki
    heading: { levels: [1, 2, 3] },
    // Clicks are handled by the app's one link guard (lib/externalLinks), not by the editor.
    link: { openOnClick: false },
  });
}
