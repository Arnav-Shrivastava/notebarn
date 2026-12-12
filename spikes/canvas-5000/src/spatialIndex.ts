// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import RBush from 'rbush';
import type { RichCardData } from './data';

export interface SpatialItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  card: RichCardData;
}

export class CardSpatialIndex {
  private tree: RBush<SpatialItem>;
  private itemMap: Map<string, SpatialItem>;

  constructor(cards: RichCardData[]) {
    this.tree = new RBush<SpatialItem>();
    this.itemMap = new Map();
    this.load(cards);
  }

  public load(cards: RichCardData[]) {
    this.tree.clear();
    this.itemMap.clear();

    const items: SpatialItem[] = cards.map((card) => {
      const item: SpatialItem = {
        minX: card.x,
        minY: card.y,
        maxX: card.x + card.width,
        maxY: card.y + card.height,
        card,
      };
      this.itemMap.set(card.id, item);
      return item;
    });

    this.tree.load(items);
  }

  public updateCardPosition(card: RichCardData) {
    const oldItem = this.itemMap.get(card.id);
    if (oldItem) {
      this.tree.remove(oldItem);
    }
    const newItem: SpatialItem = {
      minX: card.x,
      minY: card.y,
      maxX: card.x + card.width,
      maxY: card.y + card.height,
      card,
    };
    this.itemMap.set(card.id, newItem);
    this.tree.insert(newItem);
  }

  public query(box: { minX: number; minY: number; maxX: number; maxY: number }): RichCardData[] {
    const items = this.tree.search(box);
    return items.map((i) => i.card);
  }

  public totalCount(): number {
    return this.itemMap.size;
  }
}

