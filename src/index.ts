import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { DEFAULT_MAX_DEPTH, DEFAULT_MAX_PAGES } from './constants.js';
import { initDb, searchDocs, getStats } from './db.js';
import { startAutoRefreshDaemon } from './checker.js';
import { registerSearchTools } from './tools/search.js';
import { registerPageTools } from './tools/pages.js';
import { registerStatsTools } from './tools/stats.js';
import { registerCrawlTools } from './tools/crawl.js';

// ---------------------------------------------------------------------------
// MCP server setup
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: 'vtex-seo-docs-mcp',
  version: '1.0.0',
});

registerSearchTools(server);
registerPageTools(server);
registerStatsTools(server);
registerCrawlTools(server);

// ---------------------------------------------------------------------------
// CLI dispatch
// ---------------------------------------------------------------------------

const cmd = process.argv[2] ?? 'serve';

initDb();

switch (cmd) {
  case 'serve': {
    startAutoRefreshDaemon();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    break;
  }

  case 'crawl': {
    const maxDepth = parseInt(process.argv[3] ?? String(DEFAULT_MAX_DEPTH), 10);
    const maxPages = parseInt(process.argv[4] ?? String(DEFAULT_MAX_PAGES), 10);
    const resume = process.argv.includes('--resume');
    const { crawlDocs } = await import('./scraper.js');
    const stats = await crawlDocs(maxDepth, maxPages, resume);
    process.stdout.write(
      `saved=${stats.saved} skipped=${stats.skipped} errors=${stats.errors} durationMs=${stats.durationMs}\n`,
    );
    break;
  }

  case 'search': {
    const query = process.argv[3] ?? '';
    if (!query) {
      console.error('Usage: node dist/index.js search <query>');
      process.exit(1);
    }
    const results = searchDocs(query, 10);
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
    break;
  }

  case 'stats': {
    const stats = getStats();
    const lastCrawled = stats.lastCrawledAt;
    const daysSince =
      lastCrawled !== null
        ? Math.floor((Date.now() - new Date(lastCrawled).getTime()) / (1000 * 60 * 60 * 24))
        : null;
    process.stdout.write(
      JSON.stringify(
        {
          total_docs: stats.totalDocs,
          db_size_mb: parseFloat((stats.dbSizeBytes / (1024 * 1024)).toFixed(2)),
          sections: stats.sections,
          last_crawled: lastCrawled ?? 'never',
          days_since_crawl: daysSince,
        },
        null,
        2,
      ) + '\n',
    );
    break;
  }

  default:
    console.error(`Unknown command: '${cmd}'. Usage: node dist/index.js serve | crawl | search | stats`);
    process.exit(1);
}
