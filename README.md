# vtex-seo-docs-mcp

[![npm](https://img.shields.io/npm/v/vtex-seo-docs-mcp)](https://www.npmjs.com/package/vtex-seo-docs-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)](https://www.typescriptlang.org/)

MCP server that indexes VTEX SEO documentation locally in SQLite FTS5, allowing Claude to query docs without accessing the web on every request.

## What it does

- Crawls multiple VTEX SEO documentation sections using a headless Playwright browser:
  - `developers.vtex.com` — storefront SEO, FastStore, sitemap, robots.txt, URL redirects, hreflang, cross-border stores, structured data, performance
  - `help.vtex.com` — SEO admin tutorials, Google Search Console tracking, structured data, meta tags
- Stores pages as Markdown in a local SQLite database with full-text search (FTS5)
- Exposes 6 MCP tools so Claude can search, retrieve, and inspect the cached docs
- Automatically detects stale cache and re-crawls in the background

## Requirements

- Node.js >= 18
- npm >= 9

## Installation

```bash
npm install -g vtex-seo-docs-mcp
npx playwright install chromium
```

Or run from source:

```bash
git clone https://github.com/lenninIbarrraGonzalez/vtex-seo-doc-mcp.git
cd vtex-seo-docs-mcp
npm install
npx playwright install chromium
npm run build
```

## First-time setup: crawl the docs

Before the MCP server can answer queries, crawl the documentation:

```bash
node dist/index.js crawl
# or with custom limits:
node dist/index.js crawl --depth 5 --pages 500
```

The database is stored at `~/.cache/vtex-seo-docs-mcp/docs.db` by default.

## Configure Claude Desktop

Add to your `claude_desktop_config.json` (usually `~/.claude/claude.json` or `~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "vtex-seo-docs": {
      "command": "node",
      "args": ["/path/to/vtex-seo-docs-mcp/dist/index.js", "serve"]
    }
  }
}
```

Replace `/path/to/` with the actual path to the project.

## MCP Tools

### `vtex_seo_search_docs`

Full-text search across all indexed VTEX SEO docs.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `query` | string | required | Search terms. Supports FTS5 syntax: `canonical*` (prefix), `"meta tags"` (phrase) |
| `limit` | number | 10 | Max results (1–50) |
| `offset` | number | 0 | Pagination offset |
| `response_format` | `markdown` \| `json` | `markdown` | Output format |

**Example queries:**
- `canonical URL configuration`
- `"structured data" schema`
- `sitemap*`

When no exact FTS5 match is found, the tool automatically expands the query using OR logic or synonym expansion. In `markdown` format a note is appended to the response; in `json` format the field `_fallback_strategy` indicates which strategy was used (`"or"`, `"synonyms"`, or absent for exact match).

---

### `vtex_seo_search_by_section`

Same as `vtex_seo_search_docs` but restricted to one section.

| Parameter | Type | Description |
|---|---|---|
| `section` | `developers` \| `help` | `developers` = technical docs, `help` = admin tutorials |
| `query` | string | Search terms |
| `limit` | number | Max results (1–50) |
| `offset` | number | Pagination offset |
| `response_format` | `markdown` \| `json` | Output format |

---

### `vtex_seo_get_page`

Retrieve the full content of a specific page by its URL path.

| Parameter | Type | Description |
|---|---|---|
| `path` | string | URL path, e.g. `/docs/guides/seo-canonical-url` |

Falls back to fuzzy match and keyword search when an exact path isn't found.

---

### `vtex_seo_list_sections`

List all indexed sections with page counts and last crawl date.

No parameters required.

---

### `vtex_seo_get_stats`

Return database statistics: total pages, sections, DB size, cache freshness.

No parameters required.

---

### `vtex_seo_refresh_cache`

Trigger a manual crawl to refresh the documentation cache.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `max_depth` | number | 10 | BFS depth limit |
| `max_pages` | number | 2000 | Maximum pages to crawl |
| `resume` | boolean | false | Skip pages already in DB |

A 30-minute cooldown is enforced between manual refresh calls. If called within the cooldown window, the response returns `status: "cooldown"` with a `retry_after_seconds` field instead of starting a new crawl.

## CLI commands

```bash
node dist/index.js serve           # start MCP server (stdio)
node dist/index.js crawl           # crawl and index docs
node dist/index.js search "query"  # search from terminal
node dist/index.js stats           # show database stats
```

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `VTEX_SEO_DB_PATH` | `~/.cache/vtex-seo-docs-mcp/docs.db` | SQLite database path |
| `VTEX_SEO_START_URLS` | VTEX SEO pages | Comma-separated crawl start URLs |
| `VTEX_SEO_URL_PATTERNS` | VTEX SEO patterns | Glob patterns for allowed URLs |
| `VTEX_SEO_CONTENT_SELECTOR` | `main, article, [role="main"]` | CSS selector for page content |
| `VTEX_SEO_CRAWL_DELAY_MS` | `500` | Milliseconds to wait between page requests during a crawl |

## Development

```bash
npm run dev            # tsx watch
npm run lint           # ESLint
npm run test           # vitest
npm run test:coverage  # coverage report (threshold: 80%)
npm run build          # compile to dist/
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

## License

MIT — see [LICENSE](LICENSE).
