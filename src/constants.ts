import os from 'node:os';
import path from 'node:path';

export const CHARACTER_LIMIT = 25_000;

export const DEFAULT_MAX_DEPTH = 10;
export const DEFAULT_MAX_PAGES = 2_000;
export const DEFAULT_MAX_AGE_DAYS = 7;
export const DEFAULT_CHECK_INTERVAL_HOURS = 24;
export const DEFAULT_SEARCH_LIMIT = 10;
export const MAX_SEARCH_LIMIT = 50;

/** Milliseconds to wait between page requests during a crawl. Configurable via VTEX_SEO_CRAWL_DELAY_MS. */
export const CRAWL_DELAY_MS = Math.max(
  0,
  parseInt(process.env['VTEX_SEO_CRAWL_DELAY_MS'] ?? '500', 10),
);

/** Minimum milliseconds between two manual refresh_cache calls (30 minutes). */
export const CRAWL_COOLDOWN_MS = 30 * 60 * 1_000;

export const START_URLS: string[] =
  process.env['VTEX_SEO_START_URLS']?.split(',').map((u) => u.trim()) ?? [
    // developers.vtex.com — SEO guides
    'https://developers.vtex.com/docs/guides/storefront-seo',
    'https://developers.vtex.com/docs/guides/faststore/seo-overview',
    'https://developers.vtex.com/docs/guides/vtex-store-sitemap',
    'https://developers.vtex.com/docs/guides/vtex-io-documentation-creating-robots-files-for-cross-border-stores',
    'https://developers.vtex.com/docs/guides/vtex-io-documentation-managing-url-redirects',
    'https://developers.vtex.com/docs/guides/control-to-disable-the-canonical-tag',
    // developers.vtex.com — hreflang / alternate pages en cross-border
    'https://developers.vtex.com/docs/guides/vtex-io-documentation-indicating-alternate-pages-in-cross-border-stores',
    'https://developers.vtex.com/docs/guides/vtex-io-documentation-managing-landing-pages-in-cross-border-stores',
    'https://developers.vtex.com/docs/guides/cross-border-custom-urls-1',
    // help.vtex.com — track SEO (formato antiguo)
    'https://help.vtex.com/en/tracks/seo-para-lojas-vtex--eK3TPJqQkNCRVouAFQSBn',
    // help.vtex.com — tutoriales SEO (nueva estructura /en/docs/tutorials/)
    'https://help.vtex.com/en/docs/tutorials/configuring-seo-in-your-store',
    'https://help.vtex.com/en/docs/tutorials/improving-the-seo-of-product-listing-pages',
    'https://help.vtex.com/en/docs/tutorials/google-search-console-tracking-sitemap',
    'https://help.vtex.com/en/docs/tutorials/google-search-console-tracking-robots-txt',
    'https://help.vtex.com/en/docs/tutorials/structured-data-through-google-search-console-data-markers',
    'https://help.vtex.com/en/docs/tutorials/how-to-use-the-meta-tags-control',
    'https://help.vtex.com/en/docs/tutorials/managing-url-redirects',
    'https://help.vtex.com/en/docs/tutorials/configuring-seo-via-headless-cms',
    'https://help.vtex.com/en/docs/tutorials/about-google-search-console',
  ];

export const URL_PATTERNS: string[] =
  process.env['VTEX_SEO_URL_PATTERNS']?.split(',').map((p) => p.trim()) ?? [
    // developers.vtex.com — existing
    '*developers.vtex.com/docs/guides/storefront-seo*',
    '*developers.vtex.com/docs/guides/faststore/seo*',
    '*developers.vtex.com/docs/guides/*seo*',
    '*developers.vtex.com/docs/guides/*canonical*',
    '*developers.vtex.com/docs/guides/*sitemap*',
    // developers.vtex.com — new topics
    '*developers.vtex.com/docs/guides/*robots*',
    '*developers.vtex.com/docs/guides/*redirect*',
    '*developers.vtex.com/docs/guides/*hreflang*',
    '*developers.vtex.com/docs/guides/*alternate*',
    '*developers.vtex.com/docs/guides/*cross-border*',
    '*developers.vtex.com/docs/guides/*structured-data*',
    '*developers.vtex.com/docs/guides/*performance*',
    '*developers.vtex.com/docs/guides/*meta*',
    // help.vtex.com — tracks y artículos internos del track SEO
    '*help.vtex.com/en/tracks/*seo*',
    '*help.vtex.com/en/tutorial/*seo*',
    '*help.vtex.com/en/tutorial/*sitemap*',
    '*help.vtex.com/en/tutorial/*redirect*',
    '*help.vtex.com/en/tutorial/*canonical*',
    '*help.vtex.com/en/tutorial/*robots*',
    '*help.vtex.com/en/tutorial/*hreflang*',
    '*help.vtex.com/en/faq/*seo*',
    // help.vtex.com — tutoriales SEO (formato antiguo /en/tutorial/)
    '*help.vtex.com/en/tutorial/*google*',
    '*help.vtex.com/en/tutorial/*schema*',
    '*help.vtex.com/en/tutorial/*structured*',
    '*help.vtex.com/en/tutorial/*metatag*',
    '*help.vtex.com/en/tutorial/*meta-tag*',
    // help.vtex.com — nueva estructura /en/docs/tutorials/
    '*help.vtex.com/en/docs/tutorials/*seo*',
    '*help.vtex.com/en/docs/tutorials/*sitemap*',
    '*help.vtex.com/en/docs/tutorials/*redirect*',
    '*help.vtex.com/en/docs/tutorials/*canonical*',
    '*help.vtex.com/en/docs/tutorials/*robots*',
    '*help.vtex.com/en/docs/tutorials/*hreflang*',
    '*help.vtex.com/en/docs/tutorials/*google-search-console*',
    '*help.vtex.com/en/docs/tutorials/*structured*',
    '*help.vtex.com/en/docs/tutorials/*meta*',
    // help.vtex.com — nueva estructura /en/docs/tracks/
    '*help.vtex.com/en/docs/tracks/*seo*',
    // developers.vtex.com — FastStore y guías adicionales
    '*developers.vtex.com/docs/guides/faststore/*seo*',
    '*developers.vtex.com/docs/guides/*google*',
    '*developers.vtex.com/docs/guides/*schema*',
  ];

export const CONTENT_SELECTOR =
  process.env['VTEX_SEO_CONTENT_SELECTOR'] ?? 'main, article, [role="main"]';

export const DB_PATH =
  process.env['VTEX_SEO_DB_PATH'] ??
  path.join(os.homedir(), '.cache', 'vtex-seo-docs-mcp', 'docs.db');

export const SECTIONS = ['developers', 'help'] as const;
