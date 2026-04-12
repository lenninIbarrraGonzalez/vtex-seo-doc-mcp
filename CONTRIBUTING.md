# Contributing

## Requisitos

- Node.js >= 18
- npm >= 9

## Setup local

```bash
git clone <repo>
cd vtex-seo-docs-mcp
npm install
npx playwright install chromium
```

## Comandos de desarrollo

```bash
npm run build          # compilar TypeScript → dist/
npm run dev            # tsx watch (recarga automática)
npm run lint           # ESLint
npm run lint:fix       # ESLint con autofix
npm run test           # vitest (todos los tests)
npm run test:coverage  # vitest con reporte de cobertura HTML
```

## Antes de hacer un PR

1. Los tests deben pasar: `npm test`
2. La cobertura no debe bajar del umbral: `npm run test:coverage`
3. El linter no debe reportar errores: `npm run lint`
4. El build debe compilar sin errores: `npm run build`

El pre-commit hook (Husky + lint-staged) corre ESLint automáticamente sobre los archivos staged.

## Convención de commits

Este proyecto usa [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add new search tool
fix: correct FTS5 query sanitization
chore: update dependencies
test: add integration tests for db layer
docs: update README with new env variables
refactor: simplify BFS crawler queue logic
```

## Estructura del proyecto

```
src/
├── index.ts      # Entry point y CLI
├── constants.ts  # URLs, selectores, límites configurables via env
├── types.ts      # Tipos TypeScript compartidos
├── db.ts         # Capa SQLite + FTS5: schema, búsqueda, stats
├── scraper.ts    # Playwright BFS crawler
├── checker.ts    # Detección de caché stale y daemon de refresco
└── tools/        # Handlers de las herramientas MCP
```

## Estándares de calidad

- Sin `any` en TypeScript — usar `unknown` para datos externos
- Cobertura de tests >= 80% en todos los indicadores
- Validar inputs con `zod` usando `.strict()`
- Respetar `CHARACTER_LIMIT = 25000` en respuestas MCP
- Queries SQL siempre parametrizadas (sin concatenación de strings)
