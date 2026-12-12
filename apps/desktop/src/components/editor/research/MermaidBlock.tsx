// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Code2, Eye } from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';

type MermaidApi = typeof import('mermaid').default;

const DEFAULT_SOURCE = `flowchart LR
  A[Question] --> B[Method]
  B --> C[Results]`;

const RENDER_DEBOUNCE_MS = 350;

let mermaidPromise: Promise<MermaidApi> | null = null;
let renderCounter = 0;

/** Mermaid is bundled with the app and loaded on first use; diagrams never touch the network. */
export function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((mod) => mod.default);
  }
  return mermaidPromise;
}

function currentTheme(): 'dark' | 'default' {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'default';
}

export type DiagramRender = { ok: true; svg: string } | { ok: false; error: string };

export async function renderDiagram(source: string): Promise<DiagramRender> {
  if (!source.trim())
    return { ok: false, error: t('mermaidBlock.write_some_mermaid_source_to_see') };
  const mermaid = await loadMermaid();
  // Initialising per render picks up the current light or dark theme.
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: currentTheme(),
    fontFamily: 'inherit',
  });
  renderCounter += 1;
  const id = `notebarn-mermaid-${renderCounter}`;
  try {
    const { svg } = await mermaid.render(id, source);
    return { ok: true, svg };
  } catch (err) {
    // Mermaid leaves a temporary error element in the body when parsing fails.
    document.getElementById(`d${id}`)?.remove();
    document.getElementById(id)?.remove();
    const message =
      err instanceof Error ? err.message : t('mermaidBlock.the_diagram_could_not_be_drawn');
    return { ok: false, error: message.split('\n')[0] ?? message };
  }
}

function MermaidView({ node, editor, updateAttributes }: NodeViewProps) {
  const source = String(node.attrs.source ?? '');
  const [editing, setEditing] = React.useState(false);
  const [result, setResult] = React.useState<DiagramRender | null>(null);
  const [theme, setTheme] = React.useState(currentTheme);

  React.useEffect(() => {
    const observer = new MutationObserver(() => setTheme(currentTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: theme change must re-render the diagram
  React.useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(async () => {
      const next = await renderDiagram(source);
      if (!cancelled) setResult(next);
    }, RENDER_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [source, theme]);

  return (
    <NodeViewWrapper
      data-testid="mermaid-block"
      className="mermaid-block group my-3 rounded-md border border-border bg-surface/40 p-3"
    >
      <div contentEditable={false}>
        <div className="mb-2 flex items-center justify-between text-xs text-text-tertiary">
          <span className="font-semibold uppercase tracking-wider">
            {t('mermaidBlock.diagram')}
          </span>
          {editor.isEditable && (
            <button
              type="button"
              data-testid="mermaid-toggle"
              aria-pressed={editing}
              onClick={() => setEditing((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-text-secondary hover:bg-hover"
            >
              {editing ? (
                <Eye className="h-3 w-3" aria-hidden />
              ) : (
                <Code2 className="h-3 w-3" aria-hidden />
              )}
              {editing ? t('mermaidBlock.hide_source') : t('mermaidBlock.edit_source')}
            </button>
          )}
        </div>

        {editing && (
          <textarea
            data-testid="mermaid-source"
            value={source}
            rows={Math.min(12, Math.max(4, source.split('\n').length + 1))}
            spellCheck={false}
            aria-label={t('mermaidBlock.mermaid_diagram_source')}
            onChange={(e) => updateAttributes({ source: e.target.value })}
            className="mb-2 w-full resize-y rounded border border-border bg-page px-2 py-1.5 font-mono text-[12px] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          />
        )}

        <div
          data-testid="mermaid-preview"
          aria-live="polite"
          className="overflow-x-auto text-center"
        >
          {!result && (
            <p className="text-xs text-text-tertiary">{t('mermaidBlock.drawing_diagram')}</p>
          )}
          {result?.ok && (
            // biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid output with securityLevel "strict"
            <div data-testid="mermaid-svg" dangerouslySetInnerHTML={{ __html: result.svg }} />
          )}
          {result && !result.ok && (
            <p data-testid="mermaid-error" className="text-left text-xs text-danger">
              {result.error}
            </p>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const MermaidBlock = Node.create({
  name: 'mermaidBlock',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      source: {
        default: DEFAULT_SOURCE,
        parseHTML: (el) => el.getAttribute('data-source') ?? DEFAULT_SOURCE,
        renderHTML: (attrs) => ({ 'data-source': attrs.source }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="mermaid-block"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'mermaid-block' }),
      ['pre', node.attrs.source],
    ];
  },

  renderText({ node }) {
    return `\`\`\`mermaid\n${node.attrs.source}\n\`\`\``;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MermaidView);
  },
});
