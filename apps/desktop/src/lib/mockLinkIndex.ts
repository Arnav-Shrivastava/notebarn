// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  Annotation,
  Backlink,
  BrokenLink,
  ExtractedLink,
  GraphData,
  GraphEdge,
  GraphNode,
  HighlightCard,
  ItemDetail,
  Link,
  LinkSuggestion,
  Page,
  SyncPageLinksInput,
  SyncPageLinksResult,
  UnlinkedMention,
} from '@notebarn/core';

/** The slice of the browser mock store the link index reads from. */
export interface MockWorld {
  pages: Page[];
  items: ItemDetail[];
  cards: HighlightCard[];
  annotations: Annotation[];
  bodies: Map<string, string>;
}

const SNIPPET_RADIUS = 50;
const MAX_SUGGESTIONS = 3;

function keyOf(link: Pick<ExtractedLink, 'targetId' | 'targetType' | 'linkType'>): string {
  return `${link.targetId}|${link.targetType}|${link.linkType}`;
}

function snippetAround(body: string, needle: string): string | null {
  const start = body.toLowerCase().indexOf(needle.toLowerCase());
  if (start === -1) return null;
  const from = Math.max(0, start - SNIPPET_RADIUS);
  const to = Math.min(body.length, start + needle.length + SNIPPET_RADIUS);
  const text = body.slice(from, to).split(/\s+/).filter(Boolean).join(' ');
  return `${from > 0 ? '…' : ''}${text}${to < body.length ? '…' : ''}`;
}

/** In-memory twin of the Rust link index, used when the app runs in a plain browser. */
export class MockLinkIndex {
  private links: Link[] = [];
  private counter = 0;

  constructor(private readonly world: () => MockWorld) {}

  private nextId(): string {
    this.counter += 1;
    return `link-${Date.now()}-${this.counter}`;
  }

  sync(input: SyncPageLinksInput): SyncPageLinksResult {
    const now = new Date().toISOString();
    const wanted = new Map<string, ExtractedLink>();
    for (const link of input.links) {
      if (link.targetId === input.pageId && link.targetType === 'page') continue;
      const key = keyOf(link);
      if (!wanted.has(key)) wanted.set(key, link);
    }

    const existing = new Map<string, Link>();
    for (const row of this.links) {
      if (row.sourceId === input.pageId && row.sourceType === 'page') {
        existing.set(keyOf(row), row);
      }
    }

    const result: SyncPageLinksResult = { added: 0, updated: 0, removed: 0 };
    for (const [key, link] of wanted) {
      const row = existing.get(key);
      if (!row) {
        this.links.push({
          id: this.nextId(),
          workspaceId: input.workspaceId,
          sourceId: input.pageId,
          sourceType: 'page',
          targetId: link.targetId,
          targetType: link.targetType,
          linkType: link.linkType,
          label: link.label,
          context: link.context,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          hlc: '0',
        });
        result.added += 1;
      } else if (row.deletedAt) {
        Object.assign(row, {
          deletedAt: null,
          label: link.label,
          context: link.context,
          updatedAt: now,
        });
        result.added += 1;
      } else if (row.label !== link.label || row.context !== link.context) {
        Object.assign(row, { label: link.label, context: link.context, updatedAt: now });
        result.updated += 1;
      }
    }
    for (const [key, row] of existing) {
      if (!row.deletedAt && !wanted.has(key)) {
        row.deletedAt = now;
        row.updatedAt = now;
        result.removed += 1;
      }
    }
    return result;
  }

  /** Live link rows, for the canvas signals query. */
  liveLinks(): { sourceType: string; sourceId: string; targetType: string; targetId: string }[] {
    return this.links.filter((l) => !l.deletedAt);
  }

  getBacklinks(targetId: string, targetType: string): Backlink[] {
    const { pages } = this.world();
    const out: Backlink[] = [];
    for (const row of this.links) {
      if (row.deletedAt || row.targetId !== targetId || row.targetType !== targetType) continue;
      const source = pages.find((p) => p.id === row.sourceId && !p.deletedAt);
      if (!source) continue;
      out.push({
        linkId: row.id,
        sourceId: row.sourceId,
        sourceType: row.sourceType,
        sourceTitle: source.title,
        linkType: row.linkType,
        context: row.context,
      });
    }
    return out.sort((a, b) => a.sourceTitle.localeCompare(b.sourceTitle));
  }

  private targetState(row: Link): 'ok' | 'deleted' | 'missing' {
    const world = this.world();
    switch (row.targetType) {
      case 'page': {
        const t = world.pages.find((p) => p.id === row.targetId);
        return !t ? 'missing' : t.deletedAt ? 'deleted' : 'ok';
      }
      case 'reference': {
        const t = world.items.find((i) => i.reference.id === row.targetId);
        return !t ? 'missing' : t.reference.deletedAt ? 'deleted' : 'ok';
      }
      case 'highlight_card': {
        const t = world.cards.find((c) => c.id === row.targetId);
        return !t ? 'missing' : t.deletedAt ? 'deleted' : 'ok';
      }
      case 'annotation': {
        const t = world.annotations.find((a) => a.id === row.targetId);
        return !t ? 'missing' : t.deletedAt ? 'deleted' : 'ok';
      }
      default:
        return 'ok';
    }
  }

