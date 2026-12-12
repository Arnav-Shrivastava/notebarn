// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Editor } from '@tiptap/core';
import {
  AlertCircle,
  Asterisk,
  BookMarked,
  Bookmark,
  BookOpen,
  CheckSquare,
  ChevronRight,
  Code,
  Columns,
  Database,
  Heading1,
  Heading2,
  Heading3,
  Image,
  ImagePlus,
  List,
  ListOrdered,
  ListTree,
  Minus,
  PenLine,
  Quote,
  ScrollText,
  Sigma,
  Table,
  TextQuote,
  Type,
  Workflow,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { markFootnoteInserted } from '../research/Footnotes';
import { markMathInserted } from '../research/MathNodes';
import { requestWriting, type WritingRequest } from '../writing/writingEvents';
import { useEditorMenuAria } from './useEditorMenuAria';

export interface SlashMenuItem {
  id: string;
  title: string;
  description: string;
  keywords: string[];
  icon: React.ReactNode;
  category: 'Text' | 'Lists' | 'Media' | 'Layout' | 'Advanced' | 'Research' | 'Writing';
  command: (editor: Editor, range: { from: number; to: number }) => void;
}

export const SLASH_MENU_ITEMS: SlashMenuItem[] = [
  {
    id: 'paragraph',
    title: t('slashMenu.text'),
    description: t('slashMenu.plain_text_paragraph'),
    keywords: ['text', 'paragraph', 'p', 'normal'],
    icon: <Type className="h-4 w-4" />,
    category: 'Text',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).setParagraph().run();
    },
  },
  {
    id: 'h1',
    title: t('slashMenu.heading_1'),
    description: t('slashMenu.large_section_heading'),
    keywords: ['h1', 'heading1', 'title', 'large'],
    icon: <Heading1 className="h-4 w-4" />,
    category: 'Text',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run();
    },
  },
  {
    id: 'h2',
    title: t('slashMenu.heading_2'),
    description: t('slashMenu.medium_section_heading'),
    keywords: ['h2', 'heading2', 'subtitle', 'medium'],
    icon: <Heading2 className="h-4 w-4" />,
    category: 'Text',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run();
    },
  },
  {
    id: 'h3',
    title: t('slashMenu.heading_3'),
    description: t('slashMenu.small_subsection_heading'),
    keywords: ['h3', 'heading3', 'subheading', 'small'],
    icon: <Heading3 className="h-4 w-4" />,
    category: 'Text',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 3 }).run();
    },
  },
  {
    id: 'bulletList',
    title: t('slashMenu.bulleted_list'),
    description: t('slashMenu.unordered_bulleted_list'),
    keywords: ['bullet', 'list', 'ul', 'unordered'],
    icon: <List className="h-4 w-4" />,
    category: 'Lists',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBulletList().run();
    },
  },
  {
    id: 'orderedList',
    title: t('slashMenu.numbered_list'),
    description: t('slashMenu.ordered_sequence_list'),
    keywords: ['ordered', 'numbered', 'list', 'ol', '1.'],
    icon: <ListOrdered className="h-4 w-4" />,
    category: 'Lists',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleOrderedList().run();
    },
  },
  {
    id: 'taskList',
    title: t('slashMenu.to_do_list'),
    description: t('slashMenu.checkbox_to_do_task_list'),
    keywords: ['todo', 'task', 'check', 'checkbox', '[]'],
    icon: <CheckSquare className="h-4 w-4" />,
    category: 'Lists',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleTaskList().run();
    },
  },
  {
    id: 'toggle',
    title: t('slashMenu.toggle_list'),
    description: t('slashMenu.collapsible_toggle_section'),
    keywords: ['toggle', 'collapse', 'details', 'fold'],
    icon: <ChevronRight className="h-4 w-4" />,
    category: 'Lists',
    command: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({
          type: 'toggle',
          attrs: { title: t('slashMenu.toggle_item') },
          content: [{ type: 'paragraph' }],
        })
        .run();
    },
  },
  {
    id: 'blockquote',
    title: t('slashMenu.quote'),
    description: t('slashMenu.emphasized_quotation_block'),
    keywords: ['quote', 'blockquote', 'cite'],
    icon: <Quote className="h-4 w-4" />,
    category: 'Text',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBlockquote().run();
    },
  },
  {
    id: 'callout',
    title: t('slashMenu.callout'),
    description: t('slashMenu.highlighted_callout_box_with_icon'),
    keywords: ['callout', 'box', 'note', 'alert', 'info', 'highlight'],
    icon: <AlertCircle className="h-4 w-4" />,
    category: 'Advanced',
    command: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({
          type: 'callout',
          attrs: { icon: '💡', color: 'blue' },
          content: [{ type: 'paragraph' }],
        })
        .run();
    },
  },
  {
    id: 'divider',
    title: t('slashMenu.divider'),
    description: t('slashMenu.horizontal_line_divider'),
    keywords: ['divider', 'hr', 'horizontal', 'line', '---'],
    icon: <Minus className="h-4 w-4" />,
    category: 'Advanced',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHorizontalRule().run();
    },
  },
  {
    id: 'table',
    title: t('slashMenu.table'),
    description: t('slashMenu.inline_table_with_rows_and_columns'),
    keywords: ['table', 'grid', 'rows', 'columns'],
    icon: <Table className="h-4 w-4" />,
    category: 'Advanced',
    command: (editor, range) => {
      // biome-ignore lint/suspicious/noExplicitAny: Tiptap table extension adds insertTable
      (editor.chain().focus().deleteRange(range) as any)
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run();
    },
  },
  {
    id: 'codeBlock',
    title: t('slashMenu.code_block'),
    description: t('slashMenu.code_snippet_with_syntax_highlighting'),
    keywords: ['code', 'pre', 'snippet', 'syntax', 'programming'],
    icon: <Code className="h-4 w-4" />,
    category: 'Advanced',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleCodeBlock().run();
    },
  },
  {
    id: 'image',
    title: t('slashMenu.image'),
    description: t('slashMenu.insert_an_image_from_url_or'),
    keywords: ['image', 'picture', 'photo', 'img'],
    icon: <Image className="h-4 w-4" />,
    category: 'Media',
    command: (editor, range) => {
      const url = window.prompt(t('slashMenu.enter_image_url'));
      if (url) {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertContent({
            type: 'imageBlock',
            attrs: { src: url, alt: t('slashMenu.image_2') },
          })
          .run();
      }
    },
  },
  {
    id: 'bookmark',
    title: t('slashMenu.web_bookmark'),
    description: t('slashMenu.rich_preview_of_a_web_link'),
    keywords: ['bookmark', 'link', 'url', 'preview'],
    icon: <Bookmark className="h-4 w-4" />,
    category: 'Media',
    command: (editor, range) => {
      const url = window.prompt(t('slashMenu.enter_bookmark_url'));
      if (url) {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertContent({
            type: 'bookmarkBlock',
            attrs: { url, title: url, description: '' },
          })
          .run();
      }
    },
  },
  {
    id: 'columns2',
    title: t('slashMenu.2_columns'),
    description: t('slashMenu.two_equal_column_split_layout'),
    keywords: ['columns', 'col', '2', 'split', 'layout'],
    icon: <Columns className="h-4 w-4" />,
    category: 'Layout',
    command: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({
          type: 'columns',
          attrs: { count: 2 },
          content: [
            { type: 'column', content: [{ type: 'paragraph' }] },
            { type: 'column', content: [{ type: 'paragraph' }] },
          ],
        })
        .run();
    },
  },
  {
    id: 'columns3',
    title: t('slashMenu.3_columns'),
    description: t('slashMenu.three_column_split_layout'),
    keywords: ['columns', 'col', '3', 'split', 'layout'],
    icon: <Columns className="h-4 w-4" />,
    category: 'Layout',
    command: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({
          type: 'columns',
          attrs: { count: 3 },
          content: [
            { type: 'column', content: [{ type: 'paragraph' }] },
            { type: 'column', content: [{ type: 'paragraph' }] },
            { type: 'column', content: [{ type: 'paragraph' }] },
          ],
        })
        .run();
    },
  },
  {
    id: 'citation',
    title: t('slashMenu.citation'),
    description: t('slashMenu.cite_a_reference_from_your_library'),
    keywords: ['citation', 'cite', 'source'],
    icon: <BookOpen className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertContent('@').run();
    },
  },
  {
    id: 'quote-highlight',
    title: t('slashMenu.quote_from_highlight'),
    description: t('slashMenu.insert_a_highlight_from_a_pdf'),
    keywords: ['quote', 'highlight', 'pdf', 'annotation', 'source'],
    icon: <TextQuote className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertContent('@').run();
    },
  },
  {
    id: 'math-inline',
    title: t('slashMenu.inline_math'),
    description: t('slashMenu.type_latex_inside_a_sentence_or'),
    keywords: ['math', 'latex', 'inline', 'formula', 'katex'],
    icon: <Sigma className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      markMathInserted();
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({ type: 'mathInline', attrs: { latex: '' } })
        .run();
    },
  },
  {
    id: 'math-block',
    title: t('slashMenu.equation'),
    description: t('slashMenu.display_math_with_optional_numbering_or'),
    keywords: ['math', 'equation', 'latex', 'display', 'katex', 'formula'],
    icon: <Sigma className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      markMathInserted();
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({ type: 'mathBlock', attrs: { latex: '', numbered: false } })
        .run();
    },
  },
  {
    id: 'figure',
    title: t('slashMenu.figure'),
    description: t('slashMenu.numbered_figure_with_a_caption_you'),
    keywords: ['figure', 'fig', 'caption', 'image'],
    icon: <ImagePlus className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({ type: 'figureBlock', attrs: { src: '', alt: '', label: '' } })
        .run();
    },
  },
  {
    id: 'footnote',
    title: t('slashMenu.footnote'),
    description: t('slashMenu.footnote_marker_collected_at_the_bottom'),
    keywords: ['footnote', 'note', 'endnote', 'reference'],
    icon: <Asterisk className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      markFootnoteInserted();
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({ type: 'footnoteRef', attrs: { text: '' } })
        .run();
    },
  },
  {
    id: 'bibliography',
    title: t('slashMenu.bibliography'),
    description: t('slashMenu.references_cited_on_this_page_formatted'),
    keywords: ['bibliography', 'references', 'citations', 'works cited', 'sources'],
    icon: <BookMarked className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertContent({ type: 'bibliographyBlock' }).run();
    },
  },
  {
    id: 'database',
    title: t('slashMenu.database'),
    description: t('slashMenu.a_new_table_you_can_also'),
    keywords: [
      'database',
      'table',
      'board',
      'kanban',
      'gallery',
      'calendar',
      'timeline',
      'tracker',
    ],
    icon: <Database className="h-4 w-4" />,
    category: 'Advanced',
    command: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({ type: 'databaseBlock', attrs: { mode: 'inline' } })
        .run();
    },
  },
  {
    id: 'database-linked',
    title: t('slashMenu.linked_view_of_database'),
    description: t('slashMenu.show_a_filtered_sorted_view_of'),
    keywords: ['database', 'linked', 'view', 'embed', 'table'],
    icon: <Database className="h-4 w-4" />,
    category: 'Advanced',
    command: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({ type: 'databaseBlock', attrs: { mode: 'linked' } })
        .run();
    },
  },
  {
    id: 'toc',
    title: t('slashMenu.table_of_contents'),
    description: t('slashMenu.live_list_of_this_pages_headings'),
    keywords: ['toc', 'contents', 'outline', 'headings', 'navigation'],
    icon: <ListTree className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertContent({ type: 'tocBlock' }).run();
    },
  },
  {
    id: 'mermaid',
    title: t('slashMenu.diagram'),
    description: t('slashMenu.mermaid_diagram_with_a_live_preview'),
    keywords: ['mermaid', 'diagram', 'flowchart', 'sequence', 'graph', 'chart'],
    icon: <Workflow className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertContent({ type: 'mermaidBlock' }).run();
    },
  },
  {
    id: 'drawing',
    title: t('slashMenu.drawing'),
    description: t('slashMenu.sketch_with_a_pen_shapes_arrows'),
    keywords: ['drawing', 'draw', 'sketch', 'canvas', 'shapes', 'whiteboard'],
    icon: <PenLine className="h-4 w-4" />,
    category: 'Research',
    command: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertContent({ type: 'drawingBlock' }).run();
    },
  },
  ...(['theorem', 'lemma', 'definition', 'proof'] as const).map(
    (kind): SlashMenuItem => ({
      id: kind,
      title: kind.charAt(0).toUpperCase() + kind.slice(1),
      description:
        kind === 'proof'
          ? t('slashMenu.proof_block_that_ends_with_a')
          : t('slashMenu.numbered_block_you_can_cross_reference', { kind }),
      keywords: [
        kind,
        ...(kind === 'theorem' ? ['thm'] : []),
        ...(kind === 'definition' ? ['def'] : []),
      ],
      icon: <ScrollText className="h-4 w-4" />,
      category: 'Research',
      command: (editor, range) => {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertContent({
            type: 'theoremBlock',
            attrs: { kind },
            content: [{ type: 'paragraph' }],
          })
          .run();
      },
    }),
  ),
];

