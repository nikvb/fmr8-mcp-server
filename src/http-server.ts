import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import axios from 'axios';
import { z } from 'zod';

const API_BASE = process.env.FMR_API_BASE || 'http://localhost:3021/api/fmr';
const PORT = parseInt(process.env.MCP_PORT || '3099', 10);

const api = axios.create({ baseURL: API_BASE, timeout: 10000 });

async function apiGet<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const { data } = await api.get<T>(path, { params });
  return data;
}

interface BedroomSizes {
  studio?: number;
  oneBedroom?: number;
  twoBedroom?: number;
  threeBedroom?: number;
  fourBedroom?: number;
}

function formatBedrooms(bs: BedroomSizes | undefined): string {
  if (!bs) return 'No bedroom data';
  const entries: [string, number | undefined][] = [
    ['Studio', bs.studio], ['1BR', bs.oneBedroom], ['2BR', bs.twoBedroom],
    ['3BR', bs.threeBedroom], ['4BR', bs.fourBedroom],
  ];
  return entries.filter(([, v]) => v != null).map(([label, v]) => `${label}: $${v}/mo`).join(' | ');
}

function createMcpServer(): McpServer {
  const server = new McpServer({ name: 'fmr8-mcp-server', version: '1.0.1' });

  // ─── fmr_lookup_zip ───
  server.registerTool('fmr_lookup_zip', {
    title: 'FMR Lookup by ZIP Code',
    description: 'Look up Section 8 Fair Market Rent (FMR) values for a given ZIP code. Returns monthly rent limits for Studio through 4BR units.',
    inputSchema: z.object({
      zip_code: z.string().min(5).max(5).regex(/^\d{5}$/).describe('5-digit US ZIP code'),
      year: z.number().int().min(2000).max(2030).optional().describe('Optional fiscal year'),
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ zip_code, year }) => {
    try {
      const data = await apiGet<any>(`/lookup/${zip_code}`, year ? { year } : undefined);
      if (!data.success || !data.results?.length) {
        return { content: [{ type: 'text', text: `No FMR data found for ZIP ${zip_code}.` }] };
      }
      const first = data.results[0];
      const location = [data.city, first.county, first.state].filter(Boolean).join(', ');
      let text = `**FMR Data for ZIP ${zip_code}** — ${location}\n\n`;
      for (const row of data.results) {
        text += `**FY${row.year}**: ${formatBedrooms(row.bedroomSizes)}\n`;
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_search ───
  server.registerTool('fmr_search', {
    title: 'Search FMR by State/County',
    description: 'Search FMR records by state abbreviation and/or county name.',
    inputSchema: z.object({
      state: z.string().min(2).max(2).toUpperCase().optional().describe('2-letter state code'),
      county: z.string().optional().describe('County name'),
      year: z.number().int().min(2000).max(2030).optional(),
      limit: z.number().int().min(1).max(100).default(20),
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ state, county, year, limit }) => {
    try {
      const data = await apiGet<any>('/search', { state, county, year, limit });
      if (!data.success || !data.results?.length) {
        return { content: [{ type: 'text', text: 'No FMR records found.' }] };
      }
      let text = `**FMR Search Results** (${data.results.length} records)\n\n`;
      for (const row of data.results) {
        text += `ZIP **${row.zipCode}** — ${row.county}, ${row.state} (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}\n`;
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_list_states ───
  server.registerTool('fmr_list_states', {
    title: 'List All States',
    description: 'Returns all US states with FMR data.',
    inputSchema: z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async () => {
    try {
      const data = await apiGet<any>('/states');
      if (!data.success || !data.states?.length) {
        return { content: [{ type: 'text', text: 'No state data.' }] };
      }
      return { content: [{ type: 'text', text: `**States with FMR Data** (${data.states.length})\n\n${data.states.join(', ')}` }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_get_state ───
  server.registerTool('fmr_get_state', {
    title: 'Get State FMR Overview',
    description: 'Get FMR data for a US state with counties and stats.',
    inputSchema: z.object({
      state: z.string().min(2).max(2).toUpperCase().describe('2-letter state code'),
      year: z.number().int().optional(),
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ state, year }) => {
    try {
      const data = await apiGet<any>(`/state/${state}`, year ? { year } : undefined);
      if (!data.success) {
        return { content: [{ type: 'text', text: `No data for state ${state}.` }] };
      }
      let text = `**FMR Overview: ${state}**\n\n`;
      if (data.aggregate) {
        const a = data.aggregate;
        text += `**Summary**: ${a.zipCount} ZIPs | ${a.countyCount} counties | Avg 2BR: $${a.avgFmr.br2}/mo | Range: $${a.fmrRange.min}–$${a.fmrRange.max}/mo\n\n`;
      }
      if (data.counties?.length) {
        text += `**Counties** (${data.counties.length}):\n`;
        text += data.counties.slice(0, 20).map((c: any) => `- ${c.county}: ${c.zipCount} ZIPs, avg 2BR $${Math.round(c.avgFmr.br2)}/mo`).join('\n');
        if (data.counties.length > 20) text += `\n_...and ${data.counties.length - 20} more_`;
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_get_county ───
  server.registerTool('fmr_get_county', {
    title: 'Get County FMR Data',
    description: 'Get all ZIP codes and FMR values for a county.',
    inputSchema: z.object({
      county: z.string().min(2).describe('County name'),
      state: z.string().min(2).max(2).toUpperCase().describe('State code'),
      year: z.number().int().optional(),
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ county, state, year }) => {
    try {
      const data = await apiGet<any>('/search', { state, county, year, limit: 100 });
      if (!data.success || !data.results?.length) {
        return { content: [{ type: 'text', text: `No data for ${county} County, ${state}.` }] };
      }
      let text = `**FMR Data: ${county} County, ${state}** (${data.results.length} ZIPs)\n\n`;
      for (const row of data.results) {
        text += `ZIP **${row.zipCode}** (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}\n`;
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_get_city ───
  server.registerTool('fmr_get_city', {
    title: 'Get City FMR Data',
    description: 'Get FMR values for a specific city.',
    inputSchema: z.object({
      city: z.string().min(2).describe('City name'),
      state: z.string().min(2).max(2).toUpperCase().describe('State code'),
      year: z.number().int().optional(),
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ city, state, year }) => {
    try {
      const data = await apiGet<any>(`/city/${encodeURIComponent(city)}/${state}`, year ? { year } : undefined);
      if (!data.success || !data.zipCodes?.length) {
        return { content: [{ type: 'text', text: `No data for ${city}, ${state}.` }] };
      }
      const ci = data.cityInfo;
      let text = `**FMR Data: ${ci?.city || city}, ${ci?.stateAbbr || state}** (${data.zipCodes.length} ZIPs)\n\n`;
      if (data.fmrData?.length) {
        for (const row of data.fmrData) {
          text += `ZIP **${row.zipCode}** (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}\n`;
        }
      } else {
        text += `ZIP codes: ${data.zipCodes.join(', ')}`;
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_autocomplete ───
  server.registerTool('fmr_autocomplete', {
    title: 'Autocomplete ZIP/City/County',
    description: 'Autocomplete suggestions for ZIP codes, cities, or counties.',
    inputSchema: z.object({
      query: z.string().min(1).describe('Search query'),
      type: z.enum(['zip', 'city', 'county']).optional(),
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ query, type }) => {
    try {
      const data = await apiGet<any>('/autocomplete', { q: query, type });
      if (!data.success || !data.results?.length) {
        return { content: [{ type: 'text', text: `No suggestions for "${query}".` }] };
      }
      let text = `**Autocomplete: "${query}"** (${data.results.length} results)\n\n`;
      text += data.results.map((s: any) => `- ${s.label} (${s.type})`).join('\n');
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_historical_trends ───
  server.registerTool('fmr_historical_trends', {
    title: 'Historical FMR Trends',
    description: 'Year-over-year FMR history for a ZIP code.',
    inputSchema: z.object({
      zip_code: z.string().min(5).max(5).regex(/^\d{5}$/).describe('5-digit ZIP'),
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ zip_code }) => {
    try {
      const data = await apiGet<any>(`/lookup/${zip_code}`);
      if (!data.success || !data.results?.length) {
        return { content: [{ type: 'text', text: `No history for ZIP ${zip_code}.` }] };
      }
      const rows = data.results.sort((a: any, b: any) => a.year - b.year);
      const first = rows[0];
      const location = [data.city, first.county, first.state].filter(Boolean).join(', ');
      let text = `**Historical FMR: ZIP ${zip_code}** — ${location}\n\n`;
      text += '| Year | Studio | 1BR | 2BR | 3BR | 4BR |\n|------|--------|-----|-----|-----|-----|\n';
      for (const row of rows) {
        const bs = row.bedroomSizes;
        text += `| FY${row.year} | ${bs.studio ? '$' + bs.studio : '-'} | ${bs.oneBedroom ? '$' + bs.oneBedroom : '-'} | ${bs.twoBedroom ? '$' + bs.twoBedroom : '-'} | ${bs.threeBedroom ? '$' + bs.threeBedroom : '-'} | ${bs.fourBedroom ? '$' + bs.fourBedroom : '-'} |\n`;
      }
      if (rows.length >= 2) {
        const o = rows[0].bedroomSizes, n = rows[rows.length - 1].bedroomSizes;
        if (o.twoBedroom && n.twoBedroom) {
          const c = n.twoBedroom - o.twoBedroom;
          text += `\n2BR change FY${rows[0].year}→FY${rows[rows.length - 1].year}: ${c >= 0 ? '+' : ''}$${c}/mo (${((c / o.twoBedroom) * 100).toFixed(1)}%)`;
        }
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_list_glossary ───
  server.registerTool('fmr_list_glossary', {
    title: 'List HUD Glossary Terms',
    description: 'List all Section 8 / HUD glossary terms.',
    inputSchema: z.object({}).strict(),
    annotations: { readOnlyHint: true },
  }, async () => {
    try {
      const data = await apiGet<any>('/glossary');
      if (!data.success || !data.terms?.length) {
        return { content: [{ type: 'text', text: 'No glossary terms.' }] };
      }
      const byCategory: Record<string, any[]> = {};
      for (const t of data.terms) {
        if (!byCategory[t.category]) byCategory[t.category] = [];
        byCategory[t.category].push(t);
      }
      let text = `**Section 8 / HUD Glossary** (${data.terms.length} terms)\n\n`;
      for (const [cat, terms] of Object.entries(byCategory)) {
        text += `**${cat}**\n`;
        text += terms.map((t: any) => `- **${t.term}**: ${t.shortDefinition}`).join('\n');
        text += '\n\n';
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  // ─── fmr_get_glossary_term ───
  server.registerTool('fmr_get_glossary_term', {
    title: 'Get Glossary Term',
    description: 'Full definition for a Section 8 / HUD term. Slugs: fair-market-rent, section-8, housing-choice-voucher, hud, safmr, payment-standard, utility-allowance, housing-authority, rent-reasonableness, housing-assistance-payment, income-limits, tenant-based-rental-assistance, project-based-voucher, voucher-portability, total-tenant-payment, housing-quality-standards, waiting-list, area-median-income, annual-adjustment-factor, landlord-section-8',
    inputSchema: z.object({
      slug: z.string().min(2).describe('Term slug, e.g. "fair-market-rent"'),
    }).strict(),
    annotations: { readOnlyHint: true },
  }, async ({ slug }) => {
    try {
      const data = await apiGet<any>(`/glossary/${slug}`);
      if (!data.success || !data.term) {
        return { content: [{ type: 'text', text: `Term "${slug}" not found.` }] };
      }
      const t = data.term;
      const plainDef = t.fullDefinition.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      let text = `**${t.term}**\n_${t.category}_\n\n${plainDef}\n\n`;
      if (t.faqItems?.length) {
        text += '**FAQ:**\n\n';
        for (const faq of t.faqItems) {
          text += `**Q: ${faq.question}**\nA: ${faq.answer}\n\n`;
        }
      }
      if (t.relatedTerms?.length) {
        text += `**Related:** ${t.relatedTerms.join(', ')}`;
      }
      return { content: [{ type: 'text', text: text.trim() }] };
    } catch (err: any) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });

  return server;
}

// ─── HTTP Server — stateless (one transport per request) ──────────────────────

const httpServer = http.createServer(async (req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id');
  res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Health check
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  // Only handle /mcp
  if (req.url !== '/mcp') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  // Stateless: create fresh transport + server for each request
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless mode
  });

  const mcpServer = createMcpServer();
  await mcpServer.connect(transport);
  await transport.handleRequest(req, res);
});

httpServer.listen(PORT, () => {
  console.log(`FMR8 MCP HTTP Server running on port ${PORT}`);
  console.log(`Endpoint: http://localhost:${PORT}/mcp`);
});
