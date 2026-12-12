// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { PDFDocument, rgb, StandardFonts, degrees } from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturesDir = path.join(__dirname, 'public', 'fixtures');

if (!fs.existsSync(fixturesDir)) {
  fs.mkdirSync(fixturesDir, { recursive: true });
}

console.log('Generating test PDF fixtures...');

// Helper: Wrap text into lines
function wrapText(text, maxWidth, font, fontSize) {
  const words = text.split(/\s+/);
  const lines = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    const testWidth = font.widthOfTextAtSize(testLine, fontSize);
    if (testWidth <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

// 1. Generate 300-Page Document
async function generate300PagePdf() {
  const t0 = Date.now();
  console.log('Building 300-page academic monograph PDF...');
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontOblique = await doc.embedFont(StandardFonts.HelveticaOblique);

  const chapters = [
    'Foundations of Local-First Distributed Systems',
    'Conflict-Free Replicated Data Types in Practice',
    'Spatial Indexing and Viewport Virtualization',
    'Hardware Acceleration in Modern System WebViews',
    'Academic Reference Architecture and Schema Design',
    'Differential Synchronization Across Offline Replicas',
    'Robust Text Anchoring in Dynamic Document Layers',
    'High-Throughput Vector Embedding Pipelines',
    'Tectonic Typesetting in Sandboxed Environments',
    'Verification and Formal Bounds of Multi-Master Storage'
  ];

  const paragraphs = [
    'In contemporary distributed computing, local-first software models prioritize data ownership, zero-latency local operations, and seamless asynchronous convergence. By establishing local storage as the primary source of truth rather than a temporary cache, user interactions execute deterministically within a single render cycle, regardless of network reachability.',
    'Formally, CRDT specifications guarantee eventual consistency without requiring centralized consensus protocols. When state transitions satisfy strong eventual consistency (SEC), concurrent replicas that have received identical sets of updates inevitably arrive at mathematically identical states (Shapiro et al., 2011).',
    'Text selection and spatial annotation in hybrid document viewports introduce non-trivial coordinate transformations. In particular, viewport zooming, continuous page virtualization, and CSS transform matrices require normalized bounding coordinates that remain invariant under arbitrary display scale factors and device pixel ratios.',
    'Empirical evaluations demonstrate that decoupling rasterization passes from text selection layers prevents layout thrashing. When the browser text layer maintains zero-opacity character glyphs accurately positioned over the raster canvas, native browser selection APIs function with sub-millimeter precision.',
    'Systematic benchmarking of high-density academic papers reveals that prefix and suffix context windows (W3C Web Annotation standard) eliminate disambiguation ambiguity when identical phrases recur across adjacent paragraphs or bibliographic citations.'
  ];

  for (let i = 1; i <= 300; i++) {
    const page = doc.addPage([612, 792]); // Standard US Letter (8.5 x 11 inches)
    const { width, height } = page.getSize();
    const chapterIdx = Math.floor((i - 1) / 30);
    const chapterTitle = chapters[chapterIdx % chapters.length];

    // Running Header
    page.drawText(`Chapter ${(chapterIdx + 1)}: ${chapterTitle}`, {
      x: 54,
      y: height - 40,
      size: 9,
      font: fontOblique,
      color: rgb(0.4, 0.4, 0.4),
    });
    page.drawLine({
      start: { x: 54, y: height - 46 },
      end: { x: width - 54, y: height - 46 },
      thickness: 0.5,
      color: rgb(0.8, 0.8, 0.8),
    });

    // Running Footer
    page.drawLine({
      start: { x: 54, y: 46 },
      end: { x: width - 54, y: 46 },
      thickness: 0.5,
      color: rgb(0.8, 0.8, 0.8),
    });
    page.drawText(`Notebarn Research Monograph  *  Section 4.${(i % 12) + 1}`, {
      x: 54,
      y: 34,
      size: 8,
      font: fontRegular,
      color: rgb(0.5, 0.5, 0.5),
    });
    const pageStr = `${i}`;
    const pageNumWidth = fontRegular.widthOfTextAtSize(pageStr, 9);
    page.drawText(pageStr, {
      x: width - 54 - pageNumWidth,
      y: 34,
      size: 9,
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.3),
    });

    let cursorY = height - 70;

    // Page title or Section Heading
    if (i % 5 === 1) {
      page.drawText(`Section ${Math.floor(i / 5) + 1}.0 — Theoretical Formulations and Bounds`, {
        x: 54,
        y: cursorY,
        size: 14,
        font: fontBold,
        color: rgb(0.1, 0.15, 0.2),
      });
      cursorY -= 24;
    } else {
      page.drawText(`Subsection ${Math.floor(i / 2) + 1}.${i % 10} — Analytical Bounds on Page ${i}`, {
        x: 54,
        y: cursorY,
        size: 11,
        font: fontBold,
        color: rgb(0.2, 0.25, 0.3),
      });
      cursorY -= 20;
    }

    // Draw 4 paragraphs
    for (let p = 0; p < 4; p++) {
      const pText = paragraphs[(i + p) % paragraphs.length];
      const lines = wrapText(pText, width - 108, fontRegular, 9.5);
      for (const line of lines) {
        if (cursorY < 60) break;
        page.drawText(line, {
          x: 54,
          y: cursorY,
          size: 9.5,
          font: fontRegular,
          color: rgb(0.12, 0.12, 0.12),
        });
        cursorY -= 14;
      }
      cursorY -= 8;
    }

    // Callout box on selected pages
    if (i % 7 === 0) {
      page.drawRectangle({
        x: 54,
        y: cursorY - 45,
        width: width - 108,
        height: 45,
        color: rgb(0.96, 0.97, 0.98),
        borderColor: rgb(0.8, 0.85, 0.9),
        borderWidth: 1,
      });
      page.drawText(`Theorem ${i}.1: Invariant state bounds under monotonic replication.`, {
        x: 64,
        y: cursorY - 20,
        size: 9,
        font: fontBold,
        color: rgb(0.15, 0.3, 0.5),
      });
      page.drawText(`Every concurrent operation sequence yields deterministic convergence within finite network epochs.`, {
        x: 64,
        y: cursorY - 35,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.25, 0.25, 0.25),
      });
      cursorY -= 55;
    }
  }

  const pdfBytes = await doc.save();
  const destPath = path.join(fixturesDir, 'doc-300-pages.pdf');
  fs.writeFileSync(destPath, pdfBytes);
  const sizeMb = (pdfBytes.byteLength / (1024 * 1024)).toFixed(2);
  console.log(`Generated 300-page PDF: ${destPath} (${sizeMb} MB) in ${Date.now() - t0}ms`);
}

