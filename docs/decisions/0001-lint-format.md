# 0001 — Lint and Format Toolchain

## Decision

We choose **Biome** as our unified linter and code formatter across the repository.

## Rationale

Biome replaces the multi-tool ESLint and Prettier ecosystem with a single, high-performance Rust-powered binary that formats and lints code in milliseconds with zero configuration conflict. By consolidating linting and formatting into one tool (`@biomejs/biome`), we eliminate brittle glue packages (`eslint-config-prettier`, parser bridges, complex flat-config plugin matrices), drastically reduce dependency footprint and install time, and enforce consistent formatting and recommended lint rules for TypeScript and React out of the box. This decision directly aligns with Notebarn's local-first architecture and performance-first engineering ethos, ensuring instant feedback loops in local pre-commit hooks and CI pipelines while keeping configuration simple and maintainable.
