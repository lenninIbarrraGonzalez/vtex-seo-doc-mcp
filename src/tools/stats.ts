import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { CHARACTER_LIMIT, DEFAULT_MAX_AGE_DAYS } from '../constants.js';
import { isStale } from '../checker.js';
import { getStats } from '../db.js';

// ---------------------------------------------------------------------------
// Freshness label
// ---------------------------------------------------------------------------

type FreshnessLabel = 'fresh' | 'aging' | 'stale' | 'very_stale' | 'unknown';

function computeFreshness(lastCrawledAt: string | null, maxAgeDays: number): FreshnessLabel {
  if (lastCrawledAt === null) return 'unknown';
  const crawledAt = new Date(lastCrawledAt);
  if (isNaN(crawledAt.getTime())) return 'unknown';
  const daysSince = (Date.now() - crawledAt.getTime()) / (1000 * 60 * 60 * 24);
  if (daysSince < maxAgeDays * 0.5) return 'fresh';
  if (daysSince < maxAgeDays) return 'aging';
  if (daysSince < maxAgeDays * 2) return 'stale';
  return 'very_stale';
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerStatsTools(server: McpServer): void {
  server.registerTool(
    'vtex_seo_get_stats',
    {
      description: [
        'Return database statistics: total pages, size, section breakdown, last crawl date, and data freshness.',
        "Use this to check if the cache is up to date before searching.",
        "If 'data_freshness' is 'stale' or 'very_stale', run vtex_seo_refresh_cache to update the docs.",
      ].join(' '),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    () => {
      const stats = getStats();
      const daysSinceCrawl =
        stats.lastCrawledAt !== null
          ? Math.floor(
              (Date.now() - new Date(stats.lastCrawledAt).getTime()) / (1000 * 60 * 60 * 24),
            )
          : null;
      const freshness = computeFreshness(stats.lastCrawledAt, DEFAULT_MAX_AGE_DAYS);
      const stale = isStale(DEFAULT_MAX_AGE_DAYS);

      const text = JSON.stringify({
        total_docs: stats.totalDocs,
        db_size_mb: parseFloat((stats.dbSizeBytes / (1024 * 1024)).toFixed(2)),
        sections: stats.sections,
        last_crawled: stats.lastCrawledAt ?? 'never',
        days_since_crawl: daysSinceCrawl,
        data_freshness: freshness,
        is_stale: stale,
      });

      return { content: [{ type: 'text' as const, text: text.slice(0, CHARACTER_LIMIT) }] };
    },
  );
}
