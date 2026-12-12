# 0004 — PDF Viewer: pdf.js with Normalized Coordinate Rectangles and W3C TextQuote Anchors

## Decision

We adopt **`pdf.js` (`pdfjs-dist`)** for in-app PDF rendering and text selection, paired with a dual-representation storage model for annotations: **Normalized $[0, 1]$ Bounding Rectangles** and **W3C Prefix/Suffix TextQuote Anchors**.

## Context & Rationale

In Spike S2, we evaluated whether `pdf.js` inside Tauri's webview could render academic PDFs smoothly, handle text selection across challenging typography (dense monographs, scanned archival OCR layers, multi-column layouts, and rotated $90^\circ/270^\circ$ viewports), and persist highlights without coordinate drift.

1. **Performance**: A 300-page academic monograph opened in **$89.5\text{ ms}$** (against a $< 1,000\text{ ms}$ budget) and rendered its first page in **$14.1\text{ ms}$**, with negligible memory overhead ($8.5\text{ MB}$ initial heap) due to lazy page parsing.
2. **Normalized Coordinates**: Normalizing screen-space bounding rectangles into unit interval $[0, 1]$ bounding boxes relative to page dimensions ($\hat{x} = \frac{x}{W_{\text{page}}}, \hat{y} = \frac{y}{H_{\text{page}}}$) makes highlight overlays completely invariant across arbitrary zoom scale factors ($50\% - 300\%$). Overlays render using GPU-accelerated CSS percentages (`left: x * 100%`, `mix-blend-mode: multiply`) with zero layout recalculation.
3. **W3C TextQuote Anchors**: Storing target text alongside a 32-character leading `prefix` and trailing `suffix` provides $100\%$ disambiguation of recurring academic phrases (e.g. "convergence", "Theorem 1") across text layer rebuilds without depending on fragile DOM node paths.
4. **Line-Wrap Disambiguation**: We resolved a browser text layer quirk (where adjacent absolute `<span>` tags concatenate without whitespace in Chromium/WebKit selections) by injecting explicit whitespace tokens during text layer traversal.
5. **Accuracy Verification**: The automated test suite achieved **$100.0\%$ anchor accuracy** across 50 sample selections with coordinate drift $\Delta < 0.3\%$.
