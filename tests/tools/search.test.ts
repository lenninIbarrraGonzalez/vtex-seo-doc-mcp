import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { closeDb, initDb, upsertDoc } from '../../src/db.js';
import { registerSearchTools } from '../../src/tools/search.js';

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
// Seed helpers
// ---------------------------------------------------------------------------

function seedDocs(): void {
  upsertDoc(
    'https://developers.vtex.com/docs/guides/seo-canonical-url',
    '/docs/guides/seo-canonical-url',
    'developers',
    'Canonical URL Guide',
    '# Canonical URL Guide\n\nLearn how to configure canonical URLs in VTEX stores.',
    'hash-canonical',
  );
  upsertDoc(
    'https://help.vtex.com/en/tutorial/seo-meta-tags',
    '/en/tutorial/seo-meta-tags',
    'help',
    'SEO Meta Tags',
    '# SEO Meta Tags\n\nConfigure meta description and title tags in your store.',
    'hash-meta',
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('registerSearchTools', () => {
  let searchDocs: CapturedHandler;
  let searchBySection: CapturedHandler;

  beforeEach(() => {
    initDb(':memory:');
    const { get, server } = buildMockServer();
    registerSearchTools(server);
    searchDocs = get('vtex_seo_search_docs');
    searchBySection = get('vtex_seo_search_by_section');
  });

  afterEach(() => {
    closeDb();
  });

  // --------------------------------------------------------------------------
  // vtex_seo_search_docs
  // --------------------------------------------------------------------------

  describe('vtex_seo_search_docs', () => {
    it('returns markdown results for a matching query', () => {
      seedDocs();
      const result = searchDocs({ query: 'canonical', limit: 10, offset: 0, response_format: 'markdown' }) as ToolResult;
      expect(result.content[0]?.text).toMatch(/^# Search Results/);
      expect(result.content[0]?.text).toContain('Canonical URL Guide');
    });

    it('returns json results with correct shape', () => {
      seedDocs();
      const result = searchDocs({ query: 'canonical', limit: 10, offset: 0, response_format: 'json' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as {
        results: Array<{ title: string }>;
        count: number;
        has_more: boolean;
      };
      expect(parsed.results.length).toBeGreaterThan(0);
      expect(parsed.results[0]?.title).toBe('Canonical URL Guide');
      expect(parsed.count).toBe(1);
      expect(parsed.has_more).toBe(false);
    });

    it('shows empty-cache hint when DB has no docs', () => {
      const result = searchDocs({ query: 'canonical', limit: 10, offset: 0, response_format: 'markdown' }) as ToolResult;
      expect(result.content[0]?.text).toContain('cache is empty');
    });

    it('shows no-results hint (markdown) when query has no match', () => {
      seedDocs();
      const result = searchDocs({ query: 'nonexistent12345xyz', limit: 10, offset: 0, response_format: 'markdown' }) as ToolResult;
      expect(result.content[0]?.text).toContain('No Results');
    });

    it('shows no-results with empty array (json) when query has no match', () => {
      seedDocs();
      const result = searchDocs({ query: 'nonexistent12345xyz', limit: 10, offset: 0, response_format: 'json' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { results: unknown[]; has_more: boolean };
      expect(parsed.results).toHaveLength(0);
      expect(parsed.has_more).toBe(false);
    });

    it('paginates results correctly with offset', () => {
      for (let i = 0; i < 3; i++) {
        upsertDoc(
          `https://developers.vtex.com/seo-page-${i}`,
          `/seo-page-${i}`,
          'developers',
          `SEO Guide ${i}`,
          `# SEO Guide ${i}\n\nSearch engine optimization techniques for page ${i}.`,
          `hash-seo-${i}`,
        );
      }
      const p1 = searchDocs({ query: 'seo', limit: 2, offset: 0, response_format: 'json' }) as ToolResult;
      const p2 = searchDocs({ query: 'seo', limit: 2, offset: 2, response_format: 'json' }) as ToolResult;
      const r1 = JSON.parse(p1.content[0]?.text ?? '{}') as { results: unknown[]; has_more: boolean };
      const r2 = JSON.parse(p2.content[0]?.text ?? '{}') as { results: unknown[]; has_more: boolean };
      expect(r1.results).toHaveLength(2);
      expect(r1.has_more).toBe(true);
      expect(r2.results).toHaveLength(1);
      expect(r2.has_more).toBe(false);
    });

    it('truncates response to CHARACTER_LIMIT', () => {
      upsertDoc(
        'https://developers.vtex.com/long-page',
        '/long-page',
        'developers',
        'Long SEO Page',
        `# Long SEO Page\n\n${'seo content '.repeat(5_000)}`,
        'hash-long',
      );
      const result = searchDocs({ query: 'seo', limit: 10, offset: 0, response_format: 'markdown' }) as ToolResult;
      expect(result.content[0]?.text.length).toBeLessThanOrEqual(25_000);
    });
  });

  // --------------------------------------------------------------------------
  // vtex_seo_search_by_section
  // --------------------------------------------------------------------------

  describe('vtex_seo_search_by_section', () => {
    it('returns results in the correct section (markdown)', () => {
      seedDocs();
      const result = searchBySection({ section: 'developers', query: 'canonical', limit: 10, offset: 0, response_format: 'markdown' }) as ToolResult;
      expect(result.content[0]?.text).toContain('Canonical URL Guide');
    });

    it('does not return results from other sections', () => {
      seedDocs();
      // canonical is in developers, not in help
      const result = searchBySection({ section: 'help', query: 'canonical', limit: 10, offset: 0, response_format: 'json' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { results: unknown[] };
      expect(parsed.results).toHaveLength(0);
    });

    it('returns json results for help section', () => {
      seedDocs();
      const result = searchBySection({ section: 'help', query: 'meta', limit: 10, offset: 0, response_format: 'json' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { results: Array<{ title: string }> };
      expect(parsed.results.length).toBeGreaterThan(0);
      expect(parsed.results[0]?.title).toBe('SEO Meta Tags');
    });

    it('returns no-results when query has no match in section', () => {
      seedDocs();
      const result = searchBySection({ section: 'developers', query: 'nonexistent12345xyz', limit: 10, offset: 0, response_format: 'markdown' }) as ToolResult;
      expect(result.content[0]?.text).toContain('No Results');
    });

    it('paginates results correctly with offset', () => {
      for (let i = 0; i < 3; i++) {
        upsertDoc(
          `https://developers.vtex.com/dev-seo-${i}`,
          `/dev-seo-${i}`,
          'developers',
          `Developer SEO ${i}`,
          `# Developer SEO ${i}\n\nTechnical search engine optimization for developers page ${i}.`,
          `hash-dev-${i}`,
        );
      }
      const p1 = searchBySection({ section: 'developers', query: 'seo', limit: 2, offset: 0, response_format: 'json' }) as ToolResult;
      const r1 = JSON.parse(p1.content[0]?.text ?? '{}') as { results: unknown[]; has_more: boolean };
      expect(r1.results).toHaveLength(2);
      expect(r1.has_more).toBe(true);
    });

    it('returns no-results (json) when section has no docs', () => {
      const result = searchBySection({ section: 'help', query: 'seo', limit: 10, offset: 0, response_format: 'json' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { results: unknown[] };
      expect(parsed.results).toHaveLength(0);
    });
  });
});
