# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
