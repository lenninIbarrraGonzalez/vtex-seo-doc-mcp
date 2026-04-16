import crypto from 'node:crypto';

import * as cheerio from 'cheerio';
import TurndownService from 'turndown';

import {
  CONTENT_SELECTOR,
  CRAWL_DELAY_MS,
  DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_PAGES,
  START_URLS,
  URL_PATTERNS,
} from './constants.js';
import {
  getAllUrls,
  getPageHash,
  getPathByHash,
  setCacheMeta,
  stripBoilerplate,
  upsertDoc,
} from './db.js';
import type { CrawlStats, Section } from './types.js';

// ---------------------------------------------------------------------------
// Turndown singleton
// ---------------------------------------------------------------------------

const _td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Pause execution for the given number of milliseconds. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Pure utility functions (testable without Playwright)
// ---------------------------------------------------------------------------

/** Return a 16-character SHA-256 hex digest of the given string. */
export function contentHash(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
}

/** Extract the URL pathname from a full URL string. */
export function urlToPath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

const _SECTION_HOSTNAMES: Readonly<Record<string, Section>> = {
  'developers.vtex.com': 'developers',
  'help.vtex.com': 'help',
};

/** Map a URL to its VTEX documentation section, or null if unknown. */
export function urlToSection(url: string): Section | null {
  try {
    const { hostname } = new URL(url);
    return _SECTION_HOSTNAMES[hostname] ?? null;
  } catch {
    return null;
  }
}

/**
 * Extract the page title from raw HTML, trying in order:
 * 1. First <h1> element text
 * 2. <meta property="og:title"> content
 * 3. First segment of <title> (before the first "|" or "–")
 *
 * Operating on HTML (via cheerio) before Turndown conversion is more reliable
 * than parsing the resulting Markdown, because VTEX docs render titles in
 * plain text rather than as Markdown H1 headings.
 */
export function extractTitle(html: string): string {
  const $ = cheerio.load(html);
  const h1 = $('h1').first().text().trim();
  if (h1) return h1;
  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() ?? '';
  if (ogTitle) return ogTitle;
  const rawPageTitle = $('title').first().text().trim();
  return rawPageTitle.split(/[|–—]/)[0]?.trim() ?? '';
}

/**
 * Normalize markdown content:
 * 1. Collapse 3+ consecutive newlines to 2.
 * 2. Strip VTEX breadcrumb navigation and footer via stripBoilerplate.
 */
export function cleanContent(markdown: string): string {
  const normalized = markdown.replace(/\n{3,}/g, '\n\n');
  return stripBoilerplate(normalized);
}

/** Convert an HTML fragment to Markdown using Turndown. */
export function htmlToMarkdown(html: string): string {
  return _td.turndown(html);
}

/**
 * Extract the main content element from a full HTML page and convert it to Markdown.
 * Uses CONTENT_SELECTOR to locate the content element (e.g. "main, article").
 * Returns an empty string if no matching element is found.
 *
 * Removes <style>, <script>, <noscript>, and aria-hidden elements before the
 * Turndown conversion to prevent CSS/JS from leaking into the Markdown output.
 */
export function extractContent(pageHtml: string): string {
  const $ = cheerio.load(pageHtml);
  const el = $(CONTENT_SELECTOR).first();
  if (el.length === 0) return '';
  el.find('style, script, noscript, [aria-hidden="true"]').remove();
  const html = $.html(el) ?? '';
  if (!html.trim()) return '';
  return htmlToMarkdown(html);
}

// ---------------------------------------------------------------------------
// URL utilities (exported for testability)
// ---------------------------------------------------------------------------

/**
 * Test whether a URL matches any of the given glob patterns.
 * Patterns may use '*' as a wildcard (e.g. "*developers.vtex.com/docs*").
 */
export function matchesUrlPatterns(url: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    const regexStr =
      '^' +
      pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&') // escape regex specials except *
        .replace(/\*/g, '.*') +
      '$';
    return new RegExp(regexStr, 'i').test(url);
  });
}

/** Remove query string and URL fragment to produce a canonical URL for deduplication. */
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return /^[^?#]+/.exec(raw)?.[0] ?? raw;
  }
}

// ---------------------------------------------------------------------------
// BFS crawler
// ---------------------------------------------------------------------------

interface BfsItem {
  url: string;
  depth: number;
}

