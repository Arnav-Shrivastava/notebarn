// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { ExternalLink, FileText, Globe, Maximize2, Minimize2, Trash2 } from 'lucide-react';
import { t } from '../../../lib/i18n';

// ==========================================
// 1. IMAGE BLOCK
// ==========================================

function ImageBlockComponent({ node, updateAttributes, deleteNode }: NodeViewProps) {
  const { src, alt, caption, width } = node.attrs;
  const currentWidth = width || '100%';

  return (
    <NodeViewWrapper className="my-4 flex flex-col items-center">
      <div
        className="group relative overflow-hidden rounded-lg border border-border shadow-xs"
        style={{ width: currentWidth, maxWidth: '100%' }}
      >
        <img src={src} alt={alt || ''} className="h-auto w-full object-cover" loading="lazy" />

        {/* Floating controls on hover */}
        <div className="absolute top-2 right-2 flex items-center gap-1 rounded bg-page/90 backdrop-blur px-1.5 py-1 text-xs opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() => updateAttributes({ width: currentWidth === '50%' ? '100%' : '50%' })}
            className="flex items-center gap-1 rounded p-1 hover:bg-hover text-text-secondary hover:text-text-primary"
            title={t('mediaBlocks.toggle_width')}
          >
            {currentWidth === '50%' ? (
              <Maximize2 className="h-3.5 w-3.5" />
            ) : (
              <Minimize2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={deleteNode}
            className="rounded p-1 hover:bg-hover text-text-secondary hover:text-danger"
            title={t('mediaBlocks.delete_image')}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <input
        type="text"
        value={caption || ''}
        placeholder={t('mediaBlocks.add_a_caption')}
        onChange={(e) => updateAttributes({ caption: e.target.value })}
        className="mt-1.5 w-full text-center text-xs text-text-tertiary placeholder:text-text-tertiary/50 bg-transparent focus:outline-none"
      />
    </NodeViewWrapper>
  );
}

export const ImageBlock = Node.create({
  name: 'imageBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: '' },
      caption: { default: '' },
      width: { default: '100%' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="image-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'image-block' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageBlockComponent);
  },
});

// ==========================================
// 2. FILE ATTACHMENT BLOCK
// ==========================================

function FileBlockComponent({ node, deleteNode }: NodeViewProps) {
  const { name, size, url } = node.attrs;

  return (
    <NodeViewWrapper className="group my-2 flex items-center justify-between rounded-lg border border-border bg-surface p-3 text-xs transition-colors hover:border-accent/40">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-accent/10 text-accent">
          <FileText className="h-4 w-4" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="truncate font-medium text-text-primary">
            {name || t('mediaBlocks.attached_file')}
          </span>
          <span className="text-[10px] text-text-tertiary">
            {size || t('mediaBlocks.unknown_size')}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 rounded bg-hover px-2 py-1 text-[11px] text-text-secondary hover:text-accent"
          >
            <span>{t('mediaBlocks.open')}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
        <button
          type="button"
          onClick={deleteNode}
          className="opacity-0 group-hover:opacity-100 p-1 rounded text-text-tertiary hover:bg-hover hover:text-danger transition-all"
          title={t('mediaBlocks.delete_file')}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </NodeViewWrapper>
  );
}

export const FileBlock = Node.create({
  name: 'fileBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      name: { default: 'attachment.pdf' },
      size: { default: '1.2 MB' },
      url: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="file-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'file-block' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FileBlockComponent);
  },
});

// ==========================================
// 3. BOOKMARK BLOCK
// ==========================================

function BookmarkBlockComponent({ node, deleteNode }: NodeViewProps) {
  const { url, title, description } = node.attrs;

  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    hostname = url;
  }

  return (
    <NodeViewWrapper className="group my-3 flex items-stretch rounded-lg border border-border bg-surface text-xs transition-colors hover:border-accent/40 overflow-hidden">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex flex-1 flex-col justify-between p-3.5 min-w-0"
      >
        <div className="space-y-1 min-w-0">
          <div className="truncate font-semibold text-text-primary text-sm">
            {title || url || t('mediaBlocks.bookmark_link')}
          </div>
          {description && (
            <p className="line-clamp-2 text-[11px] text-text-secondary leading-normal">
              {description}
            </p>
          )}
        </div>

        <div className="mt-2.5 flex items-center gap-1.5 text-[10px] text-text-tertiary">
          <Globe className="h-3 w-3" />
          <span className="truncate">{hostname}</span>
        </div>
      </a>

      <button
        type="button"
        onClick={deleteNode}
        className="opacity-0 group-hover:opacity-100 flex items-center justify-center px-3 border-l border-border hover:bg-hover text-text-tertiary hover:text-danger transition-all"
        title={t('mediaBlocks.delete_bookmark')}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </NodeViewWrapper>
  );
}

export const BookmarkBlock = Node.create({
  name: 'bookmarkBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      url: { default: '' },
      title: { default: '' },
      description: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="bookmark-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'bookmark-block' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(BookmarkBlockComponent);
  },
});

// ==========================================
// 4. EMBED BLOCK (kept only so older pages keep their link)
// ==========================================

// Earlier versions could put a YouTube, Vimeo or other web page frame on a page. Notebarn works
// offline and loads nothing from the internet inside a page, and the packaged app's content
// security policy stopped these frames anyway. So no new embed can be made (it is not in the slash
// menu) and an old one is shown as a link, never a frame. The address is kept, so nothing saved is
// lost, and exports and the citation checklist still read it.

function openableAddress(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function EmbedBlockComponent({ node, deleteNode }: NodeViewProps) {
  const { src } = node.attrs;
  const href = openableAddress(src);

  return (
    <NodeViewWrapper
      data-testid="embed-as-link"
      className="group my-3 flex items-stretch overflow-hidden rounded-lg border border-border bg-surface text-xs"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3.5">
        <span className="font-semibold text-sm text-text-primary">
          {t('mediaBlocks.embedded_page_shown_as_a_link')}
        </span>
        <span className="text-[11px] text-text-secondary">
          {t('mediaBlocks.notebarn_no_longer_shows_embedded_pages')}
        </span>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-[11px] text-accent hover:underline"
          >
            <Globe className="h-3 w-3 shrink-0" />
            <span className="truncate">{src}</span>
          </a>
        ) : (
          <span className="truncate font-mono text-[10px] text-text-tertiary">{src}</span>
        )}
      </div>
      <button
        type="button"
        onClick={deleteNode}
        className="flex items-center justify-center border-l border-border px-3 text-text-tertiary opacity-0 transition-all hover:bg-hover hover:text-danger group-hover:opacity-100"
        title={t('mediaBlocks.delete_embed')}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </NodeViewWrapper>
  );
}

export const EmbedBlock = Node.create({
  name: 'embedBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      src: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="embed-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'embed-block' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EmbedBlockComponent);
  },
});