  listBroken(workspaceId: string, sourcePageId: string | null): BrokenLink[] {
    const { pages } = this.world();
    const out: BrokenLink[] = [];
    for (const row of this.links) {
      if (row.deletedAt || row.workspaceId !== workspaceId) continue;
      if (sourcePageId && row.sourceId !== sourcePageId) continue;
      const source = pages.find((p) => p.id === row.sourceId && !p.deletedAt);
      if (!source) continue;
      const state = this.targetState(row);
      if (state === 'ok') continue;

      const needle = (row.label ?? '').trim().toLowerCase();
      const suggestions: LinkSuggestion[] =
        needle.length < 2
          ? []
          : pages
              .filter(
                (p) =>
                  !p.deletedAt &&
                  p.id !== row.targetId &&
                  (p.title.toLowerCase().includes(needle) ||
                    needle.includes(p.title.toLowerCase())),
              )
              .sort((a, b) => a.title.length - b.title.length)
              .slice(0, MAX_SUGGESTIONS)
              .map((p) => ({ id: p.id, targetType: 'page', title: p.title }));

      out.push({
        linkId: row.id,
        sourceId: row.sourceId,
        sourceTitle: source.title,
        targetId: row.targetId,
        targetType: row.targetType,
        label: row.label,
        reason: state,
        suggestions,
      });
    }
    return out;
  }

  scanUnlinkedMentions(pageId: string): UnlinkedMention[] {
    const { pages, bodies } = this.world();
    const target = pages.find((p) => p.id === pageId && !p.deletedAt);
    const title = target?.title.trim() ?? '';
    if (!target || title.length < 3) return [];

    const out: UnlinkedMention[] = [];
    for (const page of pages) {
      if (page.id === pageId || page.deletedAt || page.workspaceId !== target.workspaceId) continue;
      const alreadyLinked = this.links.some(
        (l) =>
          !l.deletedAt &&
          l.sourceId === page.id &&
          l.targetId === pageId &&
          l.targetType === 'page',
      );
      if (alreadyLinked) continue;
      const snippet = snippetAround(bodies.get(page.id) ?? '', title);
      if (snippet) out.push({ pageId: page.id, pageTitle: page.title, snippet });
    }
    return out.sort((a, b) => a.pageTitle.localeCompare(b.pageTitle)).slice(0, 50);
  }

  graph(workspaceId: string): GraphData {
    const { pages, items, cards } = this.world();
    const nodes: GraphNode[] = [];
    const index = new Map<string, GraphNode>();
    const add = (node: GraphNode) => {
      index.set(node.id, node);
      nodes.push(node);
    };

    for (const p of pages) {
      if (p.workspaceId === workspaceId && !p.deletedAt) {
        add({ id: p.id, nodeType: 'page', label: p.title, group: null, degree: 0 });
      }
    }
    for (const item of items) {
      if (item.reference.workspaceId === workspaceId && !item.reference.deletedAt) {
        add({
          id: item.reference.id,
          nodeType: 'reference',
          label: item.reference.title,
          group: item.collections[0]?.name ?? null,
          degree: 0,
        });
      }
    }

    const edges: GraphEdge[] = [];
    const seen = new Set<string>();
    const connect = (source: string, target: string, edgeType: string) => {
      if (source === target) return;
      const a = index.get(source);
      const b = index.get(target);
      if (!a || !b) return;
      const key = `${source}|${target}|${edgeType}`;
      if (seen.has(key)) return;
      seen.add(key);
      a.degree += 1;
      b.degree += 1;
      edges.push({ source, target, edgeType });
    };

    for (const card of cards) {
      if (card.workspaceId !== workspaceId || card.deletedAt) continue;
      const linked =
        (card.pageId && index.has(card.pageId)) ||
        (card.referenceId && index.has(card.referenceId));
      if (!linked) continue;
      add({
        id: card.id,
        nodeType: 'highlight_card',
        label: card.quote.slice(0, 60),
        group: null,
        degree: 0,
      });
      if (card.pageId) connect(card.pageId, card.id, 'quote');
      if (card.referenceId) connect(card.id, card.referenceId, 'quote');
    }

    for (const row of this.links) {
      if (row.deletedAt || row.workspaceId !== workspaceId || row.sourceType !== 'page') continue;
      const edgeType =
        row.linkType === 'citation' ? 'citation' : row.linkType === 'quote' ? 'quote' : 'link';
      connect(row.sourceId, row.targetId, edgeType);
    }
    for (const item of items) {
      for (const relation of item.relations) {
        if (!relation.deletedAt) {
          connect(relation.sourceReferenceId, relation.targetReferenceId, 'relation');
        }
      }
    }
    return { nodes, edges };
  }
}
