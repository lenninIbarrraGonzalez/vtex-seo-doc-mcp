import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { CHARACTER_LIMIT, CRAWL_COOLDOWN_MS, DEFAULT_MAX_DEPTH, DEFAULT_MAX_PAGES } from '../constants.js';

// ---------------------------------------------------------------------------
// In-process cooldown (prevents accidental concurrent or rapid re-crawls)
// ---------------------------------------------------------------------------

let lastRefreshStartedAt: number | null = null;

/** Reset the cooldown timer. Exposed for testing only. */
export function resetRefreshCooldown(): void {
  lastRefreshStartedAt = null;
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerCrawlTools(server: McpServer): void {
  server.registerTool(
    'vtex_seo_refresh_cache',
    {
      description: [
        'Re-crawl VTEX SEO documentation and refresh the local SQLite cache.',
        'Uses Playwright (headless Chromium) with BFS — the first crawl may take 15–30 minutes.',
        'Use resume=true to skip URLs already indexed and continue an interrupted crawl.',
        'Run vtex_seo_get_stats first to check if a refresh is actually needed.',
      ].join(' '),
      inputSchema: {
        max_depth: z
          .number()
          .int()
          .min(1)
          .max(20)
          .default(DEFAULT_MAX_DEPTH)
          .describe(`BFS depth limit (1–20, default ${DEFAULT_MAX_DEPTH}).`),
        max_pages: z
          .number()
          .int()
          .min(1)
          .max(10_000)
          .default(DEFAULT_MAX_PAGES)
          .describe(`Maximum pages to crawl (1–10000, default ${DEFAULT_MAX_PAGES}).`),
        resume: z
          .boolean()
          .default(false)
          .describe(
            'If true, skip URLs already in the DB to resume an interrupted crawl without re-fetching already-indexed pages.',
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ max_depth, max_pages, resume }) => {
      // Cooldown guard: reject requests that arrive too soon after the last crawl
      const now = Date.now();
      if (lastRefreshStartedAt !== null && now - lastRefreshStartedAt < CRAWL_COOLDOWN_MS) {
        const retryAfterSeconds = Math.ceil((CRAWL_COOLDOWN_MS - (now - lastRefreshStartedAt)) / 1000);
        const text = JSON.stringify({
          status: 'cooldown',
          message: 'A crawl was started recently. Please wait before refreshing again.',
          retry_after_seconds: retryAfterSeconds,
        });
        return { content: [{ type: 'text' as const, text }] };
      }

      lastRefreshStartedAt = now;

      try {
        // Lazy import: avoids loading Playwright at MCP server startup
        const { crawlDocs } = await import('../scraper.js');
        const stats = await crawlDocs(max_depth, max_pages, resume);
        const text = JSON.stringify({ status: 'success', ...stats });
        return { content: [{ type: 'text' as const, text: text.slice(0, CHARACTER_LIMIT) }] };
      } catch (e: unknown) {
        const error = e instanceof Error ? e.message : String(e);
        const text = JSON.stringify({ status: 'error', error });
        return { content: [{ type: 'text' as const, text }] };
      }
    },
  );
}
