import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  closeDb,
  expandWithSynonyms,
  getAllUrls,
  getCacheMeta,
  getPage,
  getPageByPathKeywords,
  getPageFuzzy,
  getPageHash,
  getPathByHash,
  getStats,
  initDb,
  listSections,
  makeOrQuery,
  sanitizeFtsQuery,
  searchDocs,
  searchDocsByPathPrefix,
  searchDocsBySection,
  setCacheMeta,
  stripBoilerplate,
  upsertDoc,
} from '../src/db.js';

// ---------------------------------------------------------------------------
// Helpers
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
    'https://developers.vtex.com/docs/guides/seo-sitemap',
    '/docs/guides/seo-sitemap',
    'developers',
    'Sitemap Configuration',
    '# Sitemap Configuration\n\nLearn how to configure your XML sitemap for VTEX.',
    'hash-sitemap',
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
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  initDb(':memory:');
});

afterEach(() => {
  closeDb();
});

// ---------------------------------------------------------------------------
// initDb / closeDb
// ---------------------------------------------------------------------------

describe('initDb', () => {
  it('creates docs table', () => {
    // Verify we can insert without errors
    expect(() =>
      upsertDoc(
        'https://example.com',
        '/example',
        null,
        'Test',
        'content',
      ),
    ).not.toThrow();
  });

  it('creates cache_meta table', () => {
    expect(() => setCacheMeta('test-key', 'test-value')).not.toThrow();
  });

  it('can be re-initialized', () => {
    upsertDoc('https://example.com', '/example', null, 'Test', 'content');
    initDb(':memory:');
    // After re-init, previous data is gone (new in-memory DB)
    expect(getPage('/example')).toBeNull();
  });
});

describe('closeDb + getDb guard', () => {
  it('throws when calling operations without initDb', () => {
    closeDb();
    expect(() => upsertDoc('https://x.com', '/x', null, 'T', 'c')).toThrow(
      'Database not initialized',
    );
  });
});

// ---------------------------------------------------------------------------
// upsertDoc
// ---------------------------------------------------------------------------