/**
 * Crawl VTEX SEO documentation using a breadth-first strategy.
 *
 * Launches a headless Chromium browser, visits each URL, extracts the main
 * content element, converts it to Markdown, deduplicates against existing DB
 * entries (by content hash), and upserts changed pages.
 *
 * @param maxDepth  Maximum BFS depth from the start URLs (default: 10).
 * @param maxPages  Maximum number of pages to process (default: 2000).
 * @param resume    When true, skip URLs already stored in the DB.
 */
export async function crawlDocs(
  maxDepth: number = DEFAULT_MAX_DEPTH,
  maxPages: number = DEFAULT_MAX_PAGES,
  resume: boolean = false,
): Promise<CrawlStats> {
  const { chromium } = await import('playwright');
  const startTime = Date.now();

  const visited = new Set<string>();
  const alreadyCrawled = resume ? getAllUrls() : new Set<string>();

  let saved = 0;
  let skipped = 0;
  let errors = 0;

  // Seed the BFS queue with all configured start URLs
  const queue: BfsItem[] = START_URLS.map((url) => ({ url: normalizeUrl(url), depth: 0 }));
  for (const { url } of queue) {
    visited.add(url);
  }

  const browser = await chromium.launch({ headless: true });
  let context: Awaited<ReturnType<typeof browser.newContext>> | null = null;

  try {
    context = await browser.newContext({
      userAgent: 'vtex-seo-docs-mcp/1.0 (documentation indexer)',
    });

    while (queue.length > 0) {
      if (saved + skipped + errors >= maxPages) break;

      const item = queue.shift();
      if (item === undefined) break;
      const { url, depth } = item;

      // Resume mode: skip URLs already in the DB
      if (resume && alreadyCrawled.has(url)) {
        skipped++;
        continue;
      }

      let page: Awaited<ReturnType<typeof context.newPage>> | null = null;
      try {
        page = await context.newPage();
        await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 });

        const html = await page.content();
        const docPath = urlToPath(url);

        const markdown = extractContent(html);
        if (markdown.trim() === '') {
          skipped++;
        } else {
          const cleaned = cleanContent(markdown);
          const hash = contentHash(cleaned);

          // Skip if content is unchanged since last crawl
          const existingHash = getPageHash(docPath);
          if (existingHash === hash) {
            skipped++;
          } else {
            // Skip duplicates (same content reachable at multiple paths)
            const duplicatePath = getPathByHash(hash);
            if (duplicatePath !== null && duplicatePath !== docPath) {
              skipped++;
            } else {
              const title = extractTitle(html);
              const section = urlToSection(url);
              upsertDoc(url, docPath, section, title, cleaned, hash);
              saved++;
            }
          }
        }

        // Discover links for the next BFS level using cheerio (avoids DOM types)
        if (depth < maxDepth) {
          const $links = cheerio.load(html);
          const pageBase = url;
          $links('a[href]').each((_, el) => {
            const href = $links(el).attr('href') ?? '';
            if (!href) return;
            try {
              const resolved = new URL(href, pageBase).toString();
              const normalized = normalizeUrl(resolved);
              if (!visited.has(normalized) && matchesUrlPatterns(normalized, URL_PATTERNS)) {
                visited.add(normalized);
                queue.push({ url: normalized, depth: depth + 1 });
              }
            } catch {
              // Skip malformed hrefs
            }
          });
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`[scraper] Error crawling ${url}: ${msg}`);
        errors++;
      } finally {
        if (page !== null) {
          await page.close().catch(() => undefined);
        }
      }

      // Rate limiting: pause between requests to avoid hammering the server
      if (CRAWL_DELAY_MS > 0) {
        await sleep(CRAWL_DELAY_MS);
      }

      const processed = saved + skipped + errors;
      if (processed % 50 === 0 && processed > 0) {
        console.error(
          `[scraper] Progress: processed=${processed} saved=${saved} skipped=${skipped} errors=${errors}`,
        );
      }
    }

  } finally {
    await context?.close().catch(() => undefined);
    await browser.close();
  }

  setCacheMeta('last_crawled', new Date().toISOString());

  const durationMs = Date.now() - startTime;
  console.error(
    `[scraper] Crawl complete: saved=${saved} skipped=${skipped} errors=${errors} duration=${durationMs}ms`,
  );

  return { saved, skipped, errors, durationMs };
}
