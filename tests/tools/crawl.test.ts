import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { closeDb, initDb } from '../../src/db.js';
import { registerCrawlTools, resetRefreshCooldown } from '../../src/tools/crawl.js';

// ---------------------------------------------------------------------------
// Mock scraper module (dynamic import in crawl.ts handler)
// ---------------------------------------------------------------------------

const mockCrawlDocs = vi.fn();

vi.mock('../../src/scraper.js', () => ({
  crawlDocs: mockCrawlDocs,
}));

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
// Tests
// ---------------------------------------------------------------------------

describe('registerCrawlTools', () => {
  let refreshCache: CapturedHandler;

  beforeEach(() => {
    initDb(':memory:');
    mockCrawlDocs.mockReset();
    resetRefreshCooldown();
    const { get, server } = buildMockServer();
    registerCrawlTools(server);
    refreshCache = get('vtex_seo_refresh_cache');
  });

  afterEach(() => {
    closeDb();
  });

  describe('vtex_seo_refresh_cache', () => {
    it('returns status=success with crawl stats on success', async () => {
      mockCrawlDocs.mockResolvedValue({ saved: 42, skipped: 5, errors: 0, durationMs: 8_000 });

      const result = await (refreshCache({ max_depth: 5, max_pages: 100, resume: false }) as Promise<ToolResult>);
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as {
        status: string;
        saved: number;
        skipped: number;
        errors: number;
        durationMs: number;
      };

      expect(parsed.status).toBe('success');
      expect(parsed.saved).toBe(42);
      expect(parsed.skipped).toBe(5);
      expect(parsed.errors).toBe(0);
      expect(parsed.durationMs).toBe(8_000);
    });

    it('returns status=error with message when crawlDocs throws', async () => {
      mockCrawlDocs.mockRejectedValue(new Error('Playwright browser launch failed'));

      const result = await (refreshCache({ max_depth: 5, max_pages: 100, resume: false }) as Promise<ToolResult>);
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { status: string; error: string };

      expect(parsed.status).toBe('error');
      expect(parsed.error).toContain('Playwright browser launch failed');
    });

    it('returns status=error for non-Error throws', async () => {
      mockCrawlDocs.mockRejectedValue('string error');

      const result = await (refreshCache({ max_depth: 5, max_pages: 100, resume: false }) as Promise<ToolResult>);
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { status: string; error: string };

      expect(parsed.status).toBe('error');
      expect(parsed.error).toBe('string error');
    });

    it('passes max_depth, max_pages, and resume to crawlDocs', async () => {
      mockCrawlDocs.mockResolvedValue({ saved: 0, skipped: 0, errors: 0, durationMs: 0 });

      await refreshCache({ max_depth: 3, max_pages: 50, resume: true });

      expect(mockCrawlDocs).toHaveBeenCalledOnce();
      expect(mockCrawlDocs).toHaveBeenCalledWith(3, 50, true);
    });

    it('response is valid JSON', async () => {
      mockCrawlDocs.mockResolvedValue({ saved: 1, skipped: 0, errors: 0, durationMs: 100 });

      const result = await (refreshCache({ max_depth: 5, max_pages: 100, resume: false }) as Promise<ToolResult>);
      const text = result.content[0]?.text ?? '';
      expect(() => { JSON.parse(text); }).not.toThrow();
    });

    it('response stays within CHARACTER_LIMIT', async () => {
      mockCrawlDocs.mockResolvedValue({ saved: 999, skipped: 100, errors: 0, durationMs: 60_000 });

      const result = await (refreshCache({ max_depth: 10, max_pages: 2_000, resume: false }) as Promise<ToolResult>);
      expect(result.content[0]?.text.length).toBeLessThanOrEqual(25_000);
    });

    describe('cooldown', () => {
      it('returns status=cooldown when called again within the cooldown window', async () => {
        mockCrawlDocs.mockResolvedValue({ saved: 1, skipped: 0, errors: 0, durationMs: 100 });

        // First call — succeeds and starts the cooldown timer
        await refreshCache({ max_depth: 5, max_pages: 100, resume: false });

        // Immediate second call — should be rejected by cooldown
        const result = await (refreshCache({ max_depth: 5, max_pages: 100, resume: false }) as Promise<ToolResult>);
        const parsed = JSON.parse(result.content[0]?.text ?? '{}') as {
          status: string;
          retry_after_seconds: number;
          message: string;
        };

        expect(parsed.status).toBe('cooldown');
        expect(parsed.retry_after_seconds).toBeGreaterThan(0);
        expect(parsed.message).toContain('wait');
        // crawlDocs must NOT have been called a second time
        expect(mockCrawlDocs).toHaveBeenCalledOnce();
      });

      it('does not block the first call', async () => {
        mockCrawlDocs.mockResolvedValue({ saved: 5, skipped: 0, errors: 0, durationMs: 200 });

        const result = await (refreshCache({ max_depth: 5, max_pages: 100, resume: false }) as Promise<ToolResult>);
        const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { status: string };

        expect(parsed.status).toBe('success');
        expect(mockCrawlDocs).toHaveBeenCalledOnce();
      });

      it('allows a call after cooldown period has elapsed', async () => {
        mockCrawlDocs.mockResolvedValue({ saved: 1, skipped: 0, errors: 0, durationMs: 50 });

        // Simulate a first call that happened before the cooldown window
        vi.useFakeTimers();
        await refreshCache({ max_depth: 5, max_pages: 100, resume: false });

        // Advance time past the cooldown window (30 min + 1 ms)
        vi.advanceTimersByTime(30 * 60 * 1_000 + 1);

        const result = await (refreshCache({ max_depth: 5, max_pages: 100, resume: false }) as Promise<ToolResult>);
        const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { status: string };

        expect(parsed.status).toBe('success');
        expect(mockCrawlDocs).toHaveBeenCalledTimes(2);

        vi.useRealTimers();
      });
    });
  });
});
