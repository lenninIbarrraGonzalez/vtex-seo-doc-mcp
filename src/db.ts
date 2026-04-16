import fs from 'node:fs';
import nodePath from 'node:path';

import Database from 'better-sqlite3';

import { DB_PATH, SECTIONS } from './constants.js';
import type { DocRow, SearchResponse, SearchResult, SectionRow, StatsResult } from './types.js';

// ---------------------------------------------------------------------------
// Internal DB row shapes (snake_case from SQLite columns)
// ---------------------------------------------------------------------------

interface RawDocRow {
  id: number;
  url: string;
  path: string;
  section: string | null;
  title: string;
  content: string;
  content_hash: string | null;
  crawled_at: string;
}

interface RawSearchRow {
  url: string;
  path: string;
  section: string | null;
  title: string;
  snippet: string;
}

interface RawSectionRow {
  section: string | null;
  count: number;
}

// ---------------------------------------------------------------------------
// Module-level singleton
// ---------------------------------------------------------------------------

let _db: Database.Database | null = null;
let _currentDbPath: string | null = null;

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

/**
 * Initialize (or re-initialize) the SQLite database.
 * Pass ':memory:' for an in-memory database (useful in tests).
 */
export function initDb(dbPath: string = DB_PATH): void {
  closeDb();
  if (dbPath !== ':memory:') {
    const dir = nodePath.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }
  _currentDbPath = dbPath;
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('cache_size = -65536');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 30000');
  _db = db;
  _createSchema(db);
}

/** Close the connection and reset the singleton. */
export function closeDb(): void {
  _db?.close();
  _db = null;
  _currentDbPath = null;
}

function getDb(): Database.Database {
  if (_db === null) {
    throw new Error('Database not initialized — call initDb() first.');
  }
  return _db;
}

function _createSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS docs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      url           TEXT UNIQUE NOT NULL,
      path          TEXT NOT NULL,
      section       TEXT,
      title         TEXT,
      content       TEXT,
      content_hash  TEXT,
      crawled_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts
    USING fts5(
      title,
      content,
      content='docs',
      content_rowid='id',
      tokenize="unicode61 tokenchars '.-_'",
      prefix='2 3 4'
    );

    CREATE TRIGGER IF NOT EXISTS docs_ai AFTER INSERT ON docs BEGIN
      INSERT INTO docs_fts(rowid, title, content)
      VALUES (new.id, new.title, new.content);
    END;

    CREATE TRIGGER IF NOT EXISTS docs_ad AFTER DELETE ON docs BEGIN
      INSERT INTO docs_fts(docs_fts, rowid, title, content)
      VALUES ('delete', old.id, old.title, old.content);
    END;

    CREATE TRIGGER IF NOT EXISTS docs_au AFTER UPDATE ON docs BEGIN
      INSERT INTO docs_fts(docs_fts, rowid, title, content)
      VALUES ('delete', old.id, old.title, old.content);
      INSERT INTO docs_fts(rowid, title, content)
      VALUES (new.id, new.title, new.content);
    END;

    CREATE TABLE IF NOT EXISTS cache_meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_docs_path         ON docs(path);
    CREATE INDEX IF NOT EXISTS idx_docs_section      ON docs(section);
    CREATE INDEX IF NOT EXISTS idx_docs_content_hash ON docs(content_hash);
  `);
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

function toDocRow(raw: RawDocRow): DocRow {
  return {
    id: raw.id,
    url: raw.url,
    path: raw.path,
    section: raw.section,
    title: raw.title,
    content: raw.content,
    contentHash: raw.content_hash,
    crawledAt: raw.crawled_at,
  };
}

function toSearchResult(raw: RawSearchRow): SearchResult {
  return {
    url: raw.url,
    path: raw.path,
    section: raw.section,
    title: raw.title,
    snippet: raw.snippet,
  };
}

// ---------------------------------------------------------------------------
// Write operations
// ---------------------------------------------------------------------------

export function upsertDoc(
  url: string,
  docPath: string,
  section: string | null,
  title: string,
  content: string,
  contentHash: string | null = null,
): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO docs (url, path, section, title, content, content_hash, crawled_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET
      path         = excluded.path,
      section      = excluded.section,
      title        = excluded.title,
      content      = excluded.content,
      content_hash = excluded.content_hash,
      crawled_at   = excluded.crawled_at
  `).run(url, docPath, section, title, content, contentHash, now);
}

// ---------------------------------------------------------------------------
// Hash helpers (deduplication during crawl)
// ---------------------------------------------------------------------------

export function getPageHash(docPath: string): string | null {
  const db = getDb();
  const row = db.prepare(
    'SELECT content_hash FROM docs WHERE path = ?',
  ).get(docPath) as { content_hash: string | null } | undefined;
  return row?.content_hash ?? null;
}

