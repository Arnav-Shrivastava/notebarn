// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Deterministic canvas benchmark data. `packages/core/src/canvas/bench-data.ts` generates the
//! same items and connectors from the same seed (a test on each side checks the same golden
//! values), so a benchmark in the browser and one in a seeded library measure the same canvas.

use notebarn_lib::db::canvas::{create_canvas, create_canvas_connectors, create_canvas_items};
use notebarn_lib::db::Db;
use notebarn_lib::filestore::store_bytes;
use notebarn_lib::models::*;

pub const BENCH_SEED: u32 = 20_261_121;

/// A 2 by 2 PNG in two highlight colours, stored once and shown by every image item.
pub const BENCH_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02, 0x08, 0x02, 0x00, 0x00, 0x00, 0xFD, 0xD4, 0x9A,
    0x73, 0x00, 0x00, 0x00, 0x12, 0x49, 0x44, 0x41, 0x54, 0x78, 0xDA, 0x63, 0x78, 0xF8, 0xF6, 0xC7,
    0xEF, 0x8F, 0xC7, 0x19, 0x20, 0x14, 0x00, 0x4D, 0x1F, 0x0A, 0xF3, 0x27, 0x4D, 0xC7, 0xA3, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
];
const COLUMNS: usize = 100;
const WORDS: [&str; 24] = [
    "attention",
    "protein",
    "climate",
    "graph",
    "quantum",
    "survey",
    "language",
    "ocean",
    "memory",
    "signal",
    "theory",
    "evidence",
    "method",
    "sample",
    "model",
    "result",
    "argument",
    "source",
    "review",
    "network",
    "field",
    "measure",
    "claim",
    "data",
];

/// mulberry32, a small seeded generator with the same output in Rust and JavaScript.
pub struct Mulberry32(u32);

impl Mulberry32 {
    pub fn new(seed: u32) -> Self {
        Self(seed)
    }

    pub fn next_f64(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6D2B_79F5);
        let a = self.0;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct BenchItem {
    pub id: String,
    pub image: bool,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BenchConnector {
    pub id: String,
    pub from: usize,
    pub to: usize,
}

/// `items` cards on a grid with jitter, about a quarter of them images, and `connectors`
/// connectors between nearby cards.
pub fn generate(
    seed: u32,
    items: usize,
    connectors: usize,
) -> (Vec<BenchItem>, Vec<BenchConnector>) {
    let mut rng = Mulberry32::new(seed);
    let mut out = Vec::with_capacity(items);
    for i in 0..items {
        let col = (i % COLUMNS) as f64;
        let row = (i / COLUMNS) as f64;
        let x = col * 320.0 + (rng.next_f64() * 40.0).round();
        let y = row * 260.0 + (rng.next_f64() * 40.0).round();
        let image = rng.next_f64() < 0.25;
        let step = (rng.next_f64() * 5.0).floor();
        let height = if image { 160.0 } else { 100.0 + step * 20.0 };
        let words = 8 + (rng.next_f64() * 48.0).floor() as usize;
        let text = (0..words)
            .map(|_| WORDS[(rng.next_f64() * WORDS.len() as f64).floor() as usize])
            .collect::<Vec<_>>()
            .join(" ");
        out.push(BenchItem {
            id: format!("bench-{i:05}"),
            image,
            x,
            y,
            width: 240.0,
            height,
            text,
        });
    }
    let span = items.saturating_sub(1).clamp(1, 150) as f64;
    let mut links = Vec::with_capacity(connectors);
    if items >= 2 {
        for j in 0..connectors {
            let from = (rng.next_f64() * items as f64).floor() as usize;
            let to = (from + 1 + (rng.next_f64() * span).floor() as usize) % items;
            let to = if to == from { (from + 1) % items } else { to };
            links.push(BenchConnector {
                id: format!("bench-c-{j:05}"),
                from,
                to,
            });
        }
    }
    (out, links)
}

/// Writes the benchmark canvas into `db` and returns its id. Images point at one small stored
/// blob row so every image item has a live source.
pub fn seed_canvas(db: &Db, workspace_id: &str, items: usize, connectors: usize) -> String {
    let (gen_items, gen_links) = generate(BENCH_SEED, items, connectors);
    let canvas = create_canvas(
        db,
        CreateCanvasInput {
            workspace_id: workspace_id.to_string(),
            name: format!("Benchmark: {items} cards"),
            description: None,
            icon: None,
            order_key: None,
        },
    )
    .expect("create bench canvas");
    let library_dir = db.paths().library_dir.clone();
    let blob_id = db
        .with_writer(|conn| {
            store_bytes(
                &library_dir,
                conn,
                workspace_id,
                BENCH_PNG,
                "bench.png",
                "image/png",
            )
        })
        .expect("bench image")
        .0
        .id;
    let new_items = gen_items
        .iter()
        .map(|g| NewCanvasItem {
            id: Some(format!("{}-{}", g.id, &canvas.id[canvas.id.len() - 6..])),
            item_type: if g.image { "image" } else { "card" }.to_string(),
            source_type: g.image.then(|| "blob".to_string()),
            source_id: g.image.then(|| blob_id.clone()),
            x: g.x,
            y: g.y,
            width: g.width,
            height: g.height,
            text_preview: Some(g.text.clone()),
            ..Default::default()
        })
        .collect::<Vec<_>>();
    let created = create_canvas_items(
        db,
        CreateCanvasItemsInput {
            workspace_id: workspace_id.to_string(),
            canvas_id: canvas.id.clone(),
            items: new_items,
        },
    )
    .expect("bench items");
    let new_links = gen_links
        .iter()
        .map(|l| NewCanvasConnector {
            from_item_id: created[l.from].id.clone(),
            to_item_id: created[l.to].id.clone(),
            ..Default::default()
        })
        .collect::<Vec<_>>();
    create_canvas_connectors(
        db,
        CreateCanvasConnectorsInput {
            workspace_id: workspace_id.to_string(),
            canvas_id: canvas.id.clone(),
            connectors: new_links,
        },
    )
    .expect("bench connectors");
    canvas.id
}
