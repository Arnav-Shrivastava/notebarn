// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { mergeAttributes, Node } from '@tiptap/core';
import {
  NodeViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import { Check, Copy } from 'lucide-react';
import * as React from 'react';
import { t } from '../../../lib/i18n';

export const SUPPORTED_LANGUAGES = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'rust', label: 'Rust' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'sql', label: 'SQL' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
];

function CodeBlockComponent({ node, updateAttributes }: NodeViewProps) {
  const [copied, setCopied] = React.useState(false);
  const language = node.attrs.language || 'typescript';

  const handleCopy = async () => {
    const code = node.textContent;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy code:', err);
    }
  };

  return (
    <NodeViewWrapper className="notebarn-codeblock relative my-3 rounded-lg border border-border bg-[#18181b] text-[#f4f4f5] shadow-xs overflow-hidden">
      {/* Code Header Bar */}
      <div className="flex items-center justify-between border-b border-[#27272a] bg-[#09090b]/60 px-3 py-1.5 text-xs select-none">
        <select
          value={language}
          onChange={(e) => updateAttributes({ language: e.target.value })}
          className="bg-transparent font-medium text-[#a1a1aa] hover:text-[#f4f4f5] focus:outline-none cursor-pointer"
        >
          {SUPPORTED_LANGUAGES.map((lang) => (
            <option key={lang.value} value={lang.value} className="bg-[#18181b] text-[#f4f4f5]">
              {lang.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[#a1a1aa] hover:bg-[#27272a] hover:text-[#f4f4f5] transition-colors"
          title={t('codeBlockShiki.copy_code_to_clipboard')}
          aria-label={t('codeBlockShiki.copy_code_to_clipboard')}
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400 font-medium">{t('codeBlockShiki.copied')}</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>{t('codeBlockShiki.copy')}</span>
            </>
          )}
        </button>
      </div>

      {/* Code Editor Body */}
      <pre className="p-3 font-mono text-xs leading-relaxed overflow-x-auto focus:outline-none">
        <NodeViewContent className={`language-${language}`} />
      </pre>
    </NodeViewWrapper>
  );
}

export const CodeBlockShiki = Node.create({
  name: 'codeBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  addAttributes() {
    return {
      language: {
        default: 'typescript',
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'pre',
        preserveWhitespace: 'full',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'pre',
      mergeAttributes(HTMLAttributes, { class: 'notebarn-codeblock' }),
      ['code', {}, 0],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockComponent);
  },
});
