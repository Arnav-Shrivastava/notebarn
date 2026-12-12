# 0003 — Canvas Engine: Custom Virtualized Viewport

## Decision

We adopt a **Custom Virtualized Transform Viewport with an In-Memory 2D R-Tree Spatial Index (`rbush`) and HTML5 2D Canvas Connectors** for NoteBarn's visual canvas view. We formally reject **`tldraw`** and **`@xyflow/react`** for the core canvas engine.

## Context & Rationale

NoteBarn requires a visual thinking surface (Heptabase-like) capable of smoothly panning and zooming ($\ge 55\text{ fps}$) with 5,000 rich academic cards (containing titles, abstract text, citation chips, inline SVG diagrams, and curved bezier connectors) while keeping cards interactively draggable and inline-editable.

In Spike S1, we prototyped three architectures:
1. **Approach B (Custom Virtualized)**: Achieved **$113\text{ fps}$** average pan/zoom and $5.2\text{ ms}$ drag latency at 5,000 cards. Spatial querying via `rbush` executes in $< 0.1\text{ ms}$. Only $15 - 35$ visible cards are mounted in the DOM at $1.0\times$ zoom, capping total DOM elements at $\approx 394$ regardless of dataset size. Connectors rendered on an underlying HTML5 2D `<canvas>` layer with instant bounding-box culling render in $< 0.3\text{ ms}$ GPU time. Memory usage is only **$30.7\text{ MB}$ JS Heap**.
2. **`tldraw` (Approach C)**: While delivering high frame rates, inspection of tldraw's production license revealed that production deployments require a commercial license key, and the SDK includes technical enforcement measures that verify keys and detect deployment environments. This violates NoteBarn's Non-Negotiables: **#1 (100% Local-First Offline)** and **#3 (Zero Telemetry & Third-Party Requests)**.
3. **`@xyflow/react` (Approach A)**: Even with `onlyRenderVisibleElements={true}`, xyflow's reactive Zustand store retains records and handle registries for all 5,000 nodes, causing heap usage to balloon to **$140.7\text{ MB}$** ($4.5\times$ Approach B). Furthermore, SVG `<path>` connectors trigger repeated layout reflows during pan/zoom.

Approach B is $100\%$ open-source and proprietary-owned, requires zero license fees, introduces no telemetry, and delivers superior memory efficiency.
