import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { CHARACTER_LIMIT } from '../constants.js';
import { getCacheMeta, getPage, getPageByPathKeywords, getPageFuzzy, listSections } from '../db.js';

// Reserve space for JSON wrapper, url, title, etc. when truncating content.
const MAX_CONTENT_LEN = CHARACTER_LIMIT - 600;

// ---------------------------------------------------------------------------
// Tool registrations
// ---------------------------------------------------------------------------

export function registerPageTools(server: McpServer): void {
  server.registerTool(
    'vtex_seo_get_page',
    {
      description: [
        'Retrieve the full Markdown content of a cached VTEX SEO documentation page.',
        'Tries exact path match first, then fuzzy LIKE match, then keyword extraction from path segments.',
        'Returns _fuzzy_match: true when the returned path differs from the requested one.',
        'Use vtex_seo_search_docs first to find the correct path.',
      ].join(' '),
      inputSchema: {
        path: z.string().min(1).describe(
          "The page path, e.g. '/docs/guides/seo-canonical-url'. " +
            'Partial paths are matched with a fuzzy fallback.',
        ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ path }) => {
      let page = getPage(path);
      let fuzzyMatch = false;

      if (page === null) {
        page = getPageFuzzy(path);
        if (page !== null) fuzzyMatch = true;
      }

      if (page === null) {
        page = getPageByPathKeywords(path);
        if (page !== null) fuzzyMatch = true;
      }

      if (page === null) {
        const text = JSON.stringify({
          message: `Page not found for path '${path}'. Try vtex_seo_search_docs to find the correct path.`,
        });
        return { content: [{ type: 'text' as const, text }] };
      }

      const content =
        page.content.length > MAX_CONTENT_LEN
          ? page.content.slice(0, MAX_CONTENT_LEN) +
            '\n\n[Content truncated — use vtex_seo_search_docs to search within this page]'
          : page.content;

      const result = {
        url: page.url,
        path: page.path,
        section: page.section,
        title: page.title,
        content,
        crawled_at: page.crawledAt,
        ...(fuzzyMatch ? { _fuzzy_match: true } : {}),
      };

      const text = JSON.stringify(result);
      return { content: [{ type: 'text' as const, text: text.slice(0, CHARACTER_LIMIT) }] };
    },
  );

  server.registerTool(
    'vtex_seo_list_sections',
    {
      description: [
        'List all cached VTEX SEO documentation sections with their page counts.',
        "Returns section names and the number of pages indexed per section.",
        "Sections: 'developers' (developers.vtex.com) and 'help' (help.vtex.com).",
        'Use this to choose the right section for vtex_seo_search_by_section.',
      ].join(' '),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    () => {
      const sections = listSections();
      const lastCrawled = getCacheMeta('last_crawled');
      const text = JSON.stringify({
        sections,
        last_crawled: lastCrawled ?? 'never',
      });
      return { content: [{ type: 'text' as const, text: text.slice(0, CHARACTER_LIMIT) }] };
    },
  );
}
