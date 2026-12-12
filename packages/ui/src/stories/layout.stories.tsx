// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Avatar, AvatarFallback } from '../components/avatar';
import { Divider } from '../components/divider';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../components/resizable';
import { ScrollArea } from '../components/scroll-area';
import { Skeleton } from '../components/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/tabs';

export const LayoutComponents = () => {
  return (
    <div className="flex flex-col gap-8 max-w-xl">
      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">Tabs</h3>
        <Tabs defaultValue="editor">
          <TabsList aria-label="Editor modes">
            <TabsTrigger value="editor">Document</TabsTrigger>
            <TabsTrigger value="pdf">PDF Reader</TabsTrigger>
            <TabsTrigger value="canvas">Canvas</TabsTrigger>
            <TabsTrigger value="meta">Properties</TabsTrigger>
          </TabsList>
          <TabsContent
            value="editor"
            className="p-3 border border-[var(--border)] rounded-[var(--r-md)]"
          >
            <h4 className="text-sm font-medium mb-1">Editor View</h4>
            <p className="text-xs text-[var(--text-secondary)]">
              Block-based document editor with slash commands.
            </p>
          </TabsContent>
          <TabsContent
            value="pdf"
            className="p-3 border border-[var(--border)] rounded-[var(--r-md)]"
          >
            <h4 className="text-sm font-medium mb-1">PDF Reader View</h4>
            <p className="text-xs text-[var(--text-secondary)]">
              Dual-page reader with highlights and text extraction.
            </p>
          </TabsContent>
          <TabsContent
            value="canvas"
            className="p-3 border border-[var(--border)] rounded-[var(--r-md)]"
          >
            <h4 className="text-sm font-medium mb-1">Infinite Canvas</h4>
            <p className="text-xs text-[var(--text-secondary)]">
              Visual cards and spatial relations.
            </p>
          </TabsContent>
          <TabsContent
            value="meta"
            className="p-3 border border-[var(--border)] rounded-[var(--r-md)]"
          >
            <h4 className="text-sm font-medium mb-1">Metadata Properties</h4>
            <p className="text-xs text-[var(--text-secondary)]">Zotero-like citation schema.</p>
          </TabsContent>
        </Tabs>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Dividers & Avatars
        </h3>
        <div className="flex items-center gap-4">
          <Avatar>
            <AvatarFallback>AS</AvatarFallback>
          </Avatar>
          <span className="text-xs text-[var(--text-secondary)]">Mira Okonkwo (Local user)</span>
        </div>
        <Divider className="my-4" />
        <div className="text-xs text-[var(--text-tertiary)]">Section after hairline divider</div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Skeletons (Content Placeholders)
        </h3>
        <div className="flex flex-col gap-2.5 max-w-sm">
          <Skeleton className="h-6 w-3/4 rounded-[var(--r-sm)]" />
          <Skeleton className="h-4 w-full rounded-[var(--r-sm)]" />
          <Skeleton className="h-4 w-5/6 rounded-[var(--r-sm)]" />
          <div className="flex gap-2 pt-2">
            <Skeleton className="h-7 w-20 rounded-[var(--r-sm)]" />
            <Skeleton className="h-7 w-24 rounded-[var(--r-sm)]" />
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">ScrollArea</h3>
        <ScrollArea className="h-32 w-full rounded-[var(--r-md)] border border-[var(--border)] p-3">
          <div className="text-xs space-y-2">
            {[
              'Vaswani et al. (2017) — Attention Is All You Need',
              'Devlin et al. (2018) — BERT: Pre-training Deep Bidirectional Transformers',
              'Brown et al. (2020) — Language Models are Few-Shot Learners',
              'Touvron et al. (2023) — LLaMA: Open Foundation Models',
              'Kaplan et al. (2020) — Scaling Laws for Neural Language Models',
              'Chowdhery et al. (2022) — PaLM: Scaling Language Modeling with Pathways',
              'Radford et al. (2019) — Language Models are Unsupervised Multitask Learners',
              'He et al. (2015) — Deep Residual Learning for Image Recognition',
              'Srivastava et al. (2014) — Dropout: A Simple Way to Prevent Neural Networks',
              'Kingma & Ba (2014) — Adam: A Method for Stochastic Optimization',
              'Goodfellow et al. (2014) — Generative Adversarial Networks',
              'Silver et al. (2016) — Mastering the game of Go with deep neural networks',
            ].map((title) => (
              <div key={title} className="text-[var(--text-secondary)]">
                {title}
              </div>
            ))}
          </div>
        </ScrollArea>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Resizable Panels
        </h3>
        <div className="h-40 w-full rounded-[var(--r-md)] border border-[var(--border)] overflow-hidden">
          <ResizablePanelGroup direction="horizontal">
            <ResizablePanel
              id="story-sidebar"
              defaultSize={35}
              minSize={20}
              className="p-3 bg-[var(--bg-sidebar)]"
            >
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Sidebar (240px default)
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle id="story-handle" />
            <ResizablePanel
              id="story-editor"
              defaultSize={65}
              minSize={30}
              className="p-3 bg-[var(--bg-page)]"
            >
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Editor (Measure 720px)
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      </div>
    </div>
  );
};