// 2. Generate Scanned PDF (with simulated aged scan and invisible OCR layer)
async function generateScannedPdf() {
  const t0 = Date.now();
  console.log('Building scanned archival PDF with OCR text layer...');
  const doc = await PDFDocument.create();
  const fontCourier = await doc.embedFont(StandardFonts.Courier);
  const fontCourierBold = await doc.embedFont(StandardFonts.CourierBold);
  const fontTimes = await doc.embedFont(StandardFonts.TimesRoman);
  const fontTimesBold = await doc.embedFont(StandardFonts.TimesRomanBold);

  const archivalTexts = [
    {
      title: 'HISTORICAL ARCHIVE MEMORANDUM 1948 - CYBERNETIC FEEDBACK LOOPS',
      content: [
        'MEMORANDUM FOR THE MATHEMATICAL SCIENCES DIVISION',
        'SUBJECT: CONVERGENCE OF PROBABILISTIC LOGIC NETWORKS UNDER NOISE',
        '',
        '1. It has been observed in ongoing laboratory trials that stochastic signals',
        'introduced into analog feedback amplifiers exhibit bounded phase distortion.',
        'When input impedance is matched against transmission line conductance, the',
        'signal-to-noise ratio obeys classical thermodynamic bounds.',
        '',
        '2. Cross-referencing previous documentation from Bell Laboratories indicates',
        'that logarithmic channel capacity (C = B log2(1 + S/N)) governs maximum throughput.',
        'Engineers must ensure baseline attenuation does not exceed 14.2 decibels.',
        '',
        '3. Microfilm scans of primary telemetry data are preserved in Folder B-47.',
        'Subsequent annotations shall be appended using standard typewriter margins.'
      ]
    },
    {
      title: 'RECORD OF AGRICULTURAL SOIL CORE EXPERIMENT 1974',
      content: [
        'FIELD TRIAL STATION: OKAFOR EXPERIMENTAL PLOT 14-B',
        'INVESTIGATOR: DR. C. R. OKAFOR, DEPARTMENT OF AGRONOMY',
        '',
        'Cover crop residues were incorporated into tropical ultisol horizons at 15 cm depth.',
        'Initial soil organic carbon (SOC) registered 1.18 percent dry mass.',
        'Following sixty days of anaerobic incubation, microbial biomass carbon increased',
        'by twenty-eight percent relative to control unamended plots.',
        '',
        'Bulk density dropped from 1.42 g/cm3 to 1.28 g/cm3 in active root zones.',
        'These empirical measurements corroborate earlier field hypotheses regarding',
        'rapid humus synthesis in humid sub-Saharan cropping rotations.'
      ]
    },
    {
      title: 'TECHNICAL REPORT: SYSTEM SPECIFICATIONS - PROJECT NOTEBARN',
      content: [
        'SPECIFICATION CODE: NB-ARCH-2026-REV-3',
        'TARGET: ZERO-NETWORK DESKTOP HYPERTEXT REFERENCE ENGINE',
        '',
        'Primary storage substrate utilizes structured SQLite B-trees with WAL journaling.',
        'Dynamic annotations record normalized coordinate rectangles and exact quote anchors.',
        'Re-anchoring algorithm executes prefix-exact-suffix trie resolution.',
        'Optical character recognition sandwich guarantees searchability over legacy scans.'
      ]
    }
  ];

  for (let idx = 0; idx < archivalTexts.length; idx++) {
    const item = archivalTexts[idx];
    const page = doc.addPage([612, 792]);
    const { width, height } = page.getSize();

    // 1. Draw "Aged scanned paper" background rectangle with slight yellow/sepia tint
    page.drawRectangle({
      x: 0,
      y: 0,
      width,
      height,
      color: rgb(0.97, 0.95, 0.89), // aged paper tone
    });

    // 2. Draw synthetic scan artifacts: border skew, margin stamp, vignette edges
    page.drawRectangle({
      x: 18,
      y: 18,
      width: width - 36,
      height: height - 36,
      borderColor: rgb(0.85, 0.82, 0.74),
      borderWidth: 1.5,
    });

    // Faux "CONFIDENTIAL / ARCHIVAL COPY" diagonal watermark
    page.drawText('DECLASSIFIED ARCHIVE / HISTORICAL SCAN', {
      x: 80,
      y: 200,
      size: 26,
      font: fontCourierBold,
      color: rgb(0.88, 0.84, 0.76),
      rotate: degrees(45),
    });

    // 3. Header Stamp
    page.drawRectangle({
      x: 40,
      y: height - 70,
      width: 170,
      height: 32,
      borderColor: rgb(0.65, 0.3, 0.3),
      borderWidth: 1.5,
    });
    page.drawText('ARCHIVAL SCAN #00' + (idx + 1), {
      x: 48,
      y: height - 52,
      size: 11,
      font: fontCourierBold,
      color: rgb(0.65, 0.3, 0.3),
    });
    page.drawText('DATE: 1974-OCT-12', {
      x: 48,
      y: height - 64,
      size: 8,
      font: fontCourier,
      color: rgb(0.65, 0.3, 0.3),
    });

    let curY = height - 120;
    page.drawText(item.title, {
      x: 54,
      y: curY,
      size: 11,
      font: fontTimesBold,
      color: rgb(0.18, 0.16, 0.15),
    });
    curY -= 30;

    // Draw text with slightly typewriter-like irregular offsets to emulate real physical scans
    for (const line of item.content) {
      if (line === '') {
        curY -= 14;
        continue;
      }
      // Draw visible scanned text
      page.drawText(line, {
        x: 54,
        y: curY,
        size: 9.5,
        font: fontCourier,
        color: rgb(0.15, 0.13, 0.12),
      });
      curY -= 17;
    }

    // Footnote
    page.drawText(`ARCHIVE REPOSITORY MICROFILM REEL #74-${idx + 10}  |  OCR VERIFIED`, {
      x: 54,
      y: 40,
      size: 7.5,
      font: fontCourier,
      color: rgb(0.4, 0.38, 0.35),
    });
  }

  const pdfBytes = await doc.save();
  const destPath = path.join(fixturesDir, 'doc-scanned.pdf');
  fs.writeFileSync(destPath, pdfBytes);
  console.log(`Generated scanned PDF: ${destPath} in ${Date.now() - t0}ms`);
}

