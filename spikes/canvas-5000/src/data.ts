// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export interface RichCardData {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  body: string;
  citation: string;
  hasImage: boolean;
  imageUrl?: string;
  color: string;
  tag: string;
}

export interface ConnectorData {
  id: string;
  sourceId: string;
  targetId: string;
  label?: string;
}

const SAMPLE_CITATIONS = [
  'Vaswani et al. (2017) NeurIPS',
  'Shannon, C. E. (1948) Bell Syst. Tech. J.',
  'He et al. (2016) CVPR',
  'Dean & Ghemawat (2004) OSDI',
  'Turing, A. M. (1950) Mind 59',
  'Lamport, L. (1978) Commun. ACM',
  'LeCun et al. (1998) Proc. IEEE',
  'Devlin et al. (2018) NAACL-HLT',
  'Sutskever et al. (2014) NeurIPS',
  'Goodfellow et al. (2014) NeurIPS',
  'Silver et al. (2016) Nature',
  'Brown et al. (2020) NeurIPS',
  'Radford et al. (2019) OpenAI Tech',
  'Kaplan et al. (2020) arXiv:2001.08361',
  'Chinchilla, H. et al. (2022) NeurIPS',
];

const SAMPLE_TAGS = ['Architecture', 'Empirical', 'Theory', 'Systems', 'Methodology', 'Survey', 'Evaluation'];

const SAMPLE_COLORS = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#8b5cf6', // purple
  '#f59e0b', // amber
  '#ec4899', // pink
  '#06b6d4', // cyan
];

const VOCAB_FRAGMENTS = [
  'The transformer architecture relies entirely on self-attention mechanisms to compute representations of input and output without using sequence-aligned RNNs or convolution.',
  'We demonstrate that multi-head attention allows the model to jointly attend to information from different representation subspaces at different positions.',
  'Residual connections around each sub-layer facilitate gradient propagation throughout deep computational graphs, stabilizing training across hundreds of layers.',
  'Empirical evaluations across standard academic translation benchmarks reveal significant gains in BLEU scores alongside a substantial reduction in compute budget.',
  'Decoupled weight decay regularization significantly improves generalization performance compared to standard L2 regularization in adaptive stochastic gradient methods.',
  'Asynchronous state replication protocols guarantee linearizability under partial network partitions by employing hybrid logical clocks with bounded drift bounds.',
  'In-context learning emerges as an implicit meta-optimization process where forward activation dynamics implicitly simulate gradient steps over prompt demonstrations.',
  'We analyze the convergence bounds under non-convex loss surfaces, establishing that over-parameterization eliminates spurious local minima when initialization is bounded.',
  'Hierarchical spatial indexing provides O(log N) lookup efficiency for 2D viewport intersection queries, pruning off-screen primitives prior to rasterization.',
  'Local-first software architectures prioritize user data sovereignty, ensuring zero network dependencies for core editing, reading, and knowledge-graph navigation.',
];

