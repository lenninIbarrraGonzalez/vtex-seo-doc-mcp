import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { CHARACTER_LIMIT, DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT } from '../constants.js';
import { getStats, searchDocs, searchDocsBySection } from '../db.js';
import type { FallbackStrategy, SearchResult } from '../types.js';

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatResultsMarkdown(
  results: SearchResult[],
  query: string,
  offset: number,
  hasMore: boolean,
  strategy: FallbackStrategy,
): string {
  const lines: string[] = [`# Search Results: '${query}'`, ''];
  lines.push(`Showing ${results.length} result(s) (offset=${offset}, has_more=${hasMore})`);
  if (strategy === 'or') {
    lines.push('');
    lines.push('> _Note: no exact match found — results from OR-expanded query._');
  } else if (strategy === 'synonyms') {
    lines.push('');
    lines.push('> _Note: no exact match found — results from synonym-expanded query._');
  }
  lines.push('');
  for (const r of results) {
    lines.push(`## ${r.title || '(no title)'} — \`${r.path}\``);
    lines.push(`**Section:** ${r.section ?? '(none)'}  `);
    lines.push(`**Snippet:** ${r.snippet}`);
    lines.push('');
  }
  return lines.join('\n');
}

function buildSearchResponse(
  results: SearchResult[],
  query: string,
  offset: number,
  hasMore: boolean,
  responseFormat: 'markdown' | 'json',
  strategy: FallbackStrategy,
): string {
  if (responseFormat === 'json') {
    return JSON.stringify({
      results,
      count: results.length,
      offset,
      has_more: hasMore,
      ...(strategy !== null ? { _fallback_strategy: strategy } : {}),
    });
  }
  return formatResultsMarkdown(results, query, offset, hasMore, strategy);
}

function buildNoResultsResponse(
  query: string,
  hint: string,
  offset: number,
  responseFormat: 'markdown' | 'json',
): string {
  if (responseFormat === 'json') {
    return JSON.stringify({ results: [], count: 0, offset, has_more: false, message: hint });
  }
  return `# No Results\n\n${hint}`;
}

// ---------------------------------------------------------------------------
// Tool registrations
// ---------------------------------------------------------------------------

export function registerSearchTools(server: McpServer): void {
  server.registerTool(
    'vtex_seo_search_docs',
    {
      description: [
        'Search VTEX SEO documentation using full-text search (FTS5).',
        'Covers developers.vtex.com (technical guides, Store Framework, FastStore, APIs)',
        'and help.vtex.com (admin SEO settings, tutorials).',
        "Supports FTS5 MATCH syntax: prefix search ('canonical*'), phrase search ('\"meta tags\"').",
        'Automatically applies OR and synonym expansion when no exact matches are found.',
        'Use vtex_seo_search_by_section to restrict results to a specific section.',
      ].join(' '),
      inputSchema: {
        query: z.string().min(1).describe(
          "Search terms. Supports FTS5 MATCH syntax: trailing * for prefix ('canonical*'), " +
            "phrases in quotes ('\"meta tags\"').",
        ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_SEARCH_LIMIT)
          .default(DEFAULT_SEARCH_LIMIT)
          .describe(`Maximum number of results to return (1–${MAX_SEARCH_LIMIT}, default ${DEFAULT_SEARCH_LIMIT}).`),
        offset: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe('Number of results to skip for pagination.'),
        response_format: z
          .enum(['markdown', 'json'])
          .default('markdown')
          .describe("Output format: 'markdown' for human-readable text, 'json' for structured data."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ query, limit, offset, response_format }) => {
      const response = searchDocs(query, limit + offset + 1);
      const page = response.results.slice(offset, offset + limit);
      const hasMore = response.results.length > limit + offset;

      let text: string;
      if (page.length === 0) {
        const stats = getStats();
        const hint =
          stats.totalDocs === 0
            ? `No results for '${query}'. The cache is empty — run vtex_seo_refresh_cache to crawl the docs.`
            : `No results for '${query}'. Try a different search term or broaden your query.`;
        text = buildNoResultsResponse(query, hint, offset, response_format);
      } else {
        text = buildSearchResponse(page, query, offset, hasMore, response_format, response.strategy);
      }

      return { content: [{ type: 'text' as const, text: text.slice(0, CHARACTER_LIMIT) }] };
    },
  );

  server.registerTool(
    'vtex_seo_search_by_section',
    {
      description: [
        "Search VTEX SEO documentation filtered by section ('developers' or 'help').",
        "Use 'developers' for developers.vtex.com content (Store Framework, FastStore, technical APIs).",
        "Use 'help' for help.vtex.com content (admin SEO settings, tutorials, how-to guides).",
        'Use vtex_seo_list_sections to see available sections with their page counts.',
      ].join(' '),
      inputSchema: {
        section: z
          .enum(['developers', 'help'])
          .describe(
            "Section to search: 'developers' (technical docs) or 'help' (admin tutorials).",
          ),
        query: z.string().min(1).describe('Search terms. Supports FTS5 MATCH syntax.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_SEARCH_LIMIT)
          .default(DEFAULT_SEARCH_LIMIT)
          .describe(`Maximum number of results to return (1–${MAX_SEARCH_LIMIT}, default ${DEFAULT_SEARCH_LIMIT}).`),
        offset: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe('Number of results to skip for pagination.'),
        response_format: z
          .enum(['markdown', 'json'])
          .default('markdown')
          .describe("Output format: 'markdown' for human-readable text, 'json' for structured data."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ section, query, limit, offset, response_format }) => {
      const response = searchDocsBySection(query, section, limit + offset + 1);
      const page = response.results.slice(offset, offset + limit);
      const hasMore = response.results.length > limit + offset;

      let text: string;
      if (page.length === 0) {
        const hint = `No results for '${query}' in section '${section}'. Try a different search term or broaden your query.`;
        text = buildNoResultsResponse(query, hint, offset, response_format);
      } else {
        text = buildSearchResponse(page, query, offset, hasMore, response_format, response.strategy);
      }

      return { content: [{ type: 'text' as const, text: text.slice(0, CHARACTER_LIMIT) }] };
    },
  );
}
