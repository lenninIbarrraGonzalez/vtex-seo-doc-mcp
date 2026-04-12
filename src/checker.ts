import {
  DEFAULT_CHECK_INTERVAL_HOURS,
  DEFAULT_MAX_AGE_DAYS,
  DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_PAGES,
} from './constants.js';
import { getCacheMeta } from './db.js';
import type { CrawlStats } from './types.js';

// ---------------------------------------------------------------------------
// Staleness check
// ---------------------------------------------------------------------------

/**
 * Return true if the cache is older than `maxAgeDays`, or if it was never crawled.
 */
export function isStale(maxAgeDays: number = DEFAULT_MAX_AGE_DAYS): boolean {
  const lastCrawled = getCacheMeta('last_crawled');

  if (lastCrawled === null) {
    return true;
  }

  const crawledAt = new Date(lastCrawled);
  if (isNaN(crawledAt.getTime())) {
    return true;
  }

  const daysSince = (Date.now() - crawledAt.getTime()) / (1000 * 60 * 60 * 24);
  return daysSince >= maxAgeDays;
}

// ---------------------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------------------

export interface RefreshResult extends CrawlStats {
  status: 'success' | 'error';
  error?: string;
}

/**
 * Run the crawler and return the result. Never throws — errors are captured
 * in the returned object so the daemon can keep running.
 */
export async function runRefresh(
  maxDepth: number = DEFAULT_MAX_DEPTH,
  maxPages: number = DEFAULT_MAX_PAGES,
): Promise<RefreshResult> {
  try {
    const { crawlDocs } = await import('./scraper.js');
    const stats = await crawlDocs(maxDepth, maxPages);
    return { ...stats, status: 'success' };
  } catch (e: unknown) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`[checker] runRefresh failed: ${error}`);
    return { saved: 0, skipped: 0, errors: 0, durationMs: 0, status: 'error', error };
  }
}

// ---------------------------------------------------------------------------
// Auto-refresh daemon
// ---------------------------------------------------------------------------

/**
 * Start a background interval that checks freshness every `checkIntervalHours`
 * and triggers a crawl when the cache is stale.
 *
 * Returns the interval handle so the caller can clear it if needed.
 */
export function startAutoRefreshDaemon(
  checkIntervalHours: number = DEFAULT_CHECK_INTERVAL_HOURS,
  maxAgeDays: number = DEFAULT_MAX_AGE_DAYS,
  maxDepth: number = DEFAULT_MAX_DEPTH,
  maxPages: number = DEFAULT_MAX_PAGES,
): ReturnType<typeof setInterval> {
  let isRefreshing = false;

  const check = (): void => {
    if (isRefreshing || !isStale(maxAgeDays)) return;
    console.error('[checker] Cache is stale — triggering refresh');
    isRefreshing = true;
    void runRefresh(maxDepth, maxPages).then((result) => {
      isRefreshing = false;
      if (result.status === 'success') {
        console.error(
          `[checker] Refresh complete — saved=${result.saved} skipped=${result.skipped}`,
        );
      }
    });
  };

  // Run once immediately, then on each interval
  check();

  return setInterval(check, checkIntervalHours * 60 * 60 * 1000);
}
