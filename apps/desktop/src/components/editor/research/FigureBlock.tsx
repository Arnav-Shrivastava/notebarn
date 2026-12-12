// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import {
  NodeViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import { ImagePlus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';
import { useResearchIndex } from './researchIndex';

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () =>
      reject(reader.error ?? new Error(t('figureBlock.could_not_read_the_image_file')));
    reader.readAsDataURL(file);
  });
}

function FigureView({ node, editor, updateAttributes, getPos }: NodeViewProps) {
  const src = String(node.attrs.src ?? '');
  const alt = String(node.attrs.alt ?? '');
  const label = String(node.attrs.label ?? '');
  const index = useResearchIndex(editor);
  const pos = getPos();
  const number = pos === undefined ? undefined : index.numbersByPos.get(pos);
  const [error, setError] = React.useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(t('figureBlock.choose_an_image_file_png_jpeg'));
      return;
    }
    try {
      updateAttributes({ src: await readAsDataUrl(file), alt: alt || file.name });
      setError(null);
    } catch {
      setError(t('figureBlock.the_image_could_not_be_read'));
    }
  };

  return (
    <NodeViewWrapper
      as="figure"
      data-testid="figure-block"
      className="figure-block group my-4 flex flex-col items-center"
    >
      <div contentEditable={false} className="relative max-w-full">
        {src ? (
          <>
            <img
              src={src}
              alt={alt}
              data-testid="figure-image"
              className="mx-auto h-auto max-h-[480px] max-w-full rounded-md border border-border"
            />
            {editor.isEditable && (
              <button
                type="button"
                aria-label={t('figureBlock.remove_image')}
                onClick={() => updateAttributes({ src: '' })}
                className="absolute right-2 top-2 rounded bg-page/90 p-1 text-text-secondary opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </>
        ) : (
          <label className="flex h-32 w-72 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border text-xs text-text-secondary hover:bg-hover focus-within:outline focus-within:outline-2 focus-within:outline-accent">
            <ImagePlus className="h-5 w-5" aria-hidden />
            <span>{t('figureBlock.choose_an_image')}</span>
            <input
              type="file"
              accept="image/*"
              data-testid="figure-file"
              className="sr-only"
              disabled={!editor.isEditable}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
      <figcaption className="mt-2 w-full text-center text-sm text-text-secondary">
        <span contentEditable={false} data-testid="figure-number" className="font-semibold">
          {t('figureBlock.figure')} {number ?? ''}:{' '}
        </span>
        <NodeViewContent className="figure-caption inline" />
      </figcaption>
      {editor.isEditable && (
        <div
          contentEditable={false}
          className="mt-1 flex items-center gap-1 text-[11px] text-text-tertiary opacity-0 focus-within:opacity-100 group-hover:opacity-100"
        >
          <label htmlFor={`figure-label-${pos}`}>{t('figureBlock.label_for_fig')}</label>
          <input
            id={`figure-label-${pos}`}
            data-testid="figure-label"
            value={label}
            placeholder={t('figureBlock.label_placeholder')}
            onChange={(e) => updateAttributes({ label: e.target.value.replace(/[^\w-]/g, '') })}
            className="w-24 rounded border border-border bg-page px-1 py-0.5 font-mono"
          />
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const FigureBlock = Node.create({
  name: 'figureBlock',
  group: 'block',
  content: 'inline*',
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      src: {
        default: '',
        parseHTML: (el) => el.querySelector('img')?.getAttribute('src') ?? '',
      },
      alt: {
        default: '',
        parseHTML: (el) => el.querySelector('img')?.getAttribute('alt') ?? '',
      },
      label: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-label') ?? '',
        renderHTML: (attrs) => (attrs.label ? { 'data-label': attrs.label } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-type="figure-block"]', contentElement: 'figcaption' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'figure',
      mergeAttributes(HTMLAttributes, { 'data-type': 'figure-block' }),
      ['img', { src: node.attrs.src, alt: node.attrs.alt }],
      ['figcaption', 0],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FigureView);
  },
});