// Generate simple SVG diagrams as data URIs (offline, fast, no external network requests)
function generateSvgDiagram(seed: number): string {
  const type = seed % 3;
  if (type === 0) {
    // Loss curve
    const path = `M 10,70 Q 50,${20 + (seed % 30)} 90,${50 + (seed % 20)} T 190,${15 + (seed % 15)}`;
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="90" viewBox="0 0 200 90"><rect width="200" height="90" fill="%23f1f5f9" rx="4"/><path d="${path}" fill="none" stroke="%233b82f6" stroke-width="2.5"/><circle cx="190" cy="${15 + (seed % 15)}" r="4" fill="%23ef4444"/><text x="12" y="20" font-family="sans-serif" font-size="10" fill="%2364748b">Loss Curve</text></svg>`;
  } else if (type === 1) {
    // Bar chart
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="90" viewBox="0 0 200 90"><rect width="200" height="90" fill="%23f1f5f9" rx="4"/><rect x="25" y="30" width="24" height="48" fill="%233b82f6" rx="2"/><rect x="65" y="18" width="24" height="60" fill="%2310b981" rx="2"/><rect x="105" y="42" width="24" height="36" fill="%238b5cf6" rx="2"/><rect x="145" y="24" width="24" height="54" fill="%23f59e0b" rx="2"/><line x1="15" y1="78" x2="185" y2="78" stroke="%23cbd5e1" stroke-width="1.5"/></svg>`;
  } else {
    // Layer network diagram
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="90" viewBox="0 0 200 90"><rect width="200" height="90" fill="%23f8fafc" rx="4"/><circle cx="35" cy="45" r="12" fill="%23dbeafe" stroke="%233b82f6" stroke-width="1.5"/><circle cx="100" cy="25" r="12" fill="%23dcfce7" stroke="%2310b981" stroke-width="1.5"/><circle cx="100" cy="65" r="12" fill="%23dcfce7" stroke="%2310b981" stroke-width="1.5"/><circle cx="165" cy="45" r="12" fill="%23f3e8ff" stroke="%238b5cf6" stroke-width="1.5"/><line x1="47" y1="41" x2="88" y2="28" stroke="%2394a3b8" stroke-width="1.5"/><line x1="47" y1="49" x2="88" y2="62" stroke="%2394a3b8" stroke-width="1.5"/><line x1="112" y1="28" x2="153" y2="41" stroke="%2394a3b8" stroke-width="1.5"/><line x1="112" y1="62" x2="153" y2="49" stroke="%2394a3b8" stroke-width="1.5"/></svg>`;
  }
}

// Generate realistic body text between 40 and 120 words
function generateCardBody(seed: number): string {
  // Combine 2-4 fragments
  const count = 2 + (seed % 3);
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const idx = (seed * 3 + i * 7) % VOCAB_FRAGMENTS.length;
    parts.push(VOCAB_FRAGMENTS[idx]!);
  }
  return parts.join(' ');
}

// Deterministic pseudo-random number generator
function createRng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function generateCardDataset(totalCount: number = 5000): {
  cards: RichCardData[];
  connectors: ConnectorData[];
} {
  const rng = createRng(42);
  const cards: RichCardData[] = [];
  const connectors: ConnectorData[] = [];

  // Card dimensions
  const cardWidth = 280;
  const colSpacing = 360; // gap of 80px
  const rowSpacing = 320; // gap of ~80-100px

  // Arrange in a wide 2D cluster / grid layout
  const cols = Math.ceil(Math.sqrt(totalCount * 1.5)); // e.g. ~87 cols for 5000

  for (let i = 0; i < totalCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);

    // Add small organic jitter
    const jitterX = (rng() - 0.5) * 40;
    const jitterY = (rng() - 0.5) * 40;

    const x = Math.round(col * colSpacing + jitterX);
    const y = Math.round(row * rowSpacing + jitterY);

    const hasImage = i % 4 === 0; // 25% have diagrams
    const height = hasImage ? 270 : 190;

    const citation = SAMPLE_CITATIONS[i % SAMPLE_CITATIONS.length]!;
    const color = SAMPLE_COLORS[i % SAMPLE_COLORS.length]!;
    const tag = SAMPLE_TAGS[i % SAMPLE_TAGS.length]!;
    const body = generateCardBody(i);

    cards.push({
      id: `card-${i}`,
      x,
      y,
      width: cardWidth,
      height,
      title: `Note #${i + 1}: ${tag} Insights`,
      body,
      citation,
      hasImage,
      imageUrl: hasImage ? generateSvgDiagram(i) : undefined,
      color,
      tag,
    });
  }

  // Generate citation connections between neighboring and reference cards (~0.8-1 connector per card)
  const connectorCount = Math.floor(totalCount * 0.7);
  for (let c = 0; c < connectorCount; c++) {
    const srcIdx = c;
    // Connect to a nearby card in the cluster
    const offset = 1 + Math.floor(rng() * 12);
    const targetIdx = (srcIdx + offset) % totalCount;
    if (srcIdx !== targetIdx) {
      connectors.push({
        id: `conn-${srcIdx}-${targetIdx}`,
        sourceId: `card-${srcIdx}`,
        targetId: `card-${targetIdx}`,
        label: c % 5 === 0 ? 'cites' : undefined,
      });
    }
  }

  return { cards, connectors };
}

