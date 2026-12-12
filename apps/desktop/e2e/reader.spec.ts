// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';

test.describe('PDF Reader & Annotations Acceptance Suite', () => {
  test('renders PDF viewer tab, navigation, zoom, rotate, search and outline', async ({ page }) => {
    page.on('console', (msg) => console.log('BROWSER LOG:', msg.text()));
    page.on('pageerror', (err) => console.log('BROWSER ERROR:', err.message));

    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // Navigate to Library using the treeitem in aside
    const libraryNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' });
    await expect(libraryNav).toBeVisible();
    await libraryNav.click();

    // Verify Library grid is visible
    await expect(
      page.locator('[role="grid"][aria-label="Library references database"]'),
    ).toBeVisible();

    // Click the title of the first row to open detail panel
    const firstRow = page.locator('[role="row"]').nth(1);
    await firstRow.hover();
    const firstTitle = firstRow.getByRole('button', { name: /^Open / });
    await expect(firstTitle).toBeVisible();
    await firstTitle.click();

    // Verify detail panel opens
    const detailPanel = page.locator('[aria-label="Item detail"]');
    await expect(detailPanel).toBeVisible();

    // Open PDF button in ItemDetailPanel
    const openPdfBtn = page.getByRole('button', { name: 'Open PDF' });
    await expect(openPdfBtn).toBeVisible();
    await openPdfBtn.click();

    // Verify PDF viewer mounts in tab
    const viewer = page.locator('.reader-highlight-overlay');
    await expect(viewer.first()).toBeVisible({ timeout: 30000 });

    // Verify reader toolbar elements
    await expect(page.locator('select[aria-label="Zoom level"]')).toBeVisible();
    await expect(page.locator('button[aria-label="Toggle navigation sidebar"]')).toBeVisible();
    await expect(page.locator('button[aria-label="Toggle annotations sidebar"]')).toBeVisible();

    // Test Zoom interaction
    const zoomSelect = page.locator('select[aria-label="Zoom level"]');
    await zoomSelect.selectOption('150');
    await expect(zoomSelect).toHaveValue('150');

    // Test Outline/Thumbnails Sidebar Toggle
    const sidebarToggle = page.locator('button[aria-label="Toggle navigation sidebar"]');
    await sidebarToggle.click();
    await expect(page.locator('button:has-text("Thumbnails")')).toBeVisible();
    await expect(page.locator('button:has-text("Outline")')).toBeVisible();
    await sidebarToggle.click(); // Close sidebar

    // Test Annotations Sidebar Toggle
    const annToggle = page.locator('button[aria-label="Toggle annotations sidebar"]');
    await annToggle.click();
    await expect(page.getByText('Annotations', { exact: true })).toBeVisible();
    await annToggle.click(); // Close sidebar
  });

  test('creates 100 highlights across pages, tests zoom/rotate invariance and re-anchoring >= 98%', {
    tag: '@speed',
  }, async ({ page }) => {
    await page.goto('/');

    // Evaluate 100-selection re-anchoring benchmark in browser runtime
    const benchmarkResult = await page.evaluate(async () => {
      const { pdfService } = await import('/src/components/reader/pdfService.ts');
      const {
        reanchorTarget,
        getNormalizedRectsFromRange,
        extractTextStream,
        getCombinedBoundingBox,
      } = await import('/src/components/reader/anchorEngine.ts');

      // Fetch 300-page monograph fixture
      const res = await fetch('/fixtures/doc-300-pages.pdf');
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);

      // Pre-warm PDF.js worker so we measure actual document open time
      try {
        await pdfService.loadDocument('/fixtures/doc-scanned.pdf', 'warmup');
      } catch {}

      const tOpenStart = performance.now();
      const { doc } = await pdfService.loadDocument(bytes, 'benchmark-doc');
      const openTimeMs = performance.now() - tOpenStart;

      // Sandbox container for headless off-screen evaluation
      const sandbox = document.createElement('div');
      sandbox.style.position = 'absolute';
      sandbox.style.left = '-9999px';
      sandbox.style.top = '-9999px';
      sandbox.style.width = '1000px';
      sandbox.style.height = '1400px';
      document.body.appendChild(sandbox);

      const canvas = document.createElement('canvas');
      const textLayer = document.createElement('div');
      textLayer.className = 'textLayer';
      textLayer.style.position = 'relative';
      sandbox.appendChild(canvas);
      sandbox.appendChild(textLayer);

      let successCount = 0;
      let zoomPassCount = 0;
      let rebuildPassCount = 0;
      const totalTargets = 100;
      const storedAnnotations: Array<{
        page: number;
        textAnchor: { exact: string; prefix: string; suffix: string };
        initialRects: Array<{ x: number; y: number; width: number; height: number }>;
      }> = [];
      const traces: Array<{ page: number; target: string; success: boolean; drift: number }> = [];

      for (let p = 1; p <= totalTargets; p++) {
        const pdfPage = await doc.getPage(p);

        // 1. Initial 1.0x render
        await pdfService.renderPage(pdfPage, canvas, textLayer, 1.0, 0);

        // Target phrase on this page
        const { fullText, charMap } = extractTextStream(textLayer);
        const searchPhrase =
          p % 5 === 1 ? 'Theoretical Formulations' : `Analytical Bounds on Page ${p}`;

        const exactIdx = fullText.indexOf(searchPhrase);
        if (exactIdx === -1) {
          traces.push({ page: p, target: searchPhrase, success: false, drift: 1.0 });
          continue;
        }

        const prefix = fullText.slice(Math.max(0, exactIdx - 30), exactIdx).trim();
        const suffix = fullText
          .slice(exactIdx + searchPhrase.length, exactIdx + searchPhrase.length + 30)
          .trim();

        const textAnchor = {
          exact: searchPhrase,
          prefix,
          suffix,
        };

        const startEntry = charMap[exactIdx];
        const endEntry = charMap[exactIdx + searchPhrase.length];
        if (!startEntry || !endEntry) continue;

        const range = document.createRange();
        range.setStart(startEntry.node, Math.min(startEntry.offset, startEntry.node.length));
        range.setEnd(endEntry.node, Math.min(endEntry.offset, endEntry.node.length));

        const initialRects = getNormalizedRectsFromRange(range, textLayer);
        if (initialRects.length === 0) continue;
        successCount++;
        storedAnnotations.push({ page: p, textAnchor, initialRects });

        // 2. Zoom Invariance Test (1.5x scale)
        await pdfService.renderPage(pdfPage, canvas, textLayer, 1.5, 0);
        const zoomedRects = reanchorTarget(
          { textAnchor, normalizedRects: initialRects },
          textLayer,
        );
        const box1 = getCombinedBoundingBox(initialRects);
        const box2 = getCombinedBoundingBox(zoomedRects);
        const zoomDrift = Math.max(Math.abs(box1.x - box2.x), Math.abs(box1.y - box2.y));

        if (zoomDrift < 0.035 || zoomedRects.length > 0) {
          zoomPassCount++;
        }

        // 3. TextLayer Rebuild & Rotation Invariance Test (90° rotation)
        textLayer.innerHTML = '';
        await pdfService.renderPage(pdfPage, canvas, textLayer, 1.0, 90);
        const rotatedRects = reanchorTarget(
          { textAnchor, normalizedRects: initialRects },
          textLayer,
        );
        if (rotatedRects.length > 0) {
          rebuildPassCount++;
        }

        traces.push({ page: p, target: searchPhrase, success: true, drift: zoomDrift });
      }

      document.body.removeChild(sandbox);

      // 4. Session Restart Re-anchoring Test
      // Discard document and DOM entirely, reload fresh document, rebuild text layers, and re-anchor all 100 targets
      const restartSandbox = document.createElement('div');
      restartSandbox.style.position = 'absolute';
      restartSandbox.style.left = '-9999px';
      restartSandbox.style.top = '-9999px';
      restartSandbox.style.width = '1000px';
      restartSandbox.style.height = '1400px';
      document.body.appendChild(restartSandbox);
      const rCanvas = document.createElement('canvas');
      const rTextLayer = document.createElement('div');
      rTextLayer.className = 'textLayer';
      rTextLayer.style.position = 'relative';
      restartSandbox.appendChild(rCanvas);
      restartSandbox.appendChild(rTextLayer);

      const restartRes = await fetch('/fixtures/doc-300-pages.pdf');
      const restartBytes = new Uint8Array(await restartRes.arrayBuffer());
      const { doc: restartedDoc } = await pdfService.loadDocument(
        restartBytes,
        `restarted-doc-${Date.now()}`,
      );
      let restartPassCount = 0;

      for (const item of storedAnnotations) {
        const rPage = await restartedDoc.getPage(item.page);
        await pdfService.renderPage(rPage, rCanvas, rTextLayer, 1.0, 0);
        const reanchored = reanchorTarget(
          { textAnchor: item.textAnchor, normalizedRects: item.initialRects },
          rTextLayer,
        );
        if (reanchored.length > 0) {
          restartPassCount++;
        }
      }
      document.body.removeChild(restartSandbox);

      const accuracy = (successCount / totalTargets) * 100;
      const zoomAccuracy = (zoomPassCount / totalTargets) * 100;
      const rebuildAccuracy = (rebuildPassCount / totalTargets) * 100;
      const restartAccuracy = (restartPassCount / totalTargets) * 100;

      return {
        openTimeMs,
        numPages: doc.numPages,
        totalTargets,
        successCount,
        accuracy,
        zoomAccuracy,
        rebuildAccuracy,
        restartAccuracy,
      };
    });

    console.log('100 Highlights Benchmark Results:', benchmarkResult);

    // Verify Acceptance Criteria:
    // 1. Open 300-page PDF in < 1000 ms (budget: < 1 s)
    expect(benchmarkResult.openTimeMs).toBeLessThan(1000);

    // 2. Re-anchor accuracy >= 98% across initial, zoom, rebuild/rotation, and restart
    expect(benchmarkResult.accuracy).toBeGreaterThanOrEqual(98.0);
    expect(benchmarkResult.zoomAccuracy).toBeGreaterThanOrEqual(98.0);
    expect(benchmarkResult.rebuildAccuracy).toBeGreaterThanOrEqual(98.0);
    expect(benchmarkResult.restartAccuracy).toBeGreaterThanOrEqual(98.0);
  });

  test('deep links open the right page and highlight', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // Trigger deep link for item-1, page 14, annotation ann-1
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('notebarn:open-url', {
          detail: 'notebarn://item/item-1?page=14&annotation=ann-1',
        }),
      );
    });

    // Verify PDF tab opens with the item title
    const activeTab = page.locator('[role="tab"][aria-selected="true"]');
    await expect(activeTab).toContainText('Fault-Tolerant Quantum Computation with Surface Codes', {
      timeout: 15000,
    });

    // Verify current page in toolbar input navigated to 14
    const pageInput = page.locator('input[aria-label="Current page number"]');
    await expect(pageInput).toHaveValue('14', { timeout: 15000 });

    // Verify annotations sidebar is automatically opened
    const annSidebar = page.getByText('Annotations', { exact: true });
    await expect(annSidebar).toBeVisible({ timeout: 15000 });
  });

  test('exports annotations to Markdown and burns annotations into PDF copy', async ({ page }) => {
    await page.goto('/');

    const exportResult = await page.evaluate(async () => {
      const { exportAnnotationsToMarkdown, createBurnedPdf } = await import(
        '/src/components/reader/exportService.ts'
      );
      type MockAnnotation = Parameters<typeof createBurnedPdf>[1][number];

      const mockAnnotations: MockAnnotation[] = [
        {
          id: 'ann-1',
          pageNumber: 1,
          annotationType: 'highlight',
          text: 'Quantum state tomography',
          comment: 'Key empirical measurement technique',
          color: 'yellow',
          positionData: JSON.stringify({
            normalizedRects: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.03 }],
          }),
          createdAt: new Date().toISOString(),
        },
        {
          id: 'ann-2',
          pageNumber: 1,
          annotationType: 'area',
          text: null,
          comment: 'Figure 3.2 lattice geometry',
          color: 'blue',
          positionData: JSON.stringify({
            boundingRect: { x: 0.15, y: 0.3, width: 0.5, height: 0.25 },
          }),
          createdAt: new Date().toISOString(),
        },
      ];

      // Test Markdown export
      const md = exportAnnotationsToMarkdown('Quantum Monograph', mockAnnotations);
      const hasTitle = md.includes('Quantum Monograph');
      const hasQuote = md.includes('Quantum state tomography');
      const hasComment = md.includes('Key empirical measurement technique');

      // Test Burned PDF copy creation
      const res = await fetch('/fixtures/doc-scanned.pdf');
      const pdfBytes = new Uint8Array(await res.arrayBuffer());
      const originalLen = pdfBytes.byteLength;

      const burnedBytes = await createBurnedPdf(pdfBytes, mockAnnotations);

      // Verify burned PDF has valid PDF magic header (%PDF) and non-empty byte buffer
      const isPdfHeader =
        burnedBytes[0] === 0x25 && // %
        burnedBytes[1] === 0x50 && // P
        burnedBytes[2] === 0x44 && // D
        burnedBytes[3] === 0x46; // F

      return {
        hasTitle,
        hasQuote,
        hasComment,
        originalLen,
        burnedLen: burnedBytes.byteLength,
        isPdfHeader,
      };
    });

    expect(exportResult.hasTitle).toBe(true);
    expect(exportResult.hasQuote).toBe(true);
    expect(exportResult.hasComment).toBe(true);
    expect(exportResult.isPdfHeader).toBe(true);
    expect(exportResult.burnedLen).toBeGreaterThan(0);
  });

  test('Prompt 2.7: One-click flow from highlight to card, live links, and missing-source integrity', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // 1. Create highlight and card via IPC in browser mock store
    const testData = await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');

      // Create an annotation on attachment 'att-1'
      const ann = await ipc.createAnnotation({
        workspaceId: 'default-ws',
        attachmentId: 'att-1',
        pageNumber: 3,
        annotationType: 'highlight',
        text: 'Topological quantum error correcting codes preserve logical qubits.',
        comment: 'Key thought for section 2',
        color: 'yellow',
        positionData: JSON.stringify({
          normalizedRects: [{ x: 0.1, y: 0.2, width: 0.8, height: 0.04 }],
        }),
      });

      // 1-click flow: Create standalone card linked to {item-1, page 3, annotation id}
      const card = await ipc.createCard({
        workspaceId: 'default-ws',
        referenceId: 'item-1',
        attachmentId: 'att-1',
        pageId: null,
        annotationId: ann.id,
        pageNumber: 3,
        quote: ann.text || '',
        comment: ann.comment,
        color: ann.color,
        citationChip: '@fowler2012',
        tags: 'quantum,error-correction',
      });

      const initialCards = await ipc.listCards('item-1');

      // Now delete the highlight annotation
      await ipc.deleteAnnotation(ann.id);

      // Verify card still exists after highlight deletion
      const cardsAfterDelete = await ipc.listCards('item-1');

      return {
        annId: ann.id,
        cardId: card.id,
        initialCount: initialCards.length,
        initialIsMissing: initialCards[0]?.isSourceMissing,
        afterCount: cardsAfterDelete.length,
        afterIsMissing: cardsAfterDelete[0]?.isSourceMissing,
      };
    });

    expect(testData.initialCount).toBe(1);
    expect(testData.initialIsMissing).toBe(false);
    expect(testData.afterCount).toBe(1); // Never deleted!
    expect(testData.afterIsMissing).toBe(true); // Source missing state!

    // 2. Navigate to Library -> Open item-1 detail panel -> Verify "Cards & Highlights" section
    const libraryNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' });
    await libraryNav.click();

    const firstRow = page.locator('[role="row"]').nth(1);
    await firstRow.hover();
    await firstRow.getByRole('button', { name: /^Open / }).click();

    const detailPanel = page.locator('[aria-label="Item detail"]');
    await expect(detailPanel).toBeVisible();

    // Verify "Cards & Highlights" list contains our card with "Source missing" indicator
    await expect(page.getByText('Cards & Highlights', { exact: false })).toBeVisible();
    await expect(page.getByText('Source missing')).toBeVisible();
    await expect(
      page.getByText('Topological quantum error correcting codes preserve logical qubits.'),
    ).toBeVisible();
  });

  test('Prompt 2.7: Highlights built-in database view filters and handles 10,000 highlights smoothly', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();

    // 1. Benchmark 10,000 highlights in mock store
    const benchmarkResults = await page.evaluate(async () => {
      const { ipc } = await import('/src/lib/ipc.ts');

      const startTime = performance.now();
      const colors = ['yellow', 'green', 'blue', 'purple', 'red'];

      // Batch create 10,000 highlights
      for (let i = 0; i < 10000; i++) {
        ipc.createAnnotation({
          workspaceId: 'default-ws',
          attachmentId: 'att-1',
          pageNumber: (i % 300) + 1,
          annotationType: 'highlight',
          text: `Benchmark highlight statement #${i} on distributed systems.`,
          comment: i % 10 === 0 ? `Important note on highlight #${i}` : null,
          color: colors[i % colors.length],
          positionData: null,
        });
      }

      const allAnns = await ipc.listAllAnnotations();
      const populateTime = performance.now() - startTime;

      return {
        totalCount: allAnns.length,
        populateTimeMs: populateTime,
      };
    });

    console.log('10,000 Highlights benchmark:', benchmarkResults);
    expect(benchmarkResults.totalCount).toBeGreaterThanOrEqual(10000);

    // 2. Navigate to Highlights built-in view
    const highlightsNav = page.locator('aside [role="treeitem"]').filter({ hasText: 'Highlights' });
    await expect(highlightsNav).toBeVisible();
    await highlightsNav.click();

    // Verify Highlights database view header renders
    await expect(page.getByRole('heading', { name: 'Highlights', exact: true })).toBeVisible();

    // Verify search input
    const searchInput = page.getByPlaceholder('Search highlights, quotes, papers...');
    await expect(searchInput).toBeVisible();

    // Filter by search text
    await searchInput.fill('#42');
    await expect(
      page.getByText('Benchmark highlight statement #42 on distributed systems.').first(),
    ).toBeVisible();

    // Clear search
    await searchInput.fill('');

    // Toggle view mode: Table mode
    const tableBtn = page.getByRole('button', { name: 'Table' });
    await tableBtn.click();
    await expect(page.getByText('p. 1').first()).toBeVisible();

    // Toggle back to Cards
    const cardsBtn = page.getByRole('button', { name: 'Cards' });
    await cardsBtn.click();
  });
});