export function getPathByHash(contentHash: string): string | null {
  const db = getDb();
  const row = db.prepare(
    'SELECT path FROM docs WHERE content_hash = ? LIMIT 1',
  ).get(contentHash) as { path: string } | undefined;
  return row?.path ?? null;
}

// ---------------------------------------------------------------------------
// FTS5 query helpers
// ---------------------------------------------------------------------------

const FTS_SPECIAL_CHARS = new Set(['.', '-', '/', '(', ')', '*', '&', '|', ':']);

/**
 * Quote individual tokens that contain FTS5 special characters.
 * Already-quoted queries (starting with '"') are returned unchanged.
 *
 * Examples:
 *   'canonical-url guide'  -> '"canonical-url" guide'
 *   'json-ld schema'       -> '"json-ld" schema'
 *   '"canonical-url"'      -> '"canonical-url"'  (already quoted)
 */
export function sanitizeFtsQuery(query: string): string {
  if (query.startsWith('"')) return query;
  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return query;
  return tokens
    .map((token) => {
      const hasTrailingStar = token.endsWith('*');
      const base = hasTrailingStar ? token.slice(0, -1) : token;
      const needsQuoting = [...base].some((c) => FTS_SPECIAL_CHARS.has(c));
      if (!needsQuoting) return token;
      const escaped = base.replace(/"/g, '""');
      return `"${escaped}"${hasTrailingStar ? '*' : ''}`;
    })
    .join(' ');
}

/**
 * Return an OR-based fallback query for multi-token queries.
 * Returns null for single-token queries (no fallback needed).
 *
 * Examples:
 *   '"canonical-url" guide'  -> '"canonical-url" OR guide'
 *   'sitemap robots'         -> 'sitemap OR robots'
 *   '"canonical-url"'        -> null
 */
export function makeOrQuery(sanitized: string): string | null {
  const tokens = [...sanitized.matchAll(/"[^"]*"\*?|\S+/g)].map((m) => m[0]);
  if (tokens.length <= 1) return null;
  return tokens.join(' OR ');
}

/** VTEX SEO–relevant synonym map. */
const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  canonical: ['canonicalization', 'duplicate-content'],
  sitemap: ['xml-sitemap', 'sitemap-xml'],
  robots: ['robots-txt', 'crawl-budget', 'crawlability'],
  redirect: ['redirection', '301-redirect'],
  meta: ['meta-tags', 'meta-description', 'title-tag'],
  performance: ['page-speed', 'core-web-vitals', 'lcp'],
  schema: ['structured-data', 'json-ld', 'rich-results'],
  image: ['image-optimization', 'alt-text'],
  link: ['internal-links', 'anchor-text'],
  url: ['url-structure', 'friendly-url', 'slug'],
  hreflang: ['alternate', 'alternates', 'international-seo', 'multilingual'],
  indexing: ['crawling', 'noindex', 'crawl-budget'],
  speed: ['performance', 'page-speed', 'cwv'],
  mobile: ['responsive', 'mobile-friendly'],
};

/**
 * Return a synonym-expanded OR query, or null if no synonyms apply.
 * The result is already FTS5-safe (tokens are individually sanitized).
 */
export function expandWithSynonyms(query: string): string | null {
  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  let foundSynonym = false;
  const expanded = tokens.map((token) => {
    const synonyms = SYNONYMS[token.toLowerCase()];
    if (synonyms === undefined || synonyms.length === 0) {
      return sanitizeFtsQuery(token);
    }
    foundSynonym = true;
    const alternatives = [token.toLowerCase(), ...synonyms].map(sanitizeFtsQuery);
    return `(${alternatives.join(' OR ')})`;
  });
  if (!foundSynonym) return null;
  return expanded.join(' AND ');
}

// ---------------------------------------------------------------------------
// Deduplication (FTS5 can return multiple hits per document)
// ---------------------------------------------------------------------------

function dedupe(rows: RawSearchRow[], limit: number): SearchResult[] {
  const seen = new Set<string>();
  const results: SearchResult[] = [];
  for (const row of rows) {
    if (!seen.has(row.path)) {
      seen.add(row.path);
      results.push(toSearchResult(row));
      if (results.length >= limit) break;
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const SEARCH_SQL = `
  SELECT
    d.url,
    d.path,
    d.section,
    d.title,
    snippet(docs_fts, 1, '[', ']', '…', 64) AS snippet,
    bm25(docs_fts) AS rank
  FROM docs_fts
  JOIN docs d ON d.id = docs_fts.rowid
  WHERE docs_fts MATCH ?
  ORDER BY rank
  LIMIT ?
`;

const SEARCH_BY_SECTION_SQL = `
  SELECT
    d.url,
    d.path,
    d.section,
    d.title,
    snippet(docs_fts, 1, '[', ']', '…', 64) AS snippet,
    bm25(docs_fts) AS rank
  FROM docs_fts
  JOIN docs d ON d.id = docs_fts.rowid
  WHERE docs_fts MATCH ?
    AND d.section = ?
  ORDER BY rank
  LIMIT ?
`;

const SEARCH_BY_PATH_PREFIX_SQL = `
  SELECT
    d.url,
    d.path,
    d.section,
    d.title,
    snippet(docs_fts, 1, '[', ']', '…', 64) AS snippet,
    bm25(docs_fts) AS rank
  FROM docs_fts
  JOIN docs d ON d.id = docs_fts.rowid
  WHERE docs_fts MATCH ?
    AND d.path LIKE ?
  ORDER BY rank
  LIMIT ?
`;

function runSearchWithFallbacks(
  query: string,
  limit: number,
  runQuery: (ftsQuery: string) => RawSearchRow[],
): SearchResponse {
  const sanitized = sanitizeFtsQuery(query);

  let results = dedupe(runQuery(sanitized), limit);
  if (results.length > 0) return { results, strategy: null };

  const orQuery = makeOrQuery(sanitized);
  if (orQuery !== null) {
    results = dedupe(runQuery(orQuery), limit);
    if (results.length > 0) return { results, strategy: 'or' };
  }

  const synQuery = expandWithSynonyms(query);
  if (synQuery !== null) {
    try {
      results = dedupe(runQuery(synQuery), limit);
      if (results.length > 0) return { results, strategy: 'synonyms' };
    } catch {
      // ignore FTS5 parse errors from synonym expansion
    }
  }

  return { results: [], strategy: null };
}

export function searchDocs(query: string, limit = 10): SearchResponse {
  if (!query.trim()) return { results: [], strategy: null };
  const db = getDb();
  return runSearchWithFallbacks(query, limit, (ftsQuery) =>
    db.prepare(SEARCH_SQL).all(ftsQuery, limit * 3) as RawSearchRow[],
  );
}

export function searchDocsBySection(
  query: string,
  section: string,
  limit = 10,
): SearchResponse {
  if (!query.trim()) return { results: [], strategy: null };
  const db = getDb();
  return runSearchWithFallbacks(query, limit, (ftsQuery) =>
    db.prepare(SEARCH_BY_SECTION_SQL).all(ftsQuery, section, limit * 3) as RawSearchRow[],
  );
}

export function searchDocsByPathPrefix(
  query: string,
  pathPrefix: string,
  limit = 10,
): SearchResponse {
  if (!query.trim()) return { results: [], strategy: null };
  const db = getDb();
  const pathPattern = `${pathPrefix}/%`;
  return runSearchWithFallbacks(query, limit, (ftsQuery) =>
    db.prepare(SEARCH_BY_PATH_PREFIX_SQL).all(
      ftsQuery,
      pathPattern,
      limit * 3,
    ) as RawSearchRow[],
  );
}

// ---------------------------------------------------------------------------
// Content cleanup
// ---------------------------------------------------------------------------

/**
 * Strip VTEX breadcrumb navigation and footer from page content.
 *
 * Removes everything before the first H1 heading (breadcrumb lists),
 * trailing sections like "Was this helpful?" or "Related articles",
 * and any CSS blocks that escaped the HTML→Markdown conversion
 * (e.g. `\[data-ch-theme="…"\] { … }` from syntax-highlighting components).
 */
export function stripBoilerplate(content: string): string {
  // Remove escaped CSS blocks from syntax-highlighting components
  // e.g. \[data-ch-theme="poimandres"\] { --ch-t-colorScheme: dark; … }
  content = content.replace(/\\\[data-[^\]]+\][^{]*\{[^}]*\}/gs, '');
  // Strip breadcrumbs (everything before first H1)
  const h1Match = /^# .+/m.exec(content);
  if (h1Match !== null && h1Match.index > 0) {
    content = content.slice(h1Match.index);
  }
  // Strip VTEX footer patterns
  const footerPattern =
    /\n#{1,3}\s*(Was this( article)? helpful|Related articles?|See also|Further reading|On this page)\b/i.exec(
      content,
    );
  if (footerPattern !== null) {
    content = content.slice(0, footerPattern.index);
  }
  return content.trim();
}

// ---------------------------------------------------------------------------
// Page retrieval
// ---------------------------------------------------------------------------

export function getPage(docPath: string): DocRow | null {
  const db = getDb();
  const raw = db
    .prepare(
      'SELECT id, url, path, section, title, content, content_hash, crawled_at FROM docs WHERE path = ?',
    )
    .get(docPath) as RawDocRow | undefined;
  if (raw === undefined) return null;
  const row = toDocRow(raw);
  row.content = stripBoilerplate(row.content);
  return row;
}

export function getPageFuzzy(fragment: string): DocRow | null {
  const db = getDb();
  // Cap input length to prevent expensive full-table scans
  const safeFragment = fragment.slice(0, 200);
  // Escape LIKE special characters
  const escaped = safeFragment
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
  const raw = db
    .prepare(
      `SELECT id, url, path, section, title, content, content_hash, crawled_at
       FROM docs WHERE path LIKE ? ESCAPE '\\' LIMIT 1`,
    )
    .get(`%${escaped}%`) as RawDocRow | undefined;
  if (raw === undefined) return null;
  const row = toDocRow(raw);
  row.content = stripBoilerplate(row.content);
  return row;
}

const PATH_STOPWORDS = new Set([
  'the', 'this', 'that', 'and', 'for', 'not', 'does', 'with',
  'from', 'your', 'exist', 'using', 'into', 'have',
]);

/**
 * Find a page by extracting keywords from a path fragment and FTS-searching titles.
 *
 * Extracts the last path segment, splits on hyphens, filters stopwords,
 * applies synonym expansion, and queries docs_fts with a title-column filter.
 *
 * Example: '/docs/guides/seo-canonical-url' -> keywords ['seo', 'canonical', 'url']
 */
export function getPageByPathKeywords(fragment: string): DocRow | null {
  const db = getDb();
  const parts = fragment
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);
  if (parts.length === 0) return null;

  const lastSegment = parts[parts.length - 1] ?? '';
  const rawKeywords = lastSegment.split('-').filter(Boolean);

  const allKeywords: string[] = [];
  for (const kw of rawKeywords) {
    const lower = kw.toLowerCase();
    if (PATH_STOPWORDS.has(lower) || lower.length < 2) continue;
    const synonyms = SYNONYMS[lower];
    if (synonyms !== undefined && synonyms.length > 0) {
      allKeywords.push(lower, ...synonyms);
    } else {
      allKeywords.push(lower);
    }
  }
  if (allKeywords.length === 0) return null;

  const titleTerms = allKeywords.map((kw) => `title: ${sanitizeFtsQuery(kw)}`).join(' OR ');
  try {
    const raw = db
      .prepare(
        `SELECT d.id, d.url, d.path, d.section, d.title, d.content, d.content_hash, d.crawled_at
         FROM docs_fts
         JOIN docs d ON d.id = docs_fts.rowid
         WHERE docs_fts MATCH ?
         ORDER BY bm25(docs_fts)
         LIMIT 1`,
      )
      .get(titleTerms) as RawDocRow | undefined;
    if (raw === undefined) return null;
    const row = toDocRow(raw);
    row.content = stripBoilerplate(row.content);
    return row;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Aggregates
// ---------------------------------------------------------------------------

const KNOWN_SECTIONS = new Set<string>(SECTIONS);

export function listSections(): SectionRow[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT section, COUNT(*) AS count
       FROM docs
       GROUP BY section
       ORDER BY count DESC`,
    )
    .all() as RawSectionRow[];
  return rows
    .filter((r): r is RawSectionRow & { section: string } =>
      r.section !== null && KNOWN_SECTIONS.has(r.section),
    )
    .map((r) => ({ section: r.section, count: r.count }));
}

export function getStats(): StatsResult {
  const db = getDb();
  const totalDocs = (
    db.prepare('SELECT COUNT(*) AS n FROM docs').get() as { n: number }
  ).n;
  const sections = listSections();
  const lastCrawledAt = getCacheMeta('last_crawled');

  let dbSizeBytes = 0;
  if (_currentDbPath !== null && _currentDbPath !== ':memory:') {
    try {
      dbSizeBytes = fs.statSync(_currentDbPath).size;
    } catch {
      dbSizeBytes = 0;
    }
  }

  return {
    totalDocs,
    sections,
    lastCrawledAt,
    dbSizeBytes,
  };
}

// ---------------------------------------------------------------------------
// Cache metadata
// ---------------------------------------------------------------------------

export function getCacheMeta(key: string): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT value FROM cache_meta WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setCacheMeta(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)',
  ).run(key, value);
}

/** Return all URLs currently stored in the DB (used by resumable crawl). */
export function getAllUrls(): Set<string> {
  const db = getDb();
  const rows = db.prepare('SELECT url FROM docs').all() as Array<{ url: string }>;
  return new Set(rows.map((r) => r.url));
}
