import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { closeDb, initDb, setCacheMeta, upsertDoc } from '../../src/db.js';
import { registerStatsTools } from '../../src/tools/stats.js';

// ---------------------------------------------------------------------------
// Mock server — captures registerTool handlers keyed by tool name
// ---------------------------------------------------------------------------

interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CapturedHandler = (args: Record<string, any>) => ToolResult | Promise<ToolResult>;

function buildMockServer(): { get: (name: string) => CapturedHandler; server: McpServer } {
  const registry = new Map<string, CapturedHandler>();
  const server = {
    registerTool: (name: string, _config: unknown, handler: CapturedHandler) => {
      registry.set(name, handler);
    },
  } as unknown as McpServer;
  return {
    get: (name: string): CapturedHandler => {
      const handler = registry.get(name);
      if (handler === undefined) throw new Error(`Tool '${name}' was not registered`);
      return handler;
    },
    server,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function daysAgo(n: number): string {
  const d = new Date(Date.now() - n * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

interface StatsResponse {
  total_docs: number;
  db_size_mb: number;
  sections: Array<{ section: string; count: number }>;
  last_crawled: string;
  days_since_crawl: number | null;
  data_freshness: string;
  is_stale: boolean;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('registerStatsTools', () => {
  let getStats: CapturedHandler;

  beforeEach(() => {
    initDb(':memory:');
    const { get, server } = buildMockServer();
    registerStatsTools(server);
    getStats = get('vtex_seo_get_stats');
  });

  afterEach(() => {
    closeDb();
  });

  describe('vtex_seo_get_stats', () => {
    it('returns zero docs and unknown freshness on empty DB', () => {
      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.total_docs).toBe(0);
      expect(parsed.last_crawled).toBe('never');
      expect(parsed.days_since_crawl).toBeNull();
      expect(parsed.data_freshness).toBe('unknown');
      expect(parsed.is_stale).toBe(true);
    });

    it('returns correct total_docs and sections after upsert', () => {
      upsertDoc(
        'https://developers.vtex.com/docs/guides/seo',
        '/docs/guides/seo',
        'developers',
        'SEO Guide',
        '# SEO Guide\n\nContent.',
        'hash-seo',
      );
      upsertDoc(
        'https://help.vtex.com/en/tutorial/seo',
        '/en/tutorial/seo',
        'help',
        'SEO Tutorial',
        '# SEO Tutorial\n\nContent.',
        'hash-tut',
      );

      setCacheMeta('last_crawled', daysAgo(1));

      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.total_docs).toBe(2);
      expect(parsed.sections.length).toBe(2);
      expect(parsed.sections.find((s) => s.section === 'developers')?.count).toBe(1);
      expect(parsed.sections.find((s) => s.section === 'help')?.count).toBe(1);
    });

    it('returns data_freshness=fresh when crawled recently', () => {
      setCacheMeta('last_crawled', daysAgo(1)); // 1 day ago, well within 7-day window
      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.data_freshness).toBe('fresh');
      expect(parsed.is_stale).toBe(false);
      expect(parsed.days_since_crawl).toBe(1);
    });

    it('returns data_freshness=aging when approaching max age', () => {
      setCacheMeta('last_crawled', daysAgo(5)); // 5 days, between 3.5 and 7
      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.data_freshness).toBe('aging');
      expect(parsed.is_stale).toBe(false);
    });

    it('returns data_freshness=stale when past max age', () => {
      setCacheMeta('last_crawled', daysAgo(8)); // past 7-day limit
      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.data_freshness).toBe('stale');
      expect(parsed.is_stale).toBe(true);
    });

    it('returns data_freshness=very_stale when very old', () => {
      setCacheMeta('last_crawled', daysAgo(20)); // past 14-day threshold
      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.data_freshness).toBe('very_stale');
      expect(parsed.is_stale).toBe(true);
    });

    it('returns data_freshness=unknown for invalid date', () => {
      setCacheMeta('last_crawled', 'not-a-date');
      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.data_freshness).toBe('unknown');
    });

    it('returns db_size_mb=0 for in-memory DB (no file)', () => {
      const result = getStats({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as StatsResponse;
      expect(parsed.db_size_mb).toBe(0);
    });

    it('response is valid JSON within CHARACTER_LIMIT', () => {
      const result = getStats({}) as ToolResult;
      const text = result.content[0]?.text ?? '';
      expect(text.length).toBeLessThanOrEqual(25_000);
      expect(() => { JSON.parse(text); }).not.toThrow();
    });
  });
});
