#!/usr/bin/env node
#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/index.ts
var import_mcp = require("@modelcontextprotocol/sdk/server/mcp.js");
var import_stdio = require("@modelcontextprotocol/sdk/server/stdio.js");
var import_axios = __toESM(require("axios"));
var import_zod = require("zod");
var API_BASE = "http://localhost:3021/api/fmr";
var api = import_axios.default.create({
  baseURL: API_BASE,
  timeout: 1e4
});
async function apiGet(path, params) {
  const { data } = await api.get(path, { params });
  return data;
}
function formatBedrooms(record) {
  const labels = ["Studio", "1BR", "2BR", "3BR", "4BR"];
  const keys = ["br0", "br1", "br2", "br3", "br4"];
  return keys.map((k, i) => record[k] != null ? `${labels[i]}: $${record[k]}/mo` : null).filter(Boolean).join(" | ");
}
var server = new import_mcp.McpServer({
  name: "fmr8-mcp-server",
  version: "1.0.0"
});
server.registerTool(
  "fmr_lookup_zip",
  {
    title: "FMR Lookup by ZIP Code",
    description: `Look up Section 8 Fair Market Rent (FMR) values for a given ZIP code. Returns monthly rent limits for Studio, 1BR, 2BR, 3BR, and 4BR units. Optionally filter by fiscal year (e.g., 2025 or 2026). If no year is specified, returns all available years sorted newest first.

Use this tool when someone asks:
- "What is the FMR for ZIP 90210?"
- "What are the Section 8 rent limits in [zip]?"
- "How much does HUD pay for a 2-bedroom in [zip]?"`,
    inputSchema: import_zod.z.object({
      zip_code: import_zod.z.string().min(5).max(5).regex(/^\d{5}$/, "Must be a 5-digit ZIP code").describe('5-digit US ZIP code, e.g. "90210"'),
      year: import_zod.z.number().int().min(2e3).max(2030).optional().describe("Optional fiscal year, e.g. 2025 or 2026")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async ({ zip_code, year }) => {
    try {
      const data = await apiGet(`/lookup/${zip_code}`, year ? { year } : void 0);
      if (!data.success || !data.data?.length) {
        return { content: [{ type: "text", text: `No FMR data found for ZIP code ${zip_code}${year ? ` in year ${year}` : ""}. Try a nearby ZIP or check if the ZIP code is valid.` }] };
      }
      const rows = data.data;
      const first = rows[0];
      const location = [first.county, first.state, first.metro_area].filter(Boolean).join(", ");
      let text = `**FMR Data for ZIP ${zip_code}** \u2014 ${location}

`;
      for (const row of rows) {
        text += `**FY${row.year}**: ${formatBedrooms(row)}
`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error looking up ZIP ${zip_code}: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_search",
  {
    title: "Search FMR by State/County",
    description: `Search FMR records by state abbreviation and/or county name. Returns matching ZIP codes with their FMR values. Useful for browsing a region or finding the range of rent limits in an area.

Use this tool when someone asks:
- "Show me FMR values in California"
- "What are rent limits in Los Angeles County?"
- "List Section 8 limits in Texas for 2025"`,
    inputSchema: import_zod.z.object({
      state: import_zod.z.string().min(2).max(2).toUpperCase().optional().describe('2-letter state abbreviation, e.g. "CA", "TX", "NY"'),
      county: import_zod.z.string().optional().describe('County name (partial match), e.g. "Los Angeles"'),
      year: import_zod.z.number().int().min(2e3).max(2030).optional().describe("Fiscal year filter, e.g. 2025"),
      limit: import_zod.z.number().int().min(1).max(100).default(20).describe("Max results to return (1-100, default 20)")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async ({ state, county, year, limit }) => {
    try {
      const data = await apiGet("/search", { state, county, year, limit });
      if (!data.success || !data.data?.length) {
        return { content: [{ type: "text", text: `No FMR records found for the given filters. Try adjusting state, county, or year.` }] };
      }
      let text = `**FMR Search Results** (${data.data.length} of ${data.total} records)

`;
      for (const row of data.data) {
        text += `ZIP **${row.zip_code}** \u2014 ${row.county}, ${row.state} (FY${row.year}): ${formatBedrooms(row)}
`;
      }
      if (data.total > data.data.length) {
        text += `
_Showing first ${data.data.length} of ${data.total} results. Use a higher limit or narrow your filters._`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error searching FMR records: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_list_states",
  {
    title: "List All States with FMR Data",
    description: `Returns a list of all US states that have FMR data in the database, along with basic aggregate stats (county count, ZIP count, average 2BR FMR).

Use this tool when someone asks:
- "Which states have Section 8 data?"
- "List all states with fair market rent info"`,
    inputSchema: import_zod.z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async () => {
    try {
      const data = await apiGet("/states");
      if (!data.success || !data.states?.length) {
        return { content: [{ type: "text", text: "No state data available." }] };
      }
      let text = `**States with FMR Data** (${data.states.length} states)

`;
      text += data.states.map((s) => {
        let line = `**${s.state}**`;
        if (s.zip_count) line += ` \u2014 ${s.zip_count} ZIPs`;
        if (s.avg_2br) line += ` \u2014 avg 2BR: $${Math.round(s.avg_2br)}/mo`;
        return line;
      }).join("\n");
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error listing states: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_get_state",
  {
    title: "Get State FMR Overview",
    description: `Get detailed FMR data for a US state, including top cities/metro areas and county list. Useful for understanding rent limits across an entire state.

Use this tool when someone asks:
- "Tell me about FMR in California"
- "What are the highest rent limits in Texas?"`,
    inputSchema: import_zod.z.object({
      state: import_zod.z.string().min(2).max(2).toUpperCase().describe('2-letter state abbreviation, e.g. "CA"'),
      year: import_zod.z.number().int().min(2e3).max(2030).optional().describe("Fiscal year filter")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async ({ state, year }) => {
    try {
      const data = await apiGet(`/state/${state}`, year ? { year } : void 0);
      if (!data.success) {
        return { content: [{ type: "text", text: `No data found for state ${state}. Use the 2-letter abbreviation (e.g., "CA", "NY").` }] };
      }
      let text = `**FMR Overview: ${state}**${data.year ? ` (FY${data.year})` : ""}

`;
      if (data.stats) {
        const s = data.stats;
        text += `**Summary**: ${s.total_zips} ZIP codes | Avg 2BR: $${Math.round(s.avg_2br)}/mo | Range: $${s.min_2br}\u2013$${s.max_2br}/mo

`;
      }
      if (data.counties?.length) {
        text += `**Counties** (${data.counties.length}):
`;
        text += data.counties.slice(0, 20).map((c) => `- ${c.county}: ${c.zip_count} ZIPs, avg 2BR $${Math.round(c.avg_2br)}/mo`).join("\n");
        if (data.counties.length > 20) text += `
_...and ${data.counties.length - 20} more counties_`;
        text += "\n\n";
      }
      if (data.topCities?.length) {
        text += `**Top Cities by 2BR FMR**:
`;
        text += data.topCities.slice(0, 10).map((c) => `- ${c.city} (${c.zip_code}): $${c.br2}/mo`).join("\n");
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error fetching state data for ${state}: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_get_county",
  {
    title: "Get County FMR Data",
    description: `Get all ZIP codes and FMR values for a specific county and state. Shows the distribution of rent limits across the county.

Use this tool when someone asks:
- "What are FMR values in Cook County, IL?"
- "Show all ZIP codes with Section 8 limits in Orange County, CA"`,
    inputSchema: import_zod.z.object({
      county: import_zod.z.string().min(2).describe('County name, e.g. "Los Angeles"'),
      state: import_zod.z.string().min(2).max(2).toUpperCase().describe('2-letter state abbreviation, e.g. "CA"'),
      year: import_zod.z.number().int().min(2e3).max(2030).optional().describe("Fiscal year filter")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async ({ county, state, year }) => {
    try {
      const data = await apiGet("/search", { state, county, year, limit: 100 });
      if (!data.success || !data.data?.length) {
        return { content: [{ type: "text", text: `No FMR data found for ${county} County, ${state}.` }] };
      }
      const rows = data.data;
      let text = `**FMR Data: ${county} County, ${state}** (${rows.length} ZIP codes)

`;
      for (const row of rows) {
        text += `ZIP **${row.zip_code}** (FY${row.year}): ${formatBedrooms(row)}
`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error fetching county data: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_get_city",
  {
    title: "Get City FMR Data",
    description: `Get FMR values for a specific city. Returns the city's ZIP codes and their Section 8 rent limits.

Use this tool when someone asks:
- "What is the FMR in Chicago?"
- "Section 8 rent limits in Houston"`,
    inputSchema: import_zod.z.object({
      city: import_zod.z.string().min(2).describe('City name, e.g. "Chicago"'),
      state: import_zod.z.string().min(2).max(2).toUpperCase().describe('2-letter state abbreviation, e.g. "IL"'),
      year: import_zod.z.number().int().min(2e3).max(2030).optional().describe("Fiscal year filter")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async ({ city, state, year }) => {
    try {
      const data = await apiGet(`/city/${encodeURIComponent(city)}/${state}`, year ? { year } : void 0);
      if (!data.success || !data.data?.length) {
        return { content: [{ type: "text", text: `No FMR data found for ${city}, ${state}. Try searching by ZIP code or county instead.` }] };
      }
      let text = `**FMR Data: ${city}, ${state}**${data.year ? ` (FY${data.year})` : ""}

`;
      for (const row of data.data) {
        text += `ZIP **${row.zip_code}**: ${formatBedrooms(row)}
`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error fetching city data for ${city}, ${state}: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_autocomplete",
  {
    title: "Autocomplete ZIP or City/County",
    description: `Get autocomplete suggestions for ZIP codes, city names, or county names. Useful for finding the right identifiers before doing a full lookup.

Use this tool when:
- You have a partial ZIP code and need to find the full one
- You need to verify a city or county name spelling before searching`,
    inputSchema: import_zod.z.object({
      query: import_zod.z.string().min(1).describe("Partial ZIP code, city name, or county name to autocomplete"),
      type: import_zod.z.enum(["zip", "city", "county"]).optional().describe('Type of autocomplete: "zip", "city", or "county". Omit to search all types.')
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async ({ query, type }) => {
    try {
      const data = await apiGet("/autocomplete", { q: query, type });
      if (!data.success || !data.suggestions?.length) {
        return { content: [{ type: "text", text: `No suggestions found for "${query}". Try a different spelling or more characters.` }] };
      }
      let text = `**Autocomplete results for "${query}"** (${data.suggestions.length} suggestions):

`;
      text += data.suggestions.map((s) => `- **${s.value}** \u2014 ${s.label}${s.state ? `, ${s.state}` : ""}${s.type ? ` (${s.type})` : ""}`).join("\n");
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error in autocomplete for "${query}": ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_historical_trends",
  {
    title: "Get Historical FMR Trends for ZIP",
    description: `Get year-over-year FMR history for a ZIP code, showing how rent limits have changed over time. Useful for understanding rent growth trends.

Use this tool when someone asks:
- "How have FMR values changed in ZIP 10001 over time?"
- "What's the rent trend in [area]?"
- "Has Section 8 rent gone up in [zip]?"`,
    inputSchema: import_zod.z.object({
      zip_code: import_zod.z.string().min(5).max(5).regex(/^\d{5}$/).describe("5-digit ZIP code")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  async ({ zip_code }) => {
    try {
      const data = await apiGet(`/lookup/${zip_code}`);
      if (!data.success || !data.data?.length) {
        return { content: [{ type: "text", text: `No historical FMR data found for ZIP ${zip_code}.` }] };
      }
      const rows = data.data.sort((a, b) => a.year - b.year);
      const first = rows[0];
      const location = [first.county, first.state].filter(Boolean).join(", ");
      let text = `**Historical FMR Trends: ZIP ${zip_code}** \u2014 ${location}

`;
      text += "| Year | Studio | 1BR | 2BR | 3BR | 4BR |\n";
      text += "|------|--------|-----|-----|-----|-----|\n";
      for (const row of rows) {
        const r = row;
        text += `| FY${row.year} | ${r.br0 ? "$" + r.br0 : "-"} | ${r.br1 ? "$" + r.br1 : "-"} | ${r.br2 ? "$" + r.br2 : "-"} | ${r.br3 ? "$" + r.br3 : "-"} | ${r.br4 ? "$" + r.br4 : "-"} |
`;
      }
      if (rows.length >= 2 && rows[0].br2 && rows[rows.length - 1].br2) {
        const oldest = rows[0];
        const newest = rows[rows.length - 1];
        if (oldest.br2 && newest.br2) {
          const change = newest.br2 - oldest.br2;
          const pct = (change / oldest.br2 * 100).toFixed(1);
          text += `
2BR change FY${oldest.year}\u2192FY${newest.year}: ${change >= 0 ? "+" : ""}$${change}/mo (${change >= 0 ? "+" : ""}${pct}%)`;
        }
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error fetching trends for ZIP ${zip_code}: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_list_glossary",
  {
    title: "List Section 8 / HUD Glossary Terms",
    description: `List all Section 8 and HUD glossary terms available in the knowledge base, grouped by category. Use this to discover what terms you can look up in detail.

Use this tool when someone asks:
- "What Section 8 terms are defined?"
- "Give me a list of HUD terminology"`,
    inputSchema: import_zod.z.object({}).strict(),
    annotations: { readOnlyHint: true }
  },
  async () => {
    try {
      const data = await apiGet("/glossary");
      if (!data.success || !data.terms?.length) {
        return { content: [{ type: "text", text: "No glossary terms available." }] };
      }
      const byCategory = {};
      for (const t of data.terms) {
        if (!byCategory[t.category]) byCategory[t.category] = [];
        byCategory[t.category].push(t);
      }
      let text = `**Section 8 / HUD Glossary** (${data.count} terms)

`;
      for (const [category, terms] of Object.entries(byCategory)) {
        text += `**${category}**
`;
        text += terms.map((t) => `- **${t.term}** (slug: \`${t.slug}\`): ${t.shortDefinition}`).join("\n");
        text += "\n\n";
      }
      text += `_Use \`fmr_get_glossary_term\` with a slug to get the full definition._`;
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error listing glossary: ${msg}` }] };
    }
  }
);
server.registerTool(
  "fmr_get_glossary_term",
  {
    title: "Get Glossary Term Definition",
    description: `Get the full definition, FAQs, and related terms for a Section 8 / HUD glossary term.

Use this tool when someone asks:
- "What is Fair Market Rent?"
- "Explain Housing Choice Voucher"
- "What does SAFMR mean?"
- "How does the payment standard work?"

Available term slugs include: fair-market-rent, section-8, housing-choice-voucher, hud, safmr, payment-standard, utility-allowance, housing-authority, rent-reasonableness, housing-assistance-payment, income-limits, tenant-based-rental-assistance, project-based-voucher, voucher-portability, total-tenant-payment, housing-quality-standards, waiting-list, area-median-income, annual-adjustment-factor, landlord-section-8`,
    inputSchema: import_zod.z.object({
      slug: import_zod.z.string().min(2).describe('Term slug, e.g. "fair-market-rent", "section-8", "safmr"')
    }).strict(),
    annotations: { readOnlyHint: true }
  },
  async ({ slug }) => {
    try {
      const data = await apiGet(`/glossary/${slug}`);
      if (!data.success || !data.term) {
        return { content: [{ type: "text", text: `Term "${slug}" not found. Use \`fmr_list_glossary\` to see available terms.` }] };
      }
      const t = data.term;
      const plainDef = t.fullDefinition.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      let text = `**${t.term}**
_Category: ${t.category}_

`;
      text += `${plainDef}

`;
      if (t.faqItems?.length) {
        text += `**Frequently Asked Questions:**

`;
        for (const faq of t.faqItems) {
          text += `**Q: ${faq.question}**
A: ${faq.answer}

`;
        }
      }
      if (t.relatedTerms?.length) {
        text += `**Related Terms:** ${t.relatedTerms.join(", ")}`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: "text", text: `Error fetching glossary term "${slug}": ${msg}` }] };
    }
  }
);
async function main() {
  const transport = new import_stdio.StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("FMR8 MCP Server running on stdio\n");
}
main().catch((err) => {
  process.stderr.write(`Fatal error: ${err}
`);
  process.exit(1);
});