/** Writing help from the slash menu: it works on the paragraph, or on the page for an outline. */
const WRITING_SLASH_ITEMS: SlashMenuItem[] = (
  [
    ['rewrite', 'writing.slash_rewrite', 'writing.slash_rewrite_hint', ['rewrite', 'improve']],
    ['shorten', 'writing.slash_shorten', 'writing.slash_shorten_hint', ['shorten', 'shorter']],
    ['tone', 'writing.slash_tone', 'writing.slash_tone_hint', ['tone', 'formal', 'friendly']],
    ['outline', 'writing.slash_outline', 'writing.slash_outline_hint', ['outline', 'summary']],
    [
      'translate',
      'writing.slash_translate',
      'writing.slash_translate_hint',
      ['translate', 'language'],
    ],
  ] as const
).map(([action, title, hint, keywords]) => ({
  id: `writing-${action}`,
  title: t(title),
  description: t(hint),
  keywords: [...keywords, 'ai', 'writing'],
  icon: <PenLine className="h-4 w-4" />,
  category: 'Writing' as const,
  command: (editor: Editor, range: { from: number; to: number }) => {
    editor.chain().focus().deleteRange(range).run();
    const request: WritingRequest = { action, option: null };
    requestWriting(request);
  },
}));

SLASH_MENU_ITEMS.push(...WRITING_SLASH_ITEMS);

