// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Force-directed graph layout with Barnes–Hut repulsion.
 *
 * Nodes repel each other (approximated with a quadtree so cost grows with n log n), linked nodes
 * pull together like springs, and a weak pull toward the centre keeps disconnected clusters in
 * view. The layout is stepped by the caller so it can be time-sliced between animation frames.
 */

export interface ForceLayoutOptions {
  /** Repulsion strength between every pair of nodes. */
  repulsion?: number;
  /** Rest length of a link. */
  linkDistance?: number;
  /** Spring stiffness of links. */
  linkStrength?: number;
  /** Pull toward the origin. */
  gravity?: number;
  /** Barnes–Hut accuracy: larger is faster and less exact. */
  theta?: number;
  /** Velocity damping per tick (0–1, closer to 1 keeps momentum). */
  friction?: number;
  /** Seed so identical graphs lay out identically. */
  seed?: number;
}

const DEFAULTS: Required<ForceLayoutOptions> = {
  repulsion: 90,
  linkDistance: 38,
  linkStrength: 0.06,
  gravity: 0.015,
  theta: 0.9,
  friction: 0.82,
  seed: 1,
};

const MAX_TREE_DEPTH = 24;

/** Small deterministic generator (mulberry32) so layouts are reproducible. */
function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ForceLayout {
  /** Interleaved positions: x0, y0, x1, y1, ... */
  readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly pinned: Uint8Array;
  private readonly edgeFrom: Int32Array;
  private readonly edgeTo: Int32Array;
  private readonly options: Required<ForceLayoutOptions>;
  /** Cooling factor; the layout is considered settled once it is small. */
  alpha = 1;

  // Quadtree storage, rebuilt every tick. Index 0 is the root.
  private treeMass: Float32Array;
  private treeX: Float32Array;
  private treeY: Float32Array;
  private treeSize: Float32Array;
  private treeCx: Float32Array;
  private treeCy: Float32Array;
  private treeChildren: Int32Array;
  private treeBody: Int32Array;
  private treeCount = 0;

  constructor(
    readonly nodeCount: number,
    edges: ReadonlyArray<readonly [number, number]>,
    options: ForceLayoutOptions = {},
  ) {
    this.options = { ...DEFAULTS, ...options };
    this.positions = new Float32Array(nodeCount * 2);
    this.velocities = new Float32Array(nodeCount * 2);
    this.pinned = new Uint8Array(nodeCount);

    const valid = edges.filter(
      ([a, b]) => a !== b && a >= 0 && b >= 0 && a < nodeCount && b < nodeCount,
    );
    this.edgeFrom = new Int32Array(valid.length);
    this.edgeTo = new Int32Array(valid.length);
    valid.forEach(([a, b], i) => {
      this.edgeFrom[i] = a;
      this.edgeTo[i] = b;
    });

    // Start on a spiral so nodes never share a position and the first frames look orderly.
    const random = makeRandom(this.options.seed);
    const spread = Math.sqrt(Math.max(nodeCount, 1)) * 14;
    for (let i = 0; i < nodeCount; i += 1) {
      const angle = i * 2.399963 + random() * 0.2;
      const radius = spread * Math.sqrt((i + 0.5) / Math.max(nodeCount, 1));
      this.positions[i * 2] = Math.cos(angle) * radius;
      this.positions[i * 2 + 1] = Math.sin(angle) * radius;
    }

    const capacity = Math.max(8, nodeCount * 4);
    this.treeMass = new Float32Array(capacity);
    this.treeX = new Float32Array(capacity);
    this.treeY = new Float32Array(capacity);
    this.treeSize = new Float32Array(capacity);
    this.treeCx = new Float32Array(capacity);
    this.treeCy = new Float32Array(capacity);
    this.treeChildren = new Int32Array(capacity * 4);
    this.treeBody = new Int32Array(capacity);
  }

  pin(index: number, x: number, y: number): void {
    this.pinned[index] = 1;
    this.positions[index * 2] = x;
    this.positions[index * 2 + 1] = y;
    this.velocities[index * 2] = 0;
    this.velocities[index * 2 + 1] = 0;
  }

  unpin(index: number): void {
    this.pinned[index] = 0;
  }

  /** Re-energises a settled layout, for example after a node is dragged. */
  reheat(alpha = 0.4): void {
    this.alpha = Math.max(this.alpha, alpha);
  }

  get settled(): boolean {
    return this.alpha < 0.02;
  }

  private newCell(cx: number, cy: number, size: number): number {
    if (this.treeCount >= this.treeMass.length) this.growTree();
    const id = this.treeCount;
    this.treeCount += 1;
    this.treeMass[id] = 0;
    this.treeX[id] = 0;
    this.treeY[id] = 0;
    this.treeCx[id] = cx;
    this.treeCy[id] = cy;
    this.treeSize[id] = size;
    this.treeBody[id] = -1;
    this.treeChildren.fill(-1, id * 4, id * 4 + 4);
    return id;
  }

  private growTree(): void {
    const capacity = this.treeMass.length * 2;
    const grow = <T extends Float32Array | Int32Array>(source: T, factor = 1): T => {
      const next = new (source.constructor as new (n: number) => T)(capacity * factor);
      next.set(source);
      return next;
    };
    this.treeMass = grow(this.treeMass);
    this.treeX = grow(this.treeX);
    this.treeY = grow(this.treeY);
    this.treeSize = grow(this.treeSize);
    this.treeCx = grow(this.treeCx);
    this.treeCy = grow(this.treeCy);
    this.treeBody = grow(this.treeBody);
    this.treeChildren = grow(this.treeChildren, 4);
  }

  private isLeaf(cell: number): boolean {
    const base = cell * 4;
    return (
      (this.treeChildren[base] as number) < 0 &&
      (this.treeChildren[base + 1] as number) < 0 &&
      (this.treeChildren[base + 2] as number) < 0 &&
      (this.treeChildren[base + 3] as number) < 0
    );
  }

  private quadrant(cell: number, x: number, y: number): number {
    return (
      (x >= (this.treeCx[cell] as number) ? 1 : 0) + (y >= (this.treeCy[cell] as number) ? 2 : 0)
    );
  }

  private childCell(cell: number, quadrant: number): number {
    const slot = cell * 4 + quadrant;
    const existing = this.treeChildren[slot] as number;
    if (existing >= 0) return existing;
    const half = (this.treeSize[cell] as number) / 2;
    const cx = (this.treeCx[cell] as number) + (quadrant & 1 ? half / 2 : -half / 2);
    const cy = (this.treeCy[cell] as number) + (quadrant & 2 ? half / 2 : -half / 2);
    const created = this.newCell(cx, cy, half);
    this.treeChildren[slot] = created;
    return created;
  }

  private insert(body: number, x: number, y: number): void {
    let cell = 0;
    for (let depth = 0; depth < MAX_TREE_DEPTH; depth += 1) {
      this.treeMass[cell] = (this.treeMass[cell] as number) + 1;
      this.treeX[cell] = (this.treeX[cell] as number) + x;
      this.treeY[cell] = (this.treeY[cell] as number) + y;

      const isLeaf = this.isLeaf(cell);
      const occupant = this.treeBody[cell] as number;
      if (isLeaf && occupant < 0 && (this.treeMass[cell] as number) === 1) {
        this.treeBody[cell] = body;
        return;
      }
      if (isLeaf && occupant >= 0) {
        // Push the existing body down one level, then continue inserting the new one.
        this.treeBody[cell] = -1;
        const ox = this.positions[occupant * 2] as number;
        const oy = this.positions[occupant * 2 + 1] as number;
        const child = this.childCell(cell, this.quadrant(cell, ox, oy));
        this.treeMass[child] = 1;
        this.treeX[child] = ox;
        this.treeY[child] = oy;
        this.treeBody[child] = occupant;
      }
      cell = this.childCell(cell, this.quadrant(cell, x, y));
    }
    // Maximum depth reached (coincident points): fold into the leaf's totals only.
    this.treeMass[cell] = (this.treeMass[cell] as number) + 1;
  }

  private buildTree(): void {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < this.nodeCount; i += 1) {
      const x = this.positions[i * 2] as number;
      const y = this.positions[i * 2 + 1] as number;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const size = Math.max(maxX - minX, maxY - minY, 1) + 1;
    this.treeCount = 0;
    this.newCell((minX + maxX) / 2, (minY + maxY) / 2, size);
    for (let i = 0; i < this.nodeCount; i += 1) {
      this.insert(i, this.positions[i * 2] as number, this.positions[i * 2 + 1] as number);
    }
  }

  private repel(body: number, fx: Float32Array): void {
    const { repulsion, theta } = this.options;
    const x = this.positions[body * 2] as number;
    const y = this.positions[body * 2 + 1] as number;
    const stack = this.stack;
    let top = 0;
    stack[top++] = 0;
    while (top > 0) {
      const cell = stack[--top] as number;
      const mass = this.treeMass[cell] as number;
      if (mass === 0) continue;
      const occupant = this.treeBody[cell] as number;
      if (occupant === body && mass === 1) continue;

      const comX = (this.treeX[cell] as number) / mass;
      const comY = (this.treeY[cell] as number) / mass;
      let dx = x - comX;
      let dy = y - comY;
      let distSq = dx * dx + dy * dy;
      const size = this.treeSize[cell] as number;
      const base = cell * 4;
      const hasChildren = !this.isLeaf(cell);

      if (!hasChildren || (size * size) / Math.max(distSq, 1e-6) < theta * theta) {
        if (distSq < 1) {
          // Nudge coincident nodes apart deterministically.
          dx = ((body % 7) - 3) * 0.1 + 0.05;
          dy = ((body % 5) - 2) * 0.1 + 0.05;
          distSq = dx * dx + dy * dy + 1;
        }
        const force = (repulsion * mass) / distSq;
        const dist = Math.sqrt(distSq);
        fx[body * 2] = (fx[body * 2] as number) + (dx / dist) * force;
        fx[body * 2 + 1] = (fx[body * 2 + 1] as number) + (dy / dist) * force;
      } else {
        for (let q = 0; q < 4; q += 1) {
          const child = this.treeChildren[base + q] as number;
          if (child >= 0) stack[top++] = child;
        }
      }
    }
  }

  private scratch: Float32Array | null = null;
  private readonly stack = new Int32Array(MAX_TREE_DEPTH * 4 + 8);

  /** Advances the simulation by one tick and returns the remaining alpha. */
  tick(): number {
    if (this.nodeCount === 0) return 0;
    const { linkDistance, linkStrength, gravity, friction } = this.options;
    const forces = this.scratch ?? new Float32Array(this.nodeCount * 2);
    this.scratch = forces;
    forces.fill(0);

    this.buildTree();
    for (let i = 0; i < this.nodeCount; i += 1) this.repel(i, forces);

    for (let e = 0; e < this.edgeFrom.length; e += 1) {
      const a = this.edgeFrom[e] as number;
      const b = this.edgeTo[e] as number;
      const dx = (this.positions[b * 2] as number) - (this.positions[a * 2] as number);
      const dy = (this.positions[b * 2 + 1] as number) - (this.positions[a * 2 + 1] as number);
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const pull = ((dist - linkDistance) * linkStrength) / dist;
      forces[a * 2] = (forces[a * 2] as number) + dx * pull;
      forces[a * 2 + 1] = (forces[a * 2 + 1] as number) + dy * pull;
      forces[b * 2] = (forces[b * 2] as number) - dx * pull;
      forces[b * 2 + 1] = (forces[b * 2 + 1] as number) - dy * pull;
    }

    for (let i = 0; i < this.nodeCount; i += 1) {
      if (this.pinned[i]) continue;
      const px = this.positions[i * 2] as number;
      const py = this.positions[i * 2 + 1] as number;
      let vx =
        ((this.velocities[i * 2] as number) + (forces[i * 2] as number) - px * gravity) * friction;
      let vy =
        ((this.velocities[i * 2 + 1] as number) + (forces[i * 2 + 1] as number) - py * gravity) *
        friction;
      // Cap speed so one strong force cannot fling a node out of the picture.
      const speed = Math.sqrt(vx * vx + vy * vy);
      const limit = 40;
      if (speed > limit) {
        vx = (vx / speed) * limit;
        vy = (vy / speed) * limit;
      }
      this.velocities[i * 2] = vx;
      this.velocities[i * 2 + 1] = vy;
      this.positions[i * 2] = px + vx * this.alpha;
      this.positions[i * 2 + 1] = py + vy * this.alpha;
    }

    this.alpha *= 0.985;
    return this.alpha;
  }

  /** Runs ticks until `budgetMs` has elapsed or the layout settles. Returns ticks performed. */
  run(budgetMs: number, now: () => number = () => performance.now()): number {
    const start = now();
    let ticks = 0;
    while (!this.settled && now() - start < budgetMs) {
      this.tick();
      ticks += 1;
    }
    return ticks;
  }

  /** Bounding box of all node positions. */
  bounds(): { minX: number; minY: number; maxX: number; maxY: number } {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < this.nodeCount; i += 1) {
      const x = this.positions[i * 2] as number;
      const y = this.positions[i * 2 + 1] as number;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (this.nodeCount === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    return { minX, minY, maxX, maxY };
  }
}

/** Indices reachable from `start` within `depth` hops (including `start`). */
export function neighbourhood(
  nodeCount: number,
  edges: ReadonlyArray<readonly [number, number]>,
  start: number,
  depth: number,
): Set<number> {
  const adjacency: number[][] = Array.from({ length: nodeCount }, () => []);
  for (const [a, b] of edges) {
    adjacency[a]?.push(b);
    adjacency[b]?.push(a);
  }
  const seen = new Set<number>([start]);
  let frontier = [start];
  for (let hop = 0; hop < depth; hop += 1) {
    const next: number[] = [];
    for (const node of frontier) {
      for (const neighbour of adjacency[node] ?? []) {
        if (!seen.has(neighbour)) {
          seen.add(neighbour);
          next.push(neighbour);
        }
      }
    }
    frontier = next;
  }
  return seen;
}
