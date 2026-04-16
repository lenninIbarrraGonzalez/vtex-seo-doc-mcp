# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `CRAWL_DELAY_MS` constant (default 500 ms, configurable via `VTEX_SEO_CRAWL_DELAY_MS`)
- `CRAWL_COOLDOWN_MS` constant (30 min) — enforced between manual `vtex_seo_refresh_cache` calls
- `SearchResponse` type wrapping `results[]` and `strategy` (`'or' | 'synonyms' | null`)
- Fallback strategy exposed in search responses: markdown note + `_fallback_strategy` JSON field
- `resetRefreshCooldown()` export for test isolation
- Expanded `START_URLS` to cover hreflang, robots.txt, redirects, structured data, cross-border, and help.vtex.com tracks

### Changed
- `searchDocs`, `searchDocsBySection`, `searchDocsByPathPrefix` now return `SearchResponse` instead of `SearchResult[]`
- `extractTitle` now parses raw HTML (H1 → og:title → `<title>`) instead of Markdown
- `extractContent` removes `<style>` and `<script>` tags before Markdown conversion
- `stripBoilerplate` removes escaped CSS blocks from syntax-highlighting components
- `vtex_seo_refresh_cache` enforces a 30-minute cooldown; returns `status: "cooldown"` when triggered early
- `hreflang` synonym set expanded with `alternate`/`alternates`

## [1.0.0] — 2026-04-12

### Added

- SQLite FTS5 database layer with full-text search, deduplication, and fallback strategies (`db.ts`)
- Playwright headless BFS crawler for VTEX SEO documentation SPAs (`scraper.ts`)
- Cache freshness checker with auto-refresh daemon (`checker.ts`)
- 6 MCP tools: `vtex_seo_search_docs`, `vtex_seo_search_by_section`, `vtex_seo_get_page`, `vtex_seo_list_sections`, `vtex_seo_get_stats`, `vtex_seo_refresh_cache`
- CLI subcommands: `serve`, `crawl`, `search`, `stats`
- Unit tests with ≥80% coverage (Vitest + coverage-v8)
- ESLint + Husky pre-commit hook for code quality enforcement
- Environment variable configuration for DB path, start URLs, and content selectors
