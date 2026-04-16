import type { SECTIONS } from './constants.js';

export type Section = (typeof SECTIONS)[number];

export interface DocRow {
  id: number;
  url: string;
  path: string;
  section: string | null;
  title: string;
  content: string;
  contentHash: string | null;
  crawledAt: string;
}

export interface SearchResult {
  url: string;
  path: string;
  title: string;
  snippet: string;
  section: string | null;
}

export interface SectionRow {
  section: string;
  count: number;
}

export interface StatsResult {
  totalDocs: number;
  sections: SectionRow[];
  lastCrawledAt: string | null;
  dbSizeBytes: number;
}

export interface CrawlStats {
  saved: number;
  skipped: number;
  errors: number;
  durationMs: number;
}

/** Which fallback strategy resolved a search query, or null if exact match was used. */
export type FallbackStrategy = 'or' | 'synonyms' | null;

export interface SearchResponse {
  results: SearchResult[];
  strategy: FallbackStrategy;
}
