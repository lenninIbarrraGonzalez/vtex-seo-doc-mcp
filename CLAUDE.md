# vtex-seo-docs-mcp

MCP server en TypeScript que indexa documentación SEO de VTEX en una base de datos local SQLite con FTS5, permitiendo a Claude consultar esta documentación sin acceder a la web cada vez.

## Stack técnico

- **Runtime:** Node.js ≥ 18, TypeScript strict
- **MCP:** `@modelcontextprotocol/sdk` — `McpServer` + `StdioServerTransport`
- **DB:** `better-sqlite3` + FTS5 (SQLite virtual table)
- **Crawler:** `playwright` headless Chromium (BFS sobre SPAs Next.js)
- **HTML parsing:** `cheerio` + `turndown` (HTML → Markdown)
- **Validación:** `zod` con `.strict()` en todos los inputs
- **Tests:** `vitest` + `@vitest/coverage-v8` (cobertura ≥ 80%)
- **Linting:** ESLint + `@typescript-eslint` + Husky pre-commit

## Estructura

```
src/
├── index.ts          # Entry point: McpServer + StdioServerTransport
├── constants.ts      # URLs de inicio, selectores, CHARACTER_LIMIT
├── types.ts          # Interfaces TypeScript
├── db.ts             # SQLite FTS5: init, upsert, search, stats
├── scraper.ts        # Playwright BFS: crawl, clean, hash
├── checker.ts        # Freshness: isStale, autoRefreshDaemon
└── tools/
    ├── search.ts     # vtex_seo_search_docs, vtex_seo_search_by_section
    ├── pages.ts      # vtex_seo_get_page, vtex_seo_list_sections
    ├── stats.ts      # vtex_seo_get_stats
    └── crawl.ts      # vtex_seo_refresh_cache
```

## Convención de nombres de herramientas

`vtex_seo_<acción>` — ej. `vtex_seo_search_docs`, `vtex_seo_get_page`

## Comandos

```bash
npm run build          # compilar TypeScript → dist/
npm run dev            # tsx watch para desarrollo
npm run lint           # ESLint
npm run test           # vitest
npm run test:coverage  # vitest con reporte de cobertura
```

```bash
node dist/index.js serve   # iniciar MCP server (stdio)
node dist/index.js crawl   # crawlear docs
node dist/index.js search "canonical URL"
node dist/index.js stats
```

## Fuentes de documentación

| Sección | URL | Descripción |
|---------|-----|-------------|
| `developers` | `https://developers.vtex.com/docs/guides/seo` | SEO técnico, Store Framework, FastStore |
| `help` | `https://help.vtex.com/en/tutorial/seo` | SEO desde el admin VTEX |

Variables de entorno configurables:
- `VTEX_SEO_START_URLS` — URLs de inicio (comma-separated)
- `VTEX_SEO_URL_PATTERNS` — patrones de URL permitidos para el crawler
- `VTEX_SEO_CONTENT_SELECTOR` — selector CSS del contenido (default: `main, article, [role="main"]`)
- `VTEX_SEO_DB_PATH` — ruta a la base de datos SQLite

## Referencia de arquitectura

Los MCPs de referencia (Python) están en:
- `/home/satanas/Documentos/lg-mcp-docs/` — patrón completo de db, scraper, server, checker
- `/home/satanas/Documentos/roku-docs-mcp/` — misma arquitectura

## Plan de trabajo

Ver `plan/PLAN.md` para el estado de avance por etapas.

## Calidad (producto open source)

- Sin `any` en TypeScript — usar `unknown` para datos externos
- Cobertura de tests ≥ 80% en todos los componentes
- ESLint + Husky bloquean commits con código inválido
- Conventional Commits: `feat:`, `fix:`, `chore:`, `test:`, `docs:`
- `CHARACTER_LIMIT = 25000` en todas las respuestas MCP
