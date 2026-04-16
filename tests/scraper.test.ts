import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, initDb } from '../src/db.js';
import {
  cleanContent,
  contentHash,
  extractContent,
  extractTitle,
  htmlToMarkdown,
  matchesUrlPatterns,
  normalizeUrl,
  urlToPath,
  urlToSection,
} from '../src/scraper.js';

// ---------------------------------------------------------------------------
// DB setup for cleanContent (which calls stripBoilerplate from db.ts)
// cleanContent is a pure function but imports stripBoilerplate — no DB needed.
// We initialize DB in tests that call upsertDoc-dependent paths.
// ---------------------------------------------------------------------------

beforeEach(() => {
  initDb(':memory:');
});

afterEach(() => {
  closeDb();
});

// ---------------------------------------------------------------------------
// contentHash
// ---------------------------------------------------------------------------

describe('contentHash', () => {
  it('returns a 16-character hex string', () => {
    const hash = contentHash('hello world');
    expect(hash).toHaveLength(16);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('is deterministic — same input produces same hash', () => {
    const input = '# SEO Guide\n\nContent about canonical URLs.';
    expect(contentHash(input)).toBe(contentHash(input));
  });

  it('produces different hashes for different inputs', () => {
    expect(contentHash('content A')).not.toBe(contentHash('content B'));
  });

  it('handles empty string', () => {
    const hash = contentHash('');
    expect(hash).toHaveLength(16);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });
});

// ---------------------------------------------------------------------------
// urlToPath
// ---------------------------------------------------------------------------

describe('urlToPath', () => {
  it('extracts pathname from a full URL', () => {
    expect(urlToPath('https://developers.vtex.com/docs/guides/seo')).toBe('/docs/guides/seo');
  });

  it('strips query string and fragment', () => {
    expect(urlToPath('https://help.vtex.com/en/tutorial/seo?lang=en#anchor')).toBe(
      '/en/tutorial/seo',
    );
  });

  it('handles root path', () => {
    expect(urlToPath('https://developers.vtex.com/')).toBe('/');
  });

  it('returns the raw string for invalid URLs', () => {
    expect(urlToPath('not-a-url')).toBe('not-a-url');
  });
});

// ---------------------------------------------------------------------------
// urlToSection
// ---------------------------------------------------------------------------

describe('urlToSection', () => {
  it('returns "developers" for developers.vtex.com URLs', () => {
    expect(urlToSection('https://developers.vtex.com/docs/guides/seo')).toBe('developers');
  });

  it('returns "help" for help.vtex.com URLs', () => {
    expect(urlToSection('https://help.vtex.com/en/tutorial/seo-overview')).toBe('help');
  });

  it('returns null for unknown domains', () => {
    expect(urlToSection('https://vtex.com/blog/seo')).toBeNull();
  });

  it('returns null for invalid URLs', () => {
    expect(urlToSection('not-a-url')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// extractTitle
// ---------------------------------------------------------------------------

describe('extractTitle', () => {
  it('extracts the first H1 element from HTML', () => {
    const html = '<html><body><h1>Canonical URL</h1><p>Some content here.</p></body></html>';
    expect(extractTitle(html)).toBe('Canonical URL');
  });

  it('ignores H2 and H3 and returns the H1 text', () => {
    const html = '<html><body><h2>Not a title</h2><h3>Also not</h3><h1>Real Title</h1><p>Content</p></body></html>';
    expect(extractTitle(html)).toBe('Real Title');
  });

  it('falls back to og:title when no H1 is present', () => {
    const html = '<html><head><meta property="og:title" content="OG Title"></head><body><h2>Only an H2</h2></body></html>';
    expect(extractTitle(html)).toBe('OG Title');
  });

  it('falls back to <title> first segment when no H1 or og:title', () => {
    const html = '<html><head><title>Page Title | VTEX</title></head><body><p>Content</p></body></html>';
    expect(extractTitle(html)).toBe('Page Title');
  });

  it('trims surrounding whitespace from the title', () => {
    const html = '<html><body><h1>  Spaced Title  </h1></body></html>';
    expect(extractTitle(html)).toBe('Spaced Title');
  });

  it('returns empty string when no title can be found', () => {
    expect(extractTitle('<html><body><p>No title here</p></body></html>')).toBe('');
  });

  it('handles empty input', () => {
    expect(extractTitle('')).toBe('');
  });
});

// ---------------------------------------------------------------------------
// cleanContent
// ---------------------------------------------------------------------------

describe('cleanContent', () => {
  it('collapses 3+ consecutive newlines to 2', () => {
    const input = 'Paragraph one.\n\n\n\nParagraph two.';
    const result = cleanContent(input);
    expect(result).not.toMatch(/\n{3,}/);
    expect(result).toContain('Paragraph one.');
    expect(result).toContain('Paragraph two.');
  });

  it('strips breadcrumb content before the first H1', () => {
    const input = 'Home > SEO > Canonical\n\n# Canonical URL\n\nContent about canonical.';
    const result = cleanContent(input);
    expect(result).not.toContain('Home > SEO');
    expect(result).toContain('# Canonical URL');
  });

  it('strips VTEX footer sections', () => {
    const input = '# Title\n\nMain content.\n\n## Was this helpful?\n\nYes / No';
    const result = cleanContent(input);
    expect(result).not.toContain('Was this helpful?');
    expect(result).toContain('# Title');
    expect(result).toContain('Main content.');
  });

  it('preserves content with no breadcrumbs or footer', () => {
    const input = '# SEO Guide\n\nThis is the content.\n\n## Section\n\nMore content.';
    const result = cleanContent(input);
    expect(result).toContain('# SEO Guide');
    expect(result).toContain('## Section');
    expect(result).toContain('More content.');
  });
});

// ---------------------------------------------------------------------------
// htmlToMarkdown
// ---------------------------------------------------------------------------

describe('htmlToMarkdown', () => {
  it('converts a simple H1 tag', () => {
    const result = htmlToMarkdown('<h1>SEO Guide</h1>');
    expect(result.trim()).toBe('# SEO Guide');
  });

  it('converts paragraphs', () => {
    const result = htmlToMarkdown('<p>First paragraph.</p><p>Second paragraph.</p>');
    expect(result).toContain('First paragraph.');
    expect(result).toContain('Second paragraph.');
  });

  it('converts inline code', () => {
    const result = htmlToMarkdown('<p>Use the <code>canonical</code> tag.</p>');
    expect(result).toContain('`canonical`');
  });

  it('converts a link', () => {
    const result = htmlToMarkdown('<a href="https://vtex.com">VTEX</a>');
    expect(result).toContain('[VTEX](https://vtex.com)');
  });

  it('converts a fenced code block', () => {
    const result = htmlToMarkdown('<pre><code>const x = 1;</code></pre>');
    expect(result).toContain('```');
    expect(result).toContain('const x = 1;');
  });

  it('handles empty input gracefully', () => {
    const result = htmlToMarkdown('');
    expect(result).toBe('');
  });
});

// ---------------------------------------------------------------------------
// extractContent
// ---------------------------------------------------------------------------

describe('extractContent', () => {
  it('extracts content from a <main> element and converts to Markdown', () => {
    const html = `
      <html><body>
        <nav>Nav stuff</nav>
        <main><h1>SEO Guide</h1><p>Content here.</p></main>
        <footer>Footer stuff</footer>
      </body></html>
    `;
    const result = extractContent(html);
    expect(result).toContain('# SEO Guide');
    expect(result).toContain('Content here.');
    expect(result).not.toContain('Nav stuff');
    expect(result).not.toContain('Footer stuff');
  });

  it('extracts content from an <article> element', () => {
    const html = `
      <html><body>
        <article><h1>Article Title</h1><p>Article body.</p></article>
      </body></html>
    `;
    const result = extractContent(html);
    expect(result).toContain('# Article Title');
    expect(result).toContain('Article body.');
  });

  it('returns empty string when no matching selector is found', () => {
    const html = '<html><body><div>No main or article here.</div></body></html>';
    const result = extractContent(html);
    expect(result).toBe('');
  });

  it('returns empty string for empty HTML', () => {
    expect(extractContent('')).toBe('');
  });

  it('removes <style> tags before conversion to prevent CSS bleeding', () => {
    const html = `
      <html><body>
        <main>
          <style>.foo { color: red; }</style>
          <h1>SEO Guide</h1>
          <p>Content here.</p>
        </main>
      </body></html>
    `;
    const result = extractContent(html);
    expect(result).not.toContain('.foo');
    expect(result).not.toContain('color: red');
    expect(result).toContain('SEO Guide');
  });

  it('removes <script> tags before conversion', () => {
    const html = `
      <html><body>
        <main>
          <script>var x = 1;</script>
          <p>Clean content.</p>
        </main>
      </body></html>
    `;
    const result = extractContent(html);
    expect(result).not.toContain('var x');
    expect(result).toContain('Clean content.');
  });
});

// ---------------------------------------------------------------------------
// matchesUrlPatterns
// ---------------------------------------------------------------------------

describe('matchesUrlPatterns', () => {
  const patterns = [
    '*developers.vtex.com/docs/guides/seo*',
    '*help.vtex.com/en/tutorial/seo*',
  ];

  it('matches a URL within the developers section', () => {
    expect(
      matchesUrlPatterns('https://developers.vtex.com/docs/guides/seo-canonical', patterns),
    ).toBe(true);
  });

  it('matches a URL within the help section', () => {
    expect(
      matchesUrlPatterns('https://help.vtex.com/en/tutorial/seo-overview', patterns),
    ).toBe(true);
  });

  it('rejects a URL outside the allowed patterns', () => {
    expect(matchesUrlPatterns('https://vtex.com/blog/seo', patterns)).toBe(false);
  });

  it('rejects a URL from a different domain', () => {
    expect(matchesUrlPatterns('https://google.com/seo', patterns)).toBe(false);
  });

  it('returns false for an empty pattern list', () => {
    expect(matchesUrlPatterns('https://developers.vtex.com/docs/guides/seo', [])).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(
      matchesUrlPatterns('https://DEVELOPERS.vtex.com/docs/guides/SEO-canonical', patterns),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// normalizeUrl
// ---------------------------------------------------------------------------

describe('normalizeUrl', () => {
  it('strips URL fragment', () => {
    expect(normalizeUrl('https://developers.vtex.com/docs/seo#anchor')).toBe(
      'https://developers.vtex.com/docs/seo',
    );
  });

  it('strips query string', () => {
    expect(normalizeUrl('https://help.vtex.com/en/tutorial/seo?lang=pt')).toBe(
      'https://help.vtex.com/en/tutorial/seo',
    );
  });

  it('strips both query string and fragment', () => {
    expect(normalizeUrl('https://developers.vtex.com/docs/seo?v=2#section')).toBe(
      'https://developers.vtex.com/docs/seo',
    );
  });

  it('leaves a clean URL unchanged', () => {
    expect(normalizeUrl('https://developers.vtex.com/docs/guides/seo')).toBe(
      'https://developers.vtex.com/docs/guides/seo',
    );
  });

  it('handles an invalid URL by stripping the fragment with string split', () => {
    const result = normalizeUrl('not-a-url#fragment');
    expect(result).toBe('not-a-url');
  });

  it('handles an invalid URL with both query string and fragment', () => {
    const result = normalizeUrl('not-a-url?query=value#hash');
    expect(result).toBe('not-a-url');
  });
});
