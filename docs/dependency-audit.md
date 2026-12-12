# Dependency and supply-chain review

Last run: 2026-12-10, Windows 11, `cargo-audit` 0.23.0 and `pnpm` 12.18.0 (stage O4). Run both again before every release.

```sh
cd apps/desktop/src-tauri && cargo audit   # reads .cargo/audit.toml
cd ../../.. && pnpm audit
```

## Result

`cargo audit` over 793 crates: **no unaccepted vulnerabilities**, 10 warnings. `pnpm audit`: **no known vulnerabilities**.

## Fixed in this review

| Package | Was | Now | Advisory |
|---|---|---|---|
| `serde_json` | 1.0.154 | 1.0.157 | RUSTSEC-2026-0649, 0650, 0659 |
| `serde`, `serde_core`, `serde_derive` | 1.0.229 (yanked) | 1.0.230 | yanked release |
| `dompurify` (through `mermaid`) | 3.4.18 | 3.5.1 | GHSA-hrxw-jjj6-2g2j (high) |

## Accepted, with the reason

| Advisory | Package | Why it stays | What protects the app |
|---|---|---|---|
| RUSTSEC-2026-0194 (quadratic start-tag check) | `quick-xml` 0.38.4, through `citationberg` 0.7.0 | `citationberg` 0.7.0 is the newest release and needs 0.38 | A style file is refused before parsing if any tag has more than 64 attributes (`cite/styles.rs`, `has_safe_shape`) |
| RUSTSEC-2026-0195 (namespace allocation) | same | same | A style file is refused with more than 32 namespace declarations; also limits on size (2 MB) and nesting (64), and no document type |

The app's own XML reading (EndNote imports, arXiv answers) uses `quick-xml` 0.42, which is patched.

## Warnings that remain

| Advisory | Package | Kind | Note |
|---|---|---|---|
| RUSTSEC-2024-0429 | `glib` 0.18.5 | unsound iterator | Linux only (GTK, through Tauri). Notebarn ships for macOS and Windows |
| RUSTSEC-2026-0543 | `chrono` 0.4.45 | unmaintained | Widely used, no known vulnerability. Moving away is a large change; revisit if an advisory with a fault appears |
| RUSTSEC-2024-0449 | `unsafe-libyaml`, through `hayagriva` | unmaintained | Not given outside input: Notebarn loads CSL files and JSON, not YAML |
| RUSTSEC-2026-0206, 0192 | `rustybuzz`, `ttf-parser` | unmaintained | Shape and read only the fonts shipped with the app, for PDF export |
| RUSTSEC-2024-0436, 0370 | `paste`, `proc-macro-error` | unmaintained | Build-time macros |
| RUSTSEC-2026-0370, 0371, 0372 | `zvariant`, `zbus_names`, `zvariant_derive` | unmaintained | Linux only (keychain and notifications) |

## Supply chain

| Control | State |
|---|---|
| Lockfiles | `pnpm-lock.yaml` and `apps/desktop/src-tauri/Cargo.lock` are committed. CI installs with `--frozen-lockfile` and builds with `--locked` |
| Build tools | Rust pinned in `rust-toolchain.toml`; `pnpm` pinned in `package.json` (`packageManager`); Node major version in `.nvmrc`; the Tauri CLI through the lockfile |
| GitHub Actions | Every action pinned to a commit SHA |
| New releases | `pnpm` refuses a package published in the last day (its default release-age cooldown) |
| Install scripts | None run. `pnpm` blocks them, and the three packages that ask (`esbuild`, `@swc/core`, `msw`) are set to `false` in `pnpm-workspace.yaml` |
| Package "agent skills" | Not approved (`pnpm approve` is never run) |

## What the build downloads

Cargo build scripts can run code and use the network. Two downloads happen, both checked:

| Download | From | Check |
|---|---|---|
| Embedding model files | Hugging Face, at the revision in `src-tauri/model_pin.rs` | SHA-256 and size of each file; the build fails otherwise (`build.rs`) |
| Tesseract and Leptonica sources, English language data | GitHub, by the `tesseract-rs` 0.6.0 build script | SHA-256 pinned inside that crate, which `Cargo.lock` pins by checksum |

The installed app downloads neither. `NOTEBARN_MODEL_FETCH=skip` builds without the model.

## Closed in stage O7 (2026-12-11)

`release.yml` used to give the signing secrets to the whole job. The only secret now is the update key and its password, given to the one step that signs, in a job whose install runs no dependency script (`pnpm check:release` holds this).