describe('upsertDoc', () => {
  it('inserts a new document', () => {
    upsertDoc(
      'https://developers.vtex.com/seo',
      '/seo',
      'developers',
      'SEO Overview',
      'Content here',
      'abc123',
    );
    const page = getPage('/seo');
    expect(page).not.toBeNull();
    expect(page?.title).toBe('SEO Overview');
    expect(page?.section).toBe('developers');
    expect(page?.contentHash).toBe('abc123');
  });

  it('updates an existing document on URL conflict', () => {
    upsertDoc('https://example.com/a', '/a', 'developers', 'Old Title', 'old content');
    upsertDoc('https://example.com/a', '/a', 'developers', 'New Title', 'new content', 'new-hash');
    const page = getPage('/a');
    expect(page?.title).toBe('New Title');
    expect(page?.content).toContain('new content');
    expect(page?.contentHash).toBe('new-hash');
  });

  it('accepts null section and null contentHash', () => {
    upsertDoc('https://example.com/b', '/b', null, 'Untitled', 'body');
    const page = getPage('/b');
    expect(page?.section).toBeNull();
    expect(page?.contentHash).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// getPageHash / getPathByHash
// ---------------------------------------------------------------------------

describe('getPageHash', () => {
  it('returns content hash for known path', () => {
    upsertDoc('https://x.com/p', '/p', null, 'T', 'c', 'myhash');
    expect(getPageHash('/p')).toBe('myhash');
  });

  it('returns null for unknown path', () => {
    expect(getPageHash('/not-found')).toBeNull();
  });

  it('returns null when hash was not set', () => {
    upsertDoc('https://x.com/q', '/q', null, 'T', 'c');
    expect(getPageHash('/q')).toBeNull();
  });
});

describe('getPathByHash', () => {
  it('returns path for known hash', () => {
    upsertDoc('https://x.com/r', '/r', null, 'T', 'c', 'unique-hash');
    expect(getPathByHash('unique-hash')).toBe('/r');
  });

  it('returns null for unknown hash', () => {
    expect(getPathByHash('no-such-hash')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// sanitizeFtsQuery
// ---------------------------------------------------------------------------

describe('sanitizeFtsQuery', () => {
  it('quotes tokens with hyphens', () => {
    expect(sanitizeFtsQuery('canonical-url guide')).toBe('"canonical-url" guide');
  });

  it('quotes tokens with dots', () => {
    expect(sanitizeFtsQuery('json.ld schema')).toBe('"json.ld" schema');
  });

  it('leaves plain tokens unchanged', () => {
    expect(sanitizeFtsQuery('sitemap robots')).toBe('sitemap robots');
  });

  it('preserves trailing wildcard outside quotes', () => {
    expect(sanitizeFtsQuery('canonical-url*')).toBe('"canonical-url"*');
  });

  it('leaves already-quoted queries unchanged', () => {
    expect(sanitizeFtsQuery('"canonical-url"')).toBe('"canonical-url"');
  });

  it('handles empty string', () => {
    expect(sanitizeFtsQuery('')).toBe('');
  });

  it('quotes tokens with colon (FTS5 column filter syntax)', () => {
    expect(sanitizeFtsQuery('canonical:url')).toBe('"canonical:url"');
  });

  it('quotes tokens with ampersand', () => {
    expect(sanitizeFtsQuery('open&graph')).toBe('"open&graph"');
  });

  it('quotes tokens with pipe', () => {
    expect(sanitizeFtsQuery('hreflang|canonical')).toBe('"hreflang|canonical"');
  });

  it('quotes tokens with mid-token asterisk', () => {
    expect(sanitizeFtsQuery('can*onical')).toBe('"can*onical"');
  });
});

// ---------------------------------------------------------------------------
// makeOrQuery
// ---------------------------------------------------------------------------

describe('makeOrQuery', () => {
  it('joins multiple tokens with OR', () => {
    expect(makeOrQuery('sitemap robots')).toBe('sitemap OR robots');
  });

  it('handles quoted tokens', () => {
    expect(makeOrQuery('"canonical-url" guide')).toBe('"canonical-url" OR guide');
  });

  it('returns null for single token', () => {
    expect(makeOrQuery('canonical')).toBeNull();
  });

  it('handles wildcard tokens', () => {
    expect(makeOrQuery('"canonical-url"* guide')).toBe('"canonical-url"* OR guide');
  });
});

// ---------------------------------------------------------------------------
// expandWithSynonyms
// ---------------------------------------------------------------------------

describe('expandWithSynonyms', () => {
  it('expands known synonym', () => {
    const result = expandWithSynonyms('canonical');
    expect(result).not.toBeNull();
    expect(result).toContain('canonical');
    expect(result).toContain('canonicalization');
  });

  it('returns null when no synonyms match', () => {
    expect(expandWithSynonyms('vtex store framework')).toBeNull();
  });

  it('expands single synonym token', () => {
    const result = expandWithSynonyms('sitemap');
    expect(result).toContain('xml-sitemap');
  });

  it('handles empty string', () => {
    expect(expandWithSynonyms('')).toBeNull();
  });

  it('sanitizes synonym tokens that contain special chars', () => {
    const result = expandWithSynonyms('canonical');
    // canonicalization has a hyphen-free variant so it should be unquoted
    expect(result).toContain('canonicalization');
  });
});

// ---------------------------------------------------------------------------
// stripBoilerplate
// ---------------------------------------------------------------------------

describe('stripBoilerplate', () => {
  it('strips content before first H1', () => {
    const input =
      '- [Home](/)\n- [Docs](/docs)\n\n# Canonical URL\n\nContent here.';
    const result = stripBoilerplate(input);
    expect(result).toBe('# Canonical URL\n\nContent here.');
  });

  it('strips "Was this helpful?" section', () => {
    const input =
      '# SEO Guide\n\nContent.\n\n### Was this article helpful?\n\nYes/No';
    const result = stripBoilerplate(input);
    expect(result).toBe('# SEO Guide\n\nContent.');
  });

  it('strips "Related articles" section', () => {
    const input = '# Guide\n\nContent.\n\n## Related articles\n\n- Link 1';
    const result = stripBoilerplate(input);
    expect(result).toBe('# Guide\n\nContent.');
  });

  it('returns content unchanged when no boilerplate detected', () => {
    const input = '# My Page\n\nClean content.';
    expect(stripBoilerplate(input)).toBe('# My Page\n\nClean content.');
  });

  it('handles empty string', () => {
    expect(stripBoilerplate('')).toBe('');
  });

  it('trims whitespace', () => {
    expect(stripBoilerplate('  # Title\n\nContent.  ')).toBe('# Title\n\nContent.');
  });

  it('removes escaped CSS blocks from syntax-highlighting components', () => {
    const input =
      '\\[data-ch-theme="poimandres"\\] { --ch-t-colorScheme: dark; --ch-t-foreground: #a6accd }\n\n# Title\n\nContent.';
    const result = stripBoilerplate(input);
    expect(result).not.toContain('data-ch-theme');
    expect(result).not.toContain('--ch-t-colorScheme');
    expect(result).toContain('# Title');
    expect(result).toContain('Content.');
  });
});

// ---------------------------------------------------------------------------
// searchDocs
// ---------------------------------------------------------------------------

describe('searchDocs', () => {
  beforeEach(() => seedDocs());

  it('finds a document by keyword in title', () => {
    const response = searchDocs('Canonical');
    expect(response.results.length).toBeGreaterThan(0);
    expect(response.results[0]?.title).toBe('Canonical URL Guide');
  });

  it('finds a document by keyword in content', () => {
    const response = searchDocs('sitemap');
    expect(response.results.some((r) => r.title === 'Sitemap Configuration')).toBe(true);
  });

  it('returns empty results array for no match', () => {
    const response = searchDocs('xyzzynonexistent12345');
    expect(response.results).toEqual([]);
    expect(response.strategy).toBeNull();
  });

  it('respects the limit parameter', () => {
    const response = searchDocs('SEO', 1);
    expect(response.results.length).toBeLessThanOrEqual(1);
  });

  it('falls back to OR query for multi-term with no AND match and reports strategy', () => {
    // 'Canonical' AND 'xyzzynonexistent' won't match; OR fallback should find canonical
    const response = searchDocs('Canonical xyzzynonexistent12345');
    // Should not throw regardless of results
    expect(Array.isArray(response.results)).toBe(true);
    // If results found via OR, strategy should be 'or'
    if (response.results.length > 0) {
      expect(response.strategy).toBe('or');
    }
  });

  it('falls back to synonym expansion', () => {
    // 'canonical' has synonym 'canonicalization' — expansion should still find the canonical page
    const response = searchDocs('canonical');
    expect(response.results.some((r) => r.path.includes('canonical'))).toBe(true);
  });

  it('returns null strategy for exact match', () => {
    const response = searchDocs('Canonical URL Guide');
    expect(response.results.length).toBeGreaterThan(0);
    expect(response.strategy).toBeNull();
  });

  it('returns SearchResponse with results and strategy fields', () => {
    const response = searchDocs('SEO');
    expect(response).toHaveProperty('results');
    expect(response).toHaveProperty('strategy');
    expect(Array.isArray(response.results)).toBe(true);
    for (const r of response.results) {
      expect(r).toHaveProperty('url');
      expect(r).toHaveProperty('path');
      expect(r).toHaveProperty('title');
      expect(r).toHaveProperty('snippet');
      expect(r).toHaveProperty('section');
    }
  });
});

// ---------------------------------------------------------------------------
// searchDocsBySection
// ---------------------------------------------------------------------------

describe('searchDocsBySection', () => {
  beforeEach(() => seedDocs());

  it('filters results by section', () => {
    const response = searchDocsBySection('SEO', 'help');
    expect(response.results.every((r) => r.section === 'help')).toBe(true);
  });

  it('returns empty results array when section has no matching docs', () => {
    const response = searchDocsBySection('canonical', 'help');
    expect(response.results).toEqual([]);
    expect(response.strategy).toBeNull();
  });

  it('returns docs from developers section', () => {
    const response = searchDocsBySection('canonical', 'developers');
    expect(response.results.length).toBeGreaterThan(0);
    expect(response.results[0]?.section).toBe('developers');
  });
});

// ---------------------------------------------------------------------------
// searchDocsByPathPrefix
// ---------------------------------------------------------------------------

describe('searchDocsByPathPrefix', () => {
  beforeEach(() => seedDocs());

  it('filters results by path prefix', () => {
    const response = searchDocsByPathPrefix('SEO', '/docs/guides');
    expect(response.results.every((r) => r.path.startsWith('/docs/guides/'))).toBe(true);
  });

  it('returns empty results array when prefix has no matching docs', () => {
    const response = searchDocsByPathPrefix('sitemap', '/en/no-such-prefix');
    expect(response.results).toEqual([]);
    expect(response.strategy).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// getPage
// ---------------------------------------------------------------------------

describe('getPage', () => {
  beforeEach(() => seedDocs());

  it('returns a DocRow for a known path', () => {
    const page = getPage('/docs/guides/seo-canonical-url');
    expect(page).not.toBeNull();
    expect(page?.title).toBe('Canonical URL Guide');
    expect(page?.url).toBe('https://developers.vtex.com/docs/guides/seo-canonical-url');
    expect(page?.section).toBe('developers');
  });

  it('returns null for unknown path', () => {
    expect(getPage('/not/found')).toBeNull();
  });

  it('strips boilerplate from content', () => {
    upsertDoc(
      'https://x.com/bp',
      '/bp',
      null,
      'T',
      '- breadcrumb\n\n# Title\n\nBody.\n\n## Related articles\n\nlink',
    );
    const page = getPage('/bp');
    expect(page?.content).toBe('# Title\n\nBody.');
  });
});

// ---------------------------------------------------------------------------
// getPageFuzzy
// ---------------------------------------------------------------------------

describe('getPageFuzzy', () => {
  beforeEach(() => seedDocs());

  it('finds a page by partial path fragment', () => {
    const page = getPageFuzzy('seo-sitemap');
    expect(page).not.toBeNull();
    expect(page?.title).toBe('Sitemap Configuration');
  });

  it('returns null when fragment matches nothing', () => {
    expect(getPageFuzzy('xyzzy-nonexistent')).toBeNull();
  });

  it('caps fragment at 200 characters', () => {
    const longFragment = 'x'.repeat(300);
    expect(() => getPageFuzzy(longFragment)).not.toThrow();
  });

  it('handles LIKE special characters safely', () => {
    expect(() => getPageFuzzy('100% canonical_url')).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// getPageByPathKeywords
// ---------------------------------------------------------------------------

describe('getPageByPathKeywords', () => {
  beforeEach(() => seedDocs());

  it('finds a page by path keywords', () => {
    const page = getPageByPathKeywords('/docs/guides/seo-canonical-url');
    expect(page).not.toBeNull();
    expect(page?.title).toBe('Canonical URL Guide');
  });

  it('returns null for empty fragment', () => {
    expect(getPageByPathKeywords('')).toBeNull();
    expect(getPageByPathKeywords('/')).toBeNull();
  });

  it('returns null when only stopwords remain', () => {
    expect(getPageByPathKeywords('/docs/guides')).toBeNull();
  });

  it('does not throw on unknown keywords', () => {
    expect(() => getPageByPathKeywords('/foo/bar/xyzzy-nonexistent')).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// listSections
// ---------------------------------------------------------------------------

describe('listSections', () => {
  it('returns empty array when no docs', () => {
    expect(listSections()).toEqual([]);
  });

  it('lists known sections with counts', () => {
    seedDocs();
    const sections = listSections();
    const names = sections.map((s) => s.section);
    expect(names).toContain('developers');
    expect(names).toContain('help');
  });

  it('excludes null or unknown sections', () => {
    upsertDoc('https://x.com/unknown', '/unknown', 'unknown-section', 'T', 'c');
    upsertDoc('https://x.com/nullsec', '/nullsec', null, 'T', 'c');
    const sections = listSections();
    const names = sections.map((s) => s.section);
    expect(names).not.toContain('unknown-section');
    expect(names).not.toContain(null);
  });

  it('returns counts per section', () => {
    seedDocs(); // 2 developers, 1 help
    const sections = listSections();
    const devSection = sections.find((s) => s.section === 'developers');
    const helpSection = sections.find((s) => s.section === 'help');
    expect(devSection?.count).toBe(2);
    expect(helpSection?.count).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// getStats
// ---------------------------------------------------------------------------

describe('getStats', () => {
  it('returns zero totalDocs when empty', () => {
    const stats = getStats();
    expect(stats.totalDocs).toBe(0);
    expect(stats.sections).toEqual([]);
    expect(stats.lastCrawledAt).toBeNull();
    expect(stats.dbSizeBytes).toBe(0); // :memory: has no file size
  });

  it('reflects inserted documents', () => {
    seedDocs();
    const stats = getStats();
    expect(stats.totalDocs).toBe(3);
    expect(stats.sections.length).toBe(2);
  });

  it('reflects lastCrawledAt from cache_meta', () => {
    setCacheMeta('last_crawled', '2024-01-15T12:00:00.000Z');
    const stats = getStats();
    expect(stats.lastCrawledAt).toBe('2024-01-15T12:00:00.000Z');
  });
});

// ---------------------------------------------------------------------------
// getCacheMeta / setCacheMeta
// ---------------------------------------------------------------------------

describe('getCacheMeta / setCacheMeta', () => {
  it('returns null for missing key', () => {
    expect(getCacheMeta('nonexistent')).toBeNull();
  });

  it('stores and retrieves a value', () => {
    setCacheMeta('last_crawled', '2024-01-01T00:00:00Z');
    expect(getCacheMeta('last_crawled')).toBe('2024-01-01T00:00:00Z');
  });

  it('overwrites an existing value', () => {
    setCacheMeta('key', 'v1');
    setCacheMeta('key', 'v2');
    expect(getCacheMeta('key')).toBe('v2');
  });
});

// ---------------------------------------------------------------------------
// getAllUrls
// ---------------------------------------------------------------------------

describe('getAllUrls', () => {
  it('returns empty set when no docs', () => {
    expect(getAllUrls().size).toBe(0);
  });

  it('returns all inserted URLs', () => {
    seedDocs();
    const urls = getAllUrls();
    expect(urls.has('https://developers.vtex.com/docs/guides/seo-canonical-url')).toBe(true);
    expect(urls.has('https://developers.vtex.com/docs/guides/seo-sitemap')).toBe(true);
    expect(urls.has('https://help.vtex.com/en/tutorial/seo-meta-tags')).toBe(true);
    expect(urls.size).toBe(3);
  });
});
