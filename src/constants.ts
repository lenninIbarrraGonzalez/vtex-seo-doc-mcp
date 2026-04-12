import os from 'node:os';
import path from 'node:path';

export const CHARACTER_LIMIT = 25_000;

export const DEFAULT_MAX_DEPTH = 10;
export const DEFAULT_MAX_PAGES = 2_000;
export const DEFAULT_MAX_AGE_DAYS = 7;
export const DEFAULT_CHECK_INTERVAL_HOURS = 24;
export const DEFAULT_SEARCH_LIMIT = 10;
export const MAX_SEARCH_LIMIT = 50;

export const START_URLS: string[] =
  process.env['VTEX_SEO_START_URLS']?.split(',').map((u) => u.trim()) ?? [
    'https://developers.vtex.com/docs/guides/storefront-seo',
    'https://developers.vtex.com/docs/guides/faststore/seo-overview',
  ];

export const URL_PATTERNS: string[] =
  process.env['VTEX_SEO_URL_PATTERNS']?.split(',').map((p) => p.trim()) ?? [
    '*developers.vtex.com/docs/guides/storefront-seo*',
    '*developers.vtex.com/docs/guides/faststore/seo*',
    '*developers.vtex.com/docs/guides/*seo*',
    '*developers.vtex.com/docs/guides/*canonical*',
    '*developers.vtex.com/docs/guides/*sitemap*',
  ];

export const CONTENT_SELECTOR =
  process.env['VTEX_SEO_CONTENT_SELECTOR'] ?? 'main, article, [role="main"]';

export const DB_PATH =
  process.env['VTEX_SEO_DB_PATH'] ??
  path.join(os.homedir(), '.cache', 'vtex-seo-docs-mcp', 'docs.db');

export const SECTIONS = ['developers', 'help'] as const;