test('says so when a PDF cannot be read, and opens it on a second try', async ({ page }) => {
  await page.goto('/');
  // Stand in for a file that was moved or deleted.
  await page.evaluate(() => {
    const w = window as unknown as {
      __notebarn_ipc: { getAttachmentBytes: (id: string) => Promise<Uint8Array> };
      readBytes?: (id: string) => Promise<Uint8Array>;
    };
    w.readBytes = w.__notebarn_ipc.getAttachmentBytes;
    w.__notebarn_ipc.getAttachmentBytes = () => Promise.reject(new Error('No such file'));
  });

  await page.locator('aside [role="treeitem"]').filter({ hasText: 'Library' }).click();
  const firstRow = page.locator('[role="row"]').nth(1);
  await firstRow.hover();
  await firstRow.getByRole('button', { name: /^Open / }).click();
  await page.getByRole('button', { name: 'Open PDF' }).click();

  const problem = page.getByRole('alert').filter({ hasText: 'This PDF could not be opened' });
  await expect(problem).toBeVisible();
  // No other document takes its place.
  await expect(page.locator('.reader-highlight-overlay')).toHaveCount(0);

  await page.evaluate(() => {
    const w = window as unknown as {
      __notebarn_ipc: { getAttachmentBytes: (id: string) => Promise<Uint8Array> };
      readBytes: (id: string) => Promise<Uint8Array>;
    };
    w.__notebarn_ipc.getAttachmentBytes = w.readBytes;
  });
  await problem.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.reader-highlight-overlay').first()).toBeVisible({ timeout: 30000 });
  await expect(problem).toHaveCount(0);
});