interface SlashMenuProps {
  editor: Editor;
  query: string;
  range: { from: number; to: number };
  position: { top: number; left: number };
  onClose: () => void;
}

export function SlashMenu({ editor, query, range, position, onClose }: SlashMenuProps) {
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const filteredItems = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SLASH_MENU_ITEMS;
    return SLASH_MENU_ITEMS.filter((item) => {
      if (item.title.toLowerCase().includes(q)) return true;
      if (item.description.toLowerCase().includes(q)) return true;
      return item.keywords.some((k) => k.toLowerCase().includes(q));
    });
  }, [query]);

  const [prevQuery, setPrevQuery] = React.useState(query);
  if (prevQuery !== query) {
    setPrevQuery(query);
    setSelectedIndex(0);
  }

  const executeItem = React.useCallback(
    (item: SlashMenuItem) => {
      item.command(editor, range);
      onClose();
    },
    [editor, range, onClose],
  );

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredItems.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(
          (prev) => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length),
        );
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filteredItems[selectedIndex]) {
          executeItem(filteredItems[selectedIndex]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [filteredItems, selectedIndex, executeItem, onClose]);

  const menuId = React.useId();
  useEditorMenuAria(
    editor,
    menuId,
    filteredItems.length > 0 ? `${menuId}-${selectedIndex}` : undefined,
  );

  // Adjust positioning within viewport
  const style: React.CSSProperties = {
    top: `${Math.min(position.top + 24, window.innerHeight - 340)}px`,
    left: `${Math.min(position.left, window.innerWidth - 320)}px`,
  };

  if (filteredItems.length === 0) {
    return (
      <div
        ref={menuRef}
        style={style}
        className="fixed z-50 w-72 rounded-lg border border-border bg-surface p-3 shadow-xl text-xs text-text-tertiary"
      >
        {t('slashMenu.no_commands_matching', { query })}
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      data-testid="slash-menu"
      id={menuId}
      role="listbox"
      aria-label={t('slashMenu.blocks')}
      style={style}
      className="notebarn-slash-menu fixed z-50 w-72 max-h-80 overflow-y-auto rounded-lg border border-border bg-surface p-1.5 shadow-xl text-xs"
    >
      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-tertiary">
        {t('slashMenu.basic_blocks')}
      </div>
      {filteredItems.map((item, idx) => {
        const isSelected = idx === selectedIndex;
        return (
          <button
            key={item.id}
            id={`${menuId}-${idx}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={isSelected}
            onClick={() => executeItem(item)}
            onMouseEnter={() => setSelectedIndex(idx)}
            className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${
              isSelected ? 'bg-hover text-accent font-medium' : 'text-text hover:bg-hover'
            }`}
          >
            <div
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border ${
                isSelected ? 'bg-accent/10 text-accent' : 'bg-surface text-text-secondary'
              }`}
            >
              {item.icon}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="truncate text-xs text-text-primary">{item.title}</span>
              <span className="truncate text-[10px] text-text-secondary">{item.description}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
