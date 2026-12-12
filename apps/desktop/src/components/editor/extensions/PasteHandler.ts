// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

export const PasteHandlerPluginKey = new PluginKey('pasteHandler');

export const PasteHandler = Extension.create({
  name: 'pasteHandler',

  addProseMirrorPlugins() {
    const editor = this.editor;

    return [
      new Plugin({
        key: PasteHandlerPluginKey,
        props: {
          handlePaste(_view, event) {
            const clipboardData = event.clipboardData;
            if (!clipboardData) return false;

            // 1. Handle image paste from clipboard
            if (clipboardData.files && clipboardData.files.length > 0) {
              const file = clipboardData.files[0];
              if (file?.type.startsWith('image/')) {
                event.preventDefault();
                const reader = new FileReader();
                reader.onload = () => {
                  const dataUrl = reader.result as string;
                  if (dataUrl) {
                    editor
                      .chain()
                      .focus()
                      .insertContent({
                        type: 'imageBlock',
                        attrs: {
                          src: dataUrl,
                          alt: file.name,
                          caption: file.name,
                        },
                      })
                      .run();
                  }
                };
                reader.readAsDataURL(file);
                return true;
              }
            }

            // 2. Handle Markdown paste if clipboard only has plain text or markdown
            const text = clipboardData.getData('text/plain');
            const html = clipboardData.getData('text/html');

            // If there is no rich HTML and text looks like Markdown
            if (text && (!html || html.length < text.length * 1.2)) {
              const isMarkdown =
                /^#{1,3}\s/m.test(text) ||
                /^[-*]\s/m.test(text) ||
                /^\d+\.\s/m.test(text) ||
                /^>\s/m.test(text) ||
                /```[\s\S]*?```/m.test(text) ||
                /^- \[[ x]\]\s/m.test(text);

              if (isMarkdown) {
                event.preventDefault();
                const lines = text.split('\n');
                const contentNodes: unknown[] = [];
                let inCodeBlock = false;
                let codeBlockLines: string[] = [];
                let codeLang = 'typescript';

                for (let i = 0; i < lines.length; i++) {
                  const line = lines[i] ?? '';

                  if (line.startsWith('```')) {
                    if (inCodeBlock) {
                      contentNodes.push({
                        type: 'codeBlock',
                        attrs: { language: codeLang },
                        content: [{ type: 'text', text: codeBlockLines.join('\n') }],
                      });
                      inCodeBlock = false;
                      codeBlockLines = [];
                    } else {
                      inCodeBlock = true;
                      codeLang = line.slice(3).trim() || 'typescript';
                    }
                    continue;
                  }

                  if (inCodeBlock) {
                    codeBlockLines.push(line);
                    continue;
                  }

                  if (line.startsWith('### ')) {
                    contentNodes.push({
                      type: 'heading',
                      attrs: { level: 3 },
                      content: [{ type: 'text', text: line.slice(4) }],
                    });
                  } else if (line.startsWith('## ')) {
                    contentNodes.push({
                      type: 'heading',
                      attrs: { level: 2 },
                      content: [{ type: 'text', text: line.slice(3) }],
                    });
                  } else if (line.startsWith('# ')) {
                    contentNodes.push({
                      type: 'heading',
                      attrs: { level: 1 },
                      content: [{ type: 'text', text: line.slice(2) }],
                    });
                  } else if (line.startsWith('> ')) {
                    contentNodes.push({
                      type: 'blockquote',
                      content: [
                        { type: 'paragraph', content: [{ type: 'text', text: line.slice(2) }] },
                      ],
                    });
                  } else if (line.startsWith('- [ ] ') || line.startsWith('- [x] ')) {
                    const checked = line.startsWith('- [x] ');
                    contentNodes.push({
                      type: 'taskList',
                      content: [
                        {
                          type: 'taskItem',
                          attrs: { checked },
                          content: [
                            { type: 'paragraph', content: [{ type: 'text', text: line.slice(6) }] },
                          ],
                        },
                      ],
                    });
                  } else if (line.startsWith('- ') || line.startsWith('* ')) {
                    contentNodes.push({
                      type: 'bulletList',
                      content: [
                        {
                          type: 'listItem',
                          content: [
                            { type: 'paragraph', content: [{ type: 'text', text: line.slice(2) }] },
                          ],
                        },
                      ],
                    });
                  } else if (/^\d+\.\s/.test(line)) {
                    const match = line.match(/^\d+\.\s(.*)$/);
                    contentNodes.push({
                      type: 'orderedList',
                      content: [
                        {
                          type: 'listItem',
                          content: [
                            {
                              type: 'paragraph',
                              content: [{ type: 'text', text: match ? match[1] : line }],
                            },
                          ],
                        },
                      ],
                    });
                  } else if (line.trim() === '---') {
                    contentNodes.push({ type: 'horizontalRule' });
                  } else if (line.trim().length > 0) {
                    contentNodes.push({
                      type: 'paragraph',
                      content: [{ type: 'text', text: line }],
                    });
                  }
                }

                if (contentNodes.length > 0) {
                  editor.chain().focus().insertContent(contentNodes).run();
                  return true;
                }
              }
            }

            return false;
          },
        },
      }),
    ];
  },
});
