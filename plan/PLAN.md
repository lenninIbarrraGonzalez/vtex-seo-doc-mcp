# Plan de trabajo: vtex-seo-docs-mcp

Producto open source — base de conocimiento local de documentación VTEX SEO para Claude.
Cada fase se commitea al completarse.

---

## Etapa 0 — Skills de calidad

> Crear todos los skills ANTES de escribir código del MCP.

- [x] skill: `vtex-docs-mcp` — arquitectura y patrones del MCP
- [x] skill: `conventional-commits` — commits estructurados
- [x] skill: `typescript-cleancode` — calidad TypeScript / SOLID
- [x] skill: `mcp-unit-testing` — tests con Vitest para MCP servers
- [x] skill: `open-source-release` — checklist de release open source
- [x] skill: `mcp-security-review` — seguridad antes de publicar

---

## Etapa 0.5 — Inicialización del proyecto

- [x] Crear carpeta `vtex-seo-docs-mcp/`
- [x] `git init` + rama `main`
- [x] `CLAUDE.md` con contexto del proyecto
- [x] `plan/PLAN.md` con checkboxes
- [x] Commit inicial: `chore: init project with CLAUDE.md and plan`

---

## Etapa 1 — Scaffold

- [x] `package.json` con dependencias y scripts
- [x] `tsconfig.json` (strict, ES2022, Node16)
- [x] `eslint.config.js` con reglas TypeScript (flat config ESLint v9)
- [x] `husky` + `lint-staged` pre-commit hook (ESLint)
- [x] `src/constants.ts` — URLs, secciones, límites
- [x] `src/types.ts` — interfaces TypeScript
- [x] Commit: `chore: scaffold project with ESLint and husky`

---

## Etapa 2 — Base de datos (`src/db.ts`)

- [x] `initDb()` — CREATE TABLE docs + FTS5 + triggers + índices
- [x] `upsertDoc()` + `getPageHash()` + `getPathByHash()`
- [x] `searchDocs()` con fallbacks OR/synonyms
- [x] `searchDocsBySection()` + `searchDocsByPathPrefix()`
- [x] `getPage()` + `getPageFuzzy()` + `getPageByPathKeywords()`
- [x] `listSections()` + `getStats()` + `getCacheMeta()` + `setCacheMeta()`
- [x] Tests `tests/db.test.ts` con cobertura ≥ 80% (96.54% stmts, 100% fns)
- [x] Commit: `feat(db): implement SQLite FTS5 database layer`

---

## Etapa 3 — Crawler (`src/scraper.ts`)

- [x] BFS con Playwright headless
- [x] Extracción con cheerio (selector `main, article`)
- [x] Conversión HTML → Markdown con turndown
- [x] `cleanContent()` — eliminar breadcrumbs y footer VTEX
- [x] `urlToSection()` — mapear URL a sección
- [x] `contentHash()` — SHA-256 para deduplicación
- [x] Soporte `resume` — saltar URLs ya indexadas
- [x] `crawlDocs(maxDepth, maxPages, resume)`
- [x] Tests `tests/scraper.test.ts` — funciones puras (42 tests)
- [x] Commit: `feat(scraper): implement Playwright BFS crawler`

---

## Etapa 4 — Freshness checker (`src/checker.ts`)

- [x] `isStale(maxAgeDays)`
- [x] `runRefresh(maxDepth, maxPages)` — async, captura errores sin lanzar
- [x] `startAutoRefreshDaemon(checkIntervalHours, maxAgeDays)`
- [x] Commit: `feat(checker): implement cache freshness checker`

---

## Etapa 5 — Herramientas MCP

- [x] `src/tools/search.ts` — `vtex_seo_search_docs`, `vtex_seo_search_by_section`
- [x] `src/tools/pages.ts` — `vtex_seo_get_page`, `vtex_seo_list_sections`
- [x] `src/tools/stats.ts` — `vtex_seo_get_stats`
- [x] `src/tools/crawl.ts` — `vtex_seo_refresh_cache`
- [x] `src/index.ts` — McpServer + StdioServerTransport
- [x] CLI: subcomandos `serve | crawl | search | stats`
- [x] Commit: `feat(tools): implement MCP server tools and entry point`

---

## Etapa 6 — Tests completos (cobertura ≥ 80%)

- [x] `vitest.config.ts` con thresholds de cobertura
- [x] `tests/tools/search.test.ts`
- [x] `tests/tools/pages.test.ts`
- [x] `tests/tools/stats.test.ts`
- [x] `tests/tools/crawl.test.ts` con mock de scraper
- [x] `npm run test:coverage` pasa sin errores (84.37% stmts, 92.85% branches, 93.75% fns)
- [x] Commit: `test: add unit tests with ≥80% coverage`

---

## Etapa 7 — Release open source

- [x] `npm run build` sin errores
- [x] `README.md` — badges, instalación, tools, configuración, ejemplos
- [x] `LICENSE` — MIT
- [x] `CONTRIBUTING.md`
- [x] `CHANGELOG.md`
- [x] Instalar Playwright browsers: `npx playwright install chromium`
- [x] Actualizar URLs de inicio (developers.vtex.com restructuró la documentación SEO)
- [x] Smoke test: crawl 20 páginas + búsqueda `"canonical URL"` (2 páginas indexadas, resultados OK)
- [x] Registrar en `~/.claude/settings.json` (entry: `vtex-seo-docs`)
- [x] Commit: `chore: update start URLs and finalize release artifacts`

---

## Referencias

| Archivo | Rol |
|---------|-----|
| `/home/satanas/Documentos/lg-mcp-docs/src/lg_docs_mcp/db.py` | Esquema FTS5 + búsqueda |
| `/home/satanas/Documentos/lg-mcp-docs/src/lg_docs_mcp/scraper.py` | BFS + limpieza de contenido |
| `/home/satanas/Documentos/lg-mcp-docs/src/lg_docs_mcp/server.py` | Patrón herramientas MCP |
