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

// src/http-server.ts
var import_node_http = __toESM(require("node:http"));
var import_mcp = require("@modelcontextprotocol/sdk/server/mcp.js");
var import_streamableHttp = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
var import_axios = __toESM(require("axios"));
var import_zod = require("zod");
var API_BASE = process.env.FMR_API_BASE || "http://localhost:3021/api/fmr";
var PORT = parseInt(process.env.MCP_PORT || "3099", 10);
var api = import_axios.default.create({ baseURL: API_BASE, timeout: 1e4 });
async function apiGet(path, params) {
  const { data } = await api.get(path, { params });
  return data;
}
function formatBedrooms(bs) {
  if (!bs) return "No bedroom data";
  const entries = [
    ["Studio", bs.studio],
    ["1BR", bs.oneBedroom],
    ["2BR", bs.twoBedroom],
    ["3BR", bs.threeBedroom],
    ["4BR", bs.fourBedroom]
  ];
  return entries.filter(([, v]) => v != null).map(([label, v]) => `${label}: $${v}/mo`).join(" | ");
}
function createMcpServer() {
  const server = new import_mcp.McpServer({ name: "fmr8-mcp-server", version: "1.0.1" });
  server.registerTool("fmr_lookup_zip", {
    title: "FMR Lookup by ZIP Code",
    description: "Look up Section 8 Fair Market Rent (FMR) values for a given ZIP code. Returns monthly rent limits for Studio through 4BR units.",
    inputSchema: import_zod.z.object({
      zip_code: import_zod.z.string().min(5).max(5).regex(/^\d{5}$/).describe("5-digit US ZIP code"),
      year: import_zod.z.number().int().min(2e3).max(2030).optional().describe("Optional fiscal year")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ zip_code, year }) => {
    try {
      const data = await apiGet(`/lookup/${zip_code}`, year ? { year } : void 0);
      if (!data.success || !data.results?.length) {
        return { content: [{ type: "text", text: `No FMR data found for ZIP ${zip_code}.` }] };
      }
      const first = data.results[0];
      const location = [data.city, first.county, first.state].filter(Boolean).join(", ");
      let text = `**FMR Data for ZIP ${zip_code}** \u2014 ${location}

`;
      for (const row of data.results) {
        text += `**FY${row.year}**: ${formatBedrooms(row.bedroomSizes)}
`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_search", {
    title: "Search FMR by State/County",
    description: "Search FMR records by state abbreviation and/or county name.",
    inputSchema: import_zod.z.object({
      state: import_zod.z.string().min(2).max(2).toUpperCase().optional().describe("2-letter state code"),
      county: import_zod.z.string().optional().describe("County name"),
      year: import_zod.z.number().int().min(2e3).max(2030).optional(),
      limit: import_zod.z.number().int().min(1).max(100).default(20)
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ state, county, year, limit }) => {
    try {
      const data = await apiGet("/search", { state, county, year, limit });
      if (!data.success || !data.results?.length) {
        return { content: [{ type: "text", text: "No FMR records found." }] };
      }
      let text = `**FMR Search Results** (${data.results.length} records)

`;
      for (const row of data.results) {
        text += `ZIP **${row.zipCode}** \u2014 ${row.county}, ${row.state} (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}
`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_list_states", {
    title: "List All States",
    description: "Returns all US states with FMR data.",
    inputSchema: import_zod.z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async () => {
    try {
      const data = await apiGet("/states");
      if (!data.success || !data.states?.length) {
        return { content: [{ type: "text", text: "No state data." }] };
      }
      return { content: [{ type: "text", text: `**States with FMR Data** (${data.states.length})

${data.states.join(", ")}` }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_get_state", {
    title: "Get State FMR Overview",
    description: "Get FMR data for a US state with counties and stats.",
    inputSchema: import_zod.z.object({
      state: import_zod.z.string().min(2).max(2).toUpperCase().describe("2-letter state code"),
      year: import_zod.z.number().int().optional()
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ state, year }) => {
    try {
      const data = await apiGet(`/state/${state}`, year ? { year } : void 0);
      if (!data.success) {
        return { content: [{ type: "text", text: `No data for state ${state}.` }] };
      }
      let text = `**FMR Overview: ${state}**

`;
      if (data.aggregate) {
        const a = data.aggregate;
        text += `**Summary**: ${a.zipCount} ZIPs | ${a.countyCount} counties | Avg 2BR: $${a.avgFmr.br2}/mo | Range: $${a.fmrRange.min}\u2013$${a.fmrRange.max}/mo

`;
      }
      if (data.counties?.length) {
        text += `**Counties** (${data.counties.length}):
`;
        text += data.counties.slice(0, 20).map((c) => `- ${c.county}: ${c.zipCount} ZIPs, avg 2BR $${Math.round(c.avgFmr.br2)}/mo`).join("\n");
        if (data.counties.length > 20) text += `
_...and ${data.counties.length - 20} more_`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_get_county", {
    title: "Get County FMR Data",
    description: "Get all ZIP codes and FMR values for a county.",
    inputSchema: import_zod.z.object({
      county: import_zod.z.string().min(2).describe("County name"),
      state: import_zod.z.string().min(2).max(2).toUpperCase().describe("State code"),
      year: import_zod.z.number().int().optional()
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ county, state, year }) => {
    try {
      const data = await apiGet("/search", { state, county, year, limit: 100 });
      if (!data.success || !data.results?.length) {
        return { content: [{ type: "text", text: `No data for ${county} County, ${state}.` }] };
      }
      let text = `**FMR Data: ${county} County, ${state}** (${data.results.length} ZIPs)

`;
      for (const row of data.results) {
        text += `ZIP **${row.zipCode}** (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}
`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_get_city", {
    title: "Get City FMR Data",
    description: "Get FMR values for a specific city.",
    inputSchema: import_zod.z.object({
      city: import_zod.z.string().min(2).describe("City name"),
      state: import_zod.z.string().min(2).max(2).toUpperCase().describe("State code"),
      year: import_zod.z.number().int().optional()
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ city, state, year }) => {
    try {
      const data = await apiGet(`/city/${encodeURIComponent(city)}/${state}`, year ? { year } : void 0);
      if (!data.success || !data.zipCodes?.length) {
        return { content: [{ type: "text", text: `No data for ${city}, ${state}.` }] };
      }
      const ci = data.cityInfo;
      let text = `**FMR Data: ${ci?.city || city}, ${ci?.stateAbbr || state}** (${data.zipCodes.length} ZIPs)

`;
      if (data.fmrData?.length) {
        for (const row of data.fmrData) {
          text += `ZIP **${row.zipCode}** (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}
`;
        }
      } else {
        text += `ZIP codes: ${data.zipCodes.join(", ")}`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_autocomplete", {
    title: "Autocomplete ZIP/City/County",
    description: "Autocomplete suggestions for ZIP codes, cities, or counties.",
    inputSchema: import_zod.z.object({
      query: import_zod.z.string().min(1).describe("Search query"),
      type: import_zod.z.enum(["zip", "city", "county"]).optional()
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ query, type }) => {
    try {
      const data = await apiGet("/autocomplete", { q: query, type });
      if (!data.success || !data.results?.length) {
        return { content: [{ type: "text", text: `No suggestions for "${query}".` }] };
      }
      let text = `**Autocomplete: "${query}"** (${data.results.length} results)

`;
      text += data.results.map((s) => `- ${s.label} (${s.type})`).join("\n");
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_historical_trends", {
    title: "Historical FMR Trends",
    description: "Year-over-year FMR history for a ZIP code.",
    inputSchema: import_zod.z.object({
      zip_code: import_zod.z.string().min(5).max(5).regex(/^\d{5}$/).describe("5-digit ZIP")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ zip_code }) => {
    try {
      const data = await apiGet(`/lookup/${zip_code}`);
      if (!data.success || !data.results?.length) {
        return { content: [{ type: "text", text: `No history for ZIP ${zip_code}.` }] };
      }
      const rows = data.results.sort((a, b) => a.year - b.year);
      const first = rows[0];
      const location = [data.city, first.county, first.state].filter(Boolean).join(", ");
      let text = `**Historical FMR: ZIP ${zip_code}** \u2014 ${location}

`;
      text += "| Year | Studio | 1BR | 2BR | 3BR | 4BR |\n|------|--------|-----|-----|-----|-----|\n";
      for (const row of rows) {
        const bs = row.bedroomSizes;
        text += `| FY${row.year} | ${bs.studio ? "$" + bs.studio : "-"} | ${bs.oneBedroom ? "$" + bs.oneBedroom : "-"} | ${bs.twoBedroom ? "$" + bs.twoBedroom : "-"} | ${bs.threeBedroom ? "$" + bs.threeBedroom : "-"} | ${bs.fourBedroom ? "$" + bs.fourBedroom : "-"} |
`;
      }
      if (rows.length >= 2) {
        const o = rows[0].bedroomSizes, n = rows[rows.length - 1].bedroomSizes;
        if (o.twoBedroom && n.twoBedroom) {
          const c = n.twoBedroom - o.twoBedroom;
          text += `
2BR change FY${rows[0].year}\u2192FY${rows[rows.length - 1].year}: ${c >= 0 ? "+" : ""}$${c}/mo (${(c / o.twoBedroom * 100).toFixed(1)}%)`;
        }
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_list_glossary", {
    title: "List HUD Glossary Terms",
    description: "List all Section 8 / HUD glossary terms.",
    inputSchema: import_zod.z.object({}).strict(),
    annotations: { readOnlyHint: true }
  }, async () => {
    try {
      const data = await apiGet("/glossary");
      if (!data.success || !data.terms?.length) {
        return { content: [{ type: "text", text: "No glossary terms." }] };
      }
      const byCategory = {};
      for (const t of data.terms) {
        if (!byCategory[t.category]) byCategory[t.category] = [];
        byCategory[t.category].push(t);
      }
      let text = `**Section 8 / HUD Glossary** (${data.terms.length} terms)

`;
      for (const [cat, terms] of Object.entries(byCategory)) {
        text += `**${cat}**
`;
        text += terms.map((t) => `- **${t.term}**: ${t.shortDefinition}`).join("\n");
        text += "\n\n";
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  server.registerTool("fmr_get_glossary_term", {
    title: "Get Glossary Term",
    description: "Full definition for a Section 8 / HUD term. Slugs: fair-market-rent, section-8, housing-choice-voucher, hud, safmr, payment-standard, utility-allowance, housing-authority, rent-reasonableness, housing-assistance-payment, income-limits, tenant-based-rental-assistance, project-based-voucher, voucher-portability, total-tenant-payment, housing-quality-standards, waiting-list, area-median-income, annual-adjustment-factor, landlord-section-8",
    inputSchema: import_zod.z.object({
      slug: import_zod.z.string().min(2).describe('Term slug, e.g. "fair-market-rent"')
    }).strict(),
    annotations: { readOnlyHint: true }
  }, async ({ slug }) => {
    try {
      const data = await apiGet(`/glossary/${slug}`);
      if (!data.success || !data.term) {
        return { content: [{ type: "text", text: `Term "${slug}" not found.` }] };
      }
      const t = data.term;
      const plainDef = t.fullDefinition.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      let text = `**${t.term}**
_${t.category}_

${plainDef}

`;
      if (t.faqItems?.length) {
        text += "**FAQ:**\n\n";
        for (const faq of t.faqItems) {
          text += `**Q: ${faq.question}**
A: ${faq.answer}

`;
        }
      }
      if (t.relatedTerms?.length) {
        text += `**Related:** ${t.relatedTerms.join(", ")}`;
      }
      return { content: [{ type: "text", text: text.trim() }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }] };
    }
  });
  return server;
}
var httpServer = import_node_http.default.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, mcp-session-id");
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  if (req.url !== "/mcp") {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const transport = new import_streamableHttp.StreamableHTTPServerTransport({
    sessionIdGenerator: void 0
    // stateless mode
  });
  const mcpServer = createMcpServer();
  await mcpServer.connect(transport);
  await transport.handleRequest(req, res);
});
httpServer.listen(PORT, () => {
  console.log(`FMR8 MCP HTTP Server running on port ${PORT}`);
  console.log(`Endpoint: http://localhost:${PORT}/mcp`);
});
