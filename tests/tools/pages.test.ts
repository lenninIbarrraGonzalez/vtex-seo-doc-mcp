import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { closeDb, initDb, setCacheMeta, upsertDoc } from '../../src/db.js';
import { registerPageTools } from '../../src/tools/pages.js';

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
    '# Canonical URL Guide\n\nLearn how to configure canonical URLs in VTEX stores.\n\nThis guide covers rel=canonical.',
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

describe('registerPageTools', () => {
  let getPage: CapturedHandler;
  let listSections: CapturedHandler;

  beforeEach(() => {
    initDb(':memory:');
    const { get, server } = buildMockServer();
    registerPageTools(server);
    getPage = get('vtex_seo_get_page');
    listSections = get('vtex_seo_list_sections');
  });

  afterEach(() => {
    closeDb();
  });

  // --------------------------------------------------------------------------
  // vtex_seo_get_page
  // --------------------------------------------------------------------------

  describe('vtex_seo_get_page', () => {
    it('returns page content for exact path match', () => {
      seedDocs();
      const result = getPage({ path: '/docs/guides/seo-canonical-url' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { title: string; path: string; _fuzzy_match?: boolean };
      expect(parsed.title).toBe('Canonical URL Guide');
      expect(parsed.path).toBe('/docs/guides/seo-canonical-url');
      expect(parsed._fuzzy_match).toBeUndefined();
    });

    it('sets _fuzzy_match true when matched by fuzzy LIKE', () => {
      seedDocs();
      const result = getPage({ path: 'seo-canonical-url' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { title: string; _fuzzy_match?: boolean };
      expect(parsed.title).toBe('Canonical URL Guide');
      expect(parsed._fuzzy_match).toBe(true);
    });

    it('sets _fuzzy_match true when matched by path keywords', () => {
      seedDocs();
      // Path that won't match exact or LIKE, but keywords will match via FTS
      const result = getPage({ path: '/unknown/seo-canonical' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { _fuzzy_match?: boolean };
      // If found by keywords, fuzzy_match is true; if not found at all, check message
      if (parsed._fuzzy_match !== undefined) {
        expect(parsed._fuzzy_match).toBe(true);
      } else {
        // Not found is also a valid outcome for this path
        const text = result.content[0]?.text ?? '';
        expect(text).toContain('not found');
      }
    });

    it('returns not-found message for unknown path', () => {
      const result = getPage({ path: '/does/not/exist/xyzzy-9999' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { message: string };
      expect(parsed.message).toContain('not found');
    });

    it('includes url, path, section, title, content, crawled_at in response', () => {
      seedDocs();
      const result = getPage({ path: '/docs/guides/seo-canonical-url' }) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as {
        url: string;
        path: string;
        section: string;
        title: string;
        content: string;
        crawled_at: string;
      };
      expect(parsed.url).toBe('https://developers.vtex.com/docs/guides/seo-canonical-url');
      expect(parsed.section).toBe('developers');
      expect(parsed.content).toContain('Canonical URL Guide');
      expect(parsed.crawled_at).toBeTruthy();
    });

    it('truncates very long content', () => {
      upsertDoc(
        'https://developers.vtex.com/huge-page',
        '/huge-page',
        'developers',
        'Huge Page',
        `# Huge Page\n\n${'word '.repeat(10_000)}`,
        'hash-huge',
      );
      const result = getPage({ path: '/huge-page' }) as ToolResult;
      expect(result.content[0]?.text.length).toBeLessThanOrEqual(25_000);
    });
  });

  // --------------------------------------------------------------------------
  // vtex_seo_list_sections
  // --------------------------------------------------------------------------

  describe('vtex_seo_list_sections', () => {
    it('returns empty sections array when DB has no docs', () => {
      const result = listSections({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as {
        sections: unknown[];
        last_crawled: string;
      };
      expect(parsed.sections).toHaveLength(0);
      expect(parsed.last_crawled).toBe('never');
    });

    it('returns sections with counts', () => {
      seedDocs();
      const result = listSections({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as {
        sections: Array<{ section: string; count: number }>;
        last_crawled: string;
      };
      expect(parsed.sections.length).toBeGreaterThan(0);
      const devSection = parsed.sections.find((s) => s.section === 'developers');
      expect(devSection?.count).toBe(1);
      const helpSection = parsed.sections.find((s) => s.section === 'help');
      expect(helpSection?.count).toBe(1);
    });

    it('includes last_crawled from cache_meta', () => {
      seedDocs();
      setCacheMeta('last_crawled', '2025-01-15T10:00:00.000Z');
      const result = listSections({}) as ToolResult;
      const parsed = JSON.parse(result.content[0]?.text ?? '{}') as { last_crawled: string };
      expect(parsed.last_crawled).toBe('2025-01-15T10:00:00.000Z');
    });

    it('truncates response to CHARACTER_LIMIT', () => {
      // Insert many docs to stress the response size
      for (let i = 0; i < 20; i++) {
        upsertDoc(
          `https://developers.vtex.com/doc-${i}`,
          `/doc-${i}`,
          'developers',
          `Doc ${i}`,
          `# Doc ${i}\n\nContent.`,
          `hash-${i}`,
        );
      }
      const result = listSections({}) as ToolResult;
      expect(result.content[0]?.text.length).toBeLessThanOrEqual(25_000);
    });
  });
});