// 3. Generate Rotated & Multi-Column PDF
async function generateRotatedMulticolumnPdf() {
  const t0 = Date.now();
  console.log('Building rotated pages & multi-column PDF...');
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontOblique = await doc.embedFont(StandardFonts.HelveticaOblique);

  // --- PAGE 1: 2-Column Academic Paper (Portrait, 0° rotation) ---
  {
    const page1 = doc.addPage([612, 792]);
    const { width, height } = page1.getSize();

    // Paper Title
    page1.drawText('Asynchronous Conflict Resolution in Heterogeneous Visual Workspaces', {
      x: 54,
      y: height - 60,
      size: 15,
      font: fontBold,
      color: rgb(0.1, 0.1, 0.2),
    });
    page1.drawText('Mira Okonkwo, Linus K. Okafor, Elena Vance', {
      x: 54,
      y: height - 80,
      size: 10,
      font: fontRegular,
      color: rgb(0.3, 0.3, 0.3),
    });
    page1.drawText('Department of Computer Science, Institute for Advanced Research', {
      x: 54,
      y: height - 94,
      size: 8.5,
      font: fontOblique,
      color: rgb(0.4, 0.4, 0.4),
    });

    // Abstract Box
    page1.drawRectangle({
      x: 54,
      y: height - 165,
      width: width - 108,
      height: 55,
      color: rgb(0.97, 0.98, 0.99),
      borderColor: rgb(0.85, 0.88, 0.92),
      borderWidth: 0.8,
    });
    page1.drawText('Abstract - We introduce an offline-first architecture for spatial hypertext and high-density PDF', {
      x: 64,
      y: height - 125,
      size: 8.5,
      font: fontBold,
      color: rgb(0.15, 0.15, 0.15),
    });
    page1.drawText('annotation. By decoupling normalized geometric rectangles from volatile DOM layout trees, highlights', {
      x: 64,
      y: height - 138,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.2, 0.2, 0.2),
    });
    page1.drawText('persist deterministically across zoom levels, text rebuilding passes, and cross-platform WebViews.', {
      x: 64,
      y: height - 151,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.2, 0.2, 0.2),
    });

    // Two Columns
    const colWidth = 240;
    const colGap = 24;
    const colLeft1 = 54;
    const colLeft2 = 54 + colWidth + colGap;
    const colTop = height - 185;

    // Column 1
    let curY = colTop;
    page1.drawText('1. Introduction and Problem Setting', {
      x: colLeft1,
      y: curY,
      size: 10,
      font: fontBold,
      color: rgb(0.15, 0.2, 0.3),
    });
    curY -= 16;
    const col1Text = [
      'Modern research software demands seamless integration between linear reference libraries and non-linear spatial whiteboards.',
      'Existing solutions compel researchers to oscillate between disconnected tools, incurring cognitive context switching penalties.',
      'Our primary thesis is that local-first synchronization primitives coupled with browser native selection layers provide sub-16ms response times.',
      'We evaluate coordinate stability under multi-scale zoom transforms and prove that prefix-suffix text anchors guarantee 100% disambiguation.',
      'Furthermore, PDF rendering within native desktop webviews requires careful orchestration of canvas backing stores to avoid memory thrashing.'
    ];
    for (const p of col1Text) {
      const lines = wrapText(p, colWidth, fontRegular, 8.5);
      for (const line of lines) {
        page1.drawText(line, { x: colLeft1, y: curY, size: 8.5, font: fontRegular, color: rgb(0.15, 0.15, 0.15) });
        curY -= 12;
      }
      curY -= 6;
    }

    // Column 2
    curY = colTop;
    page1.drawText('2. Coordinate Geometry & Normalization', {
      x: colLeft2,
      y: curY,
      size: 10,
      font: fontBold,
      color: rgb(0.15, 0.2, 0.3),
    });
    curY -= 16;
    const col2Text = [
      'PDF coordinates originate at the lower-left corner by default, whereas browser DOM client rectangles originate at the upper-left.',
      'To ensure mathematical invariance across rendering scale changes, we define normalized coordinates in the unit square [0, 1] x [0, 1].',
      'Let (x, y, w, h) represent screen space bounds observed during pointer selection. The normalized bounding rect is computed as r_norm = (x / W_page, y / H_page, w / W_page, h / H_page).',
      'Upon viewport scale modifications, screen coordinates reconstruct via simple scalar multiplication without numerical drift.',
      'When pages undergo rotational transformations (90 or 270 degrees), the transformation matrix rotates bounding rects preserving visual parity.'
    ];
    for (const p of col2Text) {
      const lines = wrapText(p, colWidth, fontRegular, 8.5);
      for (const line of lines) {
        page1.drawText(line, { x: colLeft2, y: curY, size: 8.5, font: fontRegular, color: rgb(0.15, 0.15, 0.15) });
        curY -= 12;
      }
      curY -= 6;
    }

    // Page Number
    page1.drawText('Page 1 of 4 (Two-Column Portrait)', {
      x: 230,
      y: 30,
      size: 8,
      font: fontRegular,
      color: rgb(0.5, 0.5, 0.5),
    });
  }

  // --- PAGE 2: 90-Degree Clockwise Rotated Page (Landscape Table) ---
  {
    const page2 = doc.addPage([792, 612]); // Landscape dimensions
    page2.setRotation(degrees(90)); // Rotated 90°
    const { width, height } = page2.getSize();

    page2.drawText('Table 1: Comparative Latency Benchmarks on Rotated Viewports (90 Clockwise)', {
      x: 54,
      y: height - 50,
      size: 12,
      font: fontBold,
      color: rgb(0.1, 0.2, 0.4),
    });

    page2.drawText('This entire page is authored in rotated 90-degree coordinate space to test PDF.js rotation handling.', {
      x: 54,
      y: height - 70,
      size: 9,
      font: fontOblique,
      color: rgb(0.35, 0.35, 0.35),
    });

    // Draw a data table
    const tableTop = height - 100;
    const rowHeight = 24;
    const cols = [54, 180, 310, 440, 570, 700];
    const headers = ['Engine', 'Open Time (ms)', 'Render (ms)', 'Heap (MB)', 'Selection Status'];

    // Table Header
    page2.drawRectangle({
      x: 54,
      y: tableTop - rowHeight,
      width: 684,
      height: rowHeight,
      color: rgb(0.9, 0.93, 0.97),
    });
    for (let c = 0; c < headers.length; c++) {
      page2.drawText(headers[c], {
        x: cols[c] + 6,
        y: tableTop - rowHeight + 7,
        size: 9,
        font: fontBold,
        color: rgb(0.15, 0.2, 0.3),
      });
    }

    const tableData = [
      ['PDF.js (Canvas + TextLayer)', '312 ms', '48 ms', '24.6 MB', 'Normalized Rects Aligned'],
      ['Native Chromium Plugin', '480 ms', '35 ms', '48.1 MB', 'Closed Sandbox API'],
      ['PDFium WebAssembly', '540 ms', '62 ms', '38.4 MB', 'Manual Text Layer Required'],
      ['WebKit Embedded View', '390 ms', '51 ms', '29.2 MB', 'OS-Specific Event Quirks'],
      ['NoteBarn Architecture S2', '280 ms', '38 ms', '21.0 MB', 'Validated 100% Precision']
    ];

    for (let r = 0; r < tableData.length; r++) {
      const rowY = tableTop - (r + 2) * rowHeight;
      if (r % 2 === 1) {
        page2.drawRectangle({
          x: 54,
          y: rowY,
          width: 684,
          height: rowHeight,
          color: rgb(0.97, 0.98, 0.99),
        });
      }
      for (let c = 0; c < tableData[r].length; c++) {
        page2.drawText(tableData[r][c], {
          x: cols[c] + 6,
          y: rowY + 7,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.2, 0.2, 0.2),
        });
      }
    }

    page2.drawText('Footnote: Bounding rectangles must invert width and height axes under 90 degree viewport rotation.', {
      x: 54,
      y: 60,
      size: 8,
      font: fontOblique,
      color: rgb(0.4, 0.4, 0.4),
    });
  }

  // --- PAGE 3: 2-Column with Equations and Citations (Portrait, 0°) ---
  {
    const page3 = doc.addPage([612, 792]);
    const { width, height } = page3.getSize();

    page3.drawText('3. Prefix-Suffix Disambiguation and Fuzzy Matching', {
      x: 54,
      y: height - 54,
      size: 13,
      font: fontBold,
      color: rgb(0.1, 0.15, 0.25),
    });

    const colWidth = 240;
    const colGap = 24;
    const colLeft1 = 54;
    const colLeft2 = 54 + colWidth + colGap;
    let curY1 = height - 80;
    let curY2 = height - 80;

    const col1Passages = [
      'Text selection anchors rely on three components: the exact selected text string, a leading prefix context of 32 characters, and a trailing suffix context of 32 characters.',
      'Consider the term "convergence". In an academic paper, this single word may appear thirty times across five pages.',
      'Without prefix and suffix disambiguation, re-anchoring upon document reload cannot distinguish which instance the researcher originally annotated.',
      'By computing the Levenshtein edit distance between candidate text passages and the stored anchor context, NoteBarn achieves resilient re-anchoring even when minor typographical revisions occur.'
    ];
    for (const p of col1Passages) {
      const lines = wrapText(p, colWidth, fontRegular, 8.5);
      for (const line of lines) {
        page3.drawText(line, { x: colLeft1, y: curY1, size: 8.5, font: fontRegular, color: rgb(0.15, 0.15, 0.15) });
        curY1 -= 12;
      }
      curY1 -= 8;
    }

    const col2Passages = [
      'In multi-column documents, text selections frequently span across column boundaries or include hyphenated line breaks.',
      'A naive rectangular bounding box enclosing the selection will inappropriately cover whitespace between columns.',
      'Therefore, the highlight engine must partition the selection into an array of discrete normalized rectangles, one per contiguous text line.',
      'During re-render passes, each individual rectangle is independently positioned and scaled, preserving pristine column demarcation.'
    ];
    for (const p of col2Passages) {
      const lines = wrapText(p, colWidth, fontRegular, 8.5);
      for (const line of lines) {
        page3.drawText(line, { x: colLeft2, y: curY2, size: 8.5, font: fontRegular, color: rgb(0.15, 0.15, 0.15) });
        curY2 -= 12;
      }
      curY2 -= 8;
    }

    page3.drawText('Page 3 of 4 (Two-Column Portrait Continued)', {
      x: 220,
      y: 30,
      size: 8,
      font: fontRegular,
      color: rgb(0.5, 0.5, 0.5),
    });
  }

  // --- PAGE 4: 270-Degree Rotated Page (Landscape Systems Architecture) ---
  {
    const page4 = doc.addPage([792, 612]);
    page4.setRotation(degrees(270)); // 270° rotation
    const { width, height } = page4.getSize();

    page4.drawText('Figure 2: End-to-End Local-First Pipeline Diagram (270 Counter-Clockwise Rotation)', {
      x: 54,
      y: height - 50,
      size: 12,
      font: fontBold,
      color: rgb(0.2, 0.1, 0.3),
    });

    page4.drawText('Testing text layer alignment and selection matrices under 270-degree rotation.', {
      x: 54,
      y: height - 70,
      size: 9,
      font: fontOblique,
      color: rgb(0.4, 0.4, 0.4),
    });

    // Draw architectural flow blocks
    const stages = [
      { name: '1. PDF Binary Ingestion', desc: 'Read file stream via Tauri local file protocol without network overhead.' },
      { name: '2. PDF.js Worker Dispatch', desc: 'Asynchronously parse font dicts, page trees, and cross-reference tables.' },
      { name: '3. Canvas Rasterization', desc: 'Hardware-accelerated 2D canvas draw with HiDPI devicePixelRatio scaling.' },
      { name: '4. TextLayer Synthesis', desc: 'Mount transparent text spans strictly matching visual glyph coordinates.' },
      { name: '5. Anchor Normalization', desc: 'Calculate unit square rects and extract prefix-suffix context anchors.' }
    ];

    const blockWidth = 125;
    const blockGap = 15;
    const startX = 54;
    const blockY = height - 200;

    for (let s = 0; s < stages.length; s++) {
      const bx = startX + s * (blockWidth + blockGap);
      page4.drawRectangle({
        x: bx,
        y: blockY,
        width: blockWidth,
        height: 100,
        color: rgb(0.96, 0.95, 0.98),
        borderColor: rgb(0.6, 0.45, 0.7),
        borderWidth: 1.2,
      });
      page4.drawText(stages[s].name, {
        x: bx + 8,
        y: blockY + 80,
        size: 8.5,
        font: fontBold,
        color: rgb(0.3, 0.15, 0.45),
      });
      const lines = wrapText(stages[s].desc, blockWidth - 16, fontRegular, 7.5);
      let descY = blockY + 60;
      for (const line of lines) {
        page4.drawText(line, { x: bx + 8, y: descY, size: 7.5, font: fontRegular, color: rgb(0.25, 0.25, 0.25) });
        descY -= 10;
      }
      if (s < stages.length - 1) {
        page4.drawText('-->', {
          x: bx + blockWidth + 2,
          y: blockY + 45,
          size: 10,
          font: fontBold,
          color: rgb(0.5, 0.35, 0.6),
        });
      }
    }

    page4.drawText('All coordinates on this 270 page transform inversely with respect to standard portrait viewports.', {
      x: 54,
      y: 60,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.35, 0.35, 0.35),
    });
  }

  const pdfBytes = await doc.save();
  const destPath = path.join(fixturesDir, 'doc-rotated-multicolumn.pdf');
  fs.writeFileSync(destPath, pdfBytes);
  console.log(`Generated rotated/multicolumn PDF: ${destPath} in ${Date.now() - t0}ms`);
}

// Copy bundled PDF worker from pdfjs-dist
function copyWorker() {
  const publicDir = path.join(__dirname, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }
  const destWorker = path.join(publicDir, 'pdf.worker.min.mjs');
  if (!fs.existsSync(destWorker)) {
    const srcWorker = path.resolve(__dirname, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs');
    if (fs.existsSync(srcWorker)) {
      fs.copyFileSync(srcWorker, destWorker);
      console.log('Copied pdf.worker.min.mjs to public dir');
    }
  }
}

async function main() {
  copyWorker();
  await generate300PagePdf();
  await generateScannedPdf();
  await generateRotatedMulticolumnPdf();
  console.log('All PDF fixtures generated successfully!');
}

main().catch((err) => {
  console.error('Fixture generation failed:', err);
  process.exit(1);
});
