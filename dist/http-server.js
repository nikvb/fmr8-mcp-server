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
var import_streamableHttp = require("@modelcontextprotocol/sdk/server/streamableHttp.js");

// src/tools.ts
var import_mcp = require("@modelcontextprotocol/sdk/server/mcp.js");
var import_axios = __toESM(require("axios"));
var import_zod = require("zod");
var apiBase = () => process.env.FMR_API_BASE || "https://fmr8.com/api/fmr";
var apiRoot = () => process.env.FMR8_API_ROOT || apiBase().replace(/\/fmr\/?$/, "");
var AUTH_HELP = 'This tool needs an fmr8 Pro API key. Create one at https://fmr8.com/account (Pro membership required), then connect with it, e.g. `claude mcp add --transport http fmr8 https://fmr8.com/mcp --header "Authorization: Bearer <key>"`.';
var AUTH_REJECTED = 'The fmr8 API key you connected with was not accepted: it is invalid or revoked, or the account has no active Pro membership. Check or create a key at https://fmr8.com/account (Pro required) and reconnect with `--header "Authorization: Bearer <key>"`.';
function describeError(err, hasKey) {
  if (import_axios.default.isAxiosError(err)) {
    const s = err.response?.status;
    if (s === 401 || s === 402 || s === 403) return hasKey ? AUTH_REJECTED : AUTH_HELP;
    if (s === 429) return "Rate limit reached for your fmr8 API key. Wait a minute and try again.";
    if (s === 404) return "Not found.";
    const msg = err.response?.data?.error;
    if (s) return `fmr8 API returned HTTP ${s}${typeof msg === "string" ? `: ${msg}` : ""}.`;
    if (err.code === "ECONNABORTED") return "The fmr8 API timed out. Try again.";
  }
  return err instanceof Error ? err.message : String(err);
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
function textResult(text) {
  return { content: [{ type: "text", text }] };
}
function createMcpServer(version, auth = {}) {
  const server = new import_mcp.McpServer({ name: "fmr8-mcp-server", version });
  const headers = {};
  if (auth.serviceToken) headers["x-fmr8-service-token"] = auth.serviceToken;
  else if (auth.apiKey) headers["x-api-key"] = auth.apiKey;
  const hasKey = !!(auth.apiKey || auth.serviceToken);
  const api = import_axios.default.create({ timeout: 15e3, headers });
  async function apiGet(path, params) {
    const { data } = await api.get(apiBase() + path, { params });
    return data;
  }
  async function proGet(path, params) {
    const { data } = await api.get(apiRoot() + path, { params });
    return data;
  }
  const formatError = (err) => describeError(err, hasKey);
  server.registerTool("fmr_lookup_zip", {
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
  }, async ({ zip_code, year }) => {
    try {
      const data = await apiGet(`/lookup/${zip_code}`, year ? { year } : void 0);
      if (!data.success || !data.results?.length) {
        return textResult(`No FMR data found for ZIP code ${zip_code}${year ? ` in year ${year}` : ""}. Try a nearby ZIP or check if the ZIP code is valid.`);
      }
      const first = data.results[0];
      const location = [data.city, first.county, first.state].filter(Boolean).join(", ");
      let text = `**FMR Data for ZIP ${zip_code}** \u2014 ${location}

`;
      for (const row of data.results) {
        text += `**FY${row.year}**: ${formatBedrooms(row.bedroomSizes)}
`;
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error looking up ZIP ${zip_code}: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_search", {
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
  }, async ({ state, county, year, limit }) => {
    try {
      const data = await apiGet("/search", { state, county, year, limit });
      if (!data.success || !data.results?.length) {
        return textResult("No FMR records found for the given filters. Try adjusting state, county, or year.");
      }
      let text = `**FMR Search Results** (${data.results.length} records)

`;
      for (const row of data.results) {
        text += `ZIP **${row.zipCode}** \u2014 ${row.county}, ${row.state} (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}
`;
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error searching FMR records: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_list_states", {
    title: "List All States with FMR Data",
    description: `Returns a list of all US states that have FMR data in the database.

Use this tool when someone asks:
- "Which states have Section 8 data?"
- "List all states with fair market rent info"`,
    inputSchema: import_zod.z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async () => {
    try {
      const data = await apiGet("/states");
      if (!data.success || !data.states?.length) {
        return textResult("No state data available.");
      }
      return textResult(`**States with FMR Data** (${data.states.length} states)

${data.states.join(", ")}`);
    } catch (err) {
      return textResult(`Error listing states: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_get_state", {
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
  }, async ({ state, year }) => {
    try {
      const data = await apiGet(`/state/${state}`, year ? { year } : void 0);
      if (!data.success) {
        return textResult(`No data found for state ${state}. Use the 2-letter abbreviation (e.g., "CA", "NY").`);
      }
      let text = `**FMR Overview: ${state}**

`;
      if (data.aggregate) {
        const a = data.aggregate;
        text += `**Summary**: ${a.zipCount} ZIP codes | ${a.countyCount} counties | Avg 2BR: $${a.avgFmr.br2}/mo | Range: $${a.fmrRange.min}--$${a.fmrRange.max}/mo

`;
      }
      if (data.counties?.length) {
        text += `**Counties** (${data.counties.length}):
`;
        text += data.counties.slice(0, 20).map((c) => `- ${c.county}: ${c.zipCount} ZIPs, avg 2BR $${Math.round(c.avgFmr.br2)}/mo`).join("\n");
        if (data.counties.length > 20) {
          text += `
_...and ${data.counties.length - 20} more counties_`;
        }
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error fetching state data for ${state}: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_get_county", {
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
  }, async ({ county, state, year }) => {
    try {
      const data = await apiGet("/search", { state, county, year, limit: 100 });
      if (!data.success || !data.results?.length) {
        return textResult(`No FMR data found for ${county} County, ${state}.`);
      }
      let text = `**FMR Data: ${county} County, ${state}** (${data.results.length} ZIP codes)

`;
      for (const row of data.results) {
        text += `ZIP **${row.zipCode}** (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}
`;
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error fetching county data: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_get_city", {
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
  }, async ({ city, state, year }) => {
    try {
      const data = await apiGet(`/city/${encodeURIComponent(city)}/${state}`, year ? { year } : void 0);
      if (!data.success || !data.zipCodes?.length) {
        return textResult(`No FMR data found for ${city}, ${state}. Try searching by ZIP code or county instead.`);
      }
      const ci = data.cityInfo;
      let text = `**FMR Data: ${ci?.city || city}, ${ci?.stateAbbr || state}** (${ci?.county ? ci.county + " County, " : ""}${data.zipCodes.length} ZIP codes)

`;
      if (data.fmrData?.length) {
        for (const row of data.fmrData) {
          text += `ZIP **${row.zipCode}** (FY${row.year}): ${formatBedrooms(row.bedroomSizes)}
`;
        }
      } else {
        text += `ZIP codes: ${data.zipCodes.join(", ")}`;
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error fetching city data for ${city}, ${state}: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_autocomplete", {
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
  }, async ({ query, type }) => {
    try {
      const data = await apiGet("/autocomplete", { q: query, type });
      if (!data.success || !data.results?.length) {
        return textResult(`No suggestions found for "${query}". Try a different spelling or more characters.`);
      }
      let text = `**Autocomplete results for "${query}"** (${data.results.length} suggestions):

`;
      text += data.results.map((s) => `- ${s.label} (${s.type})`).join("\n");
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error in autocomplete for "${query}": ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_historical_trends", {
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
  }, async ({ zip_code }) => {
    try {
      const data = await apiGet(`/lookup/${zip_code}`);
      if (!data.success || !data.results?.length) {
        return textResult(`No historical FMR data found for ZIP ${zip_code}.`);
      }
      const rows = data.results.sort((a, b) => a.year - b.year);
      const first = rows[0];
      const location = [data.city, first.county, first.state].filter(Boolean).join(", ");
      let text = `**Historical FMR Trends: ZIP ${zip_code}** \u2014 ${location}

`;
      text += "| Year | Studio | 1BR | 2BR | 3BR | 4BR |\n";
      text += "|------|--------|-----|-----|-----|-----|\n";
      for (const row of rows) {
        const bs = row.bedroomSizes;
        text += `| FY${row.year} | ${bs.studio ? "$" + bs.studio : "-"} | ${bs.oneBedroom ? "$" + bs.oneBedroom : "-"} | ${bs.twoBedroom ? "$" + bs.twoBedroom : "-"} | ${bs.threeBedroom ? "$" + bs.threeBedroom : "-"} | ${bs.fourBedroom ? "$" + bs.fourBedroom : "-"} |
`;
      }
      if (rows.length >= 2) {
        const oldest = rows[0].bedroomSizes;
        const newest = rows[rows.length - 1].bedroomSizes;
        if (oldest.twoBedroom && newest.twoBedroom) {
          const change = newest.twoBedroom - oldest.twoBedroom;
          const pct = (change / oldest.twoBedroom * 100).toFixed(1);
          text += `
2BR change FY${rows[0].year}-->FY${rows[rows.length - 1].year}: ${change >= 0 ? "+" : ""}$${change}/mo (${change >= 0 ? "+" : ""}${pct}%)`;
        }
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error fetching trends for ZIP ${zip_code}: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_zip_stats", {
    title: "Get Area Statistics for a ZIP Code",
    description: `Get demographic, housing market, and Section 8 administration statistics for a ZIP code \u2014 population, median household income, renter percentage, occupancy rate, Zillow home values and observed market rent, Redfin sale-market stats (median sale price, days on market, inventory, sale-to-list ratio), and the local public housing authority that serves the area. Complements fmr_lookup_zip (which only returns rent limits) with surrounding area context.

Use this tool when someone asks:
- "What's the population/median income in ZIP [zip]?"
- "What percentage of people rent in [area]?"
- "What are home values like in [zip]?"
- "What's the actual market rent (not just FMR) in [zip]?"
- "How's the sale market in [zip] \u2014 days on market, sale-to-list ratio?"
- "Which housing authority serves ZIP [zip]?"
- "Give me stats on [zip]"`,
    inputSchema: import_zod.z.object({
      zip_code: import_zod.z.string().min(5).max(5).regex(/^\d{5}$/, "Must be a 5-digit ZIP code").describe('5-digit US ZIP code, e.g. "90210"')
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ zip_code }) => {
    try {
      const data = await apiGet(`/lookup/${zip_code}`);
      if (!data.success || !data.results?.length) {
        return textResult(`No data found for ZIP code ${zip_code}. Try a nearby ZIP or check if the ZIP code is valid.`);
      }
      const first = data.results[0];
      const location = [data.city, first.county, first.state].filter(Boolean).join(", ");
      let text = `**Area Stats for ZIP ${zip_code}** \u2014 ${location}

`;
      const c = data.censusDemographics;
      if (c) {
        text += `**Demographics (Census ACS, ${c.dataYear})**
`;
        text += `- Population: ${c.population.toLocaleString()}
`;
        text += `- Median household income: $${c.medianIncome.toLocaleString()}
`;
        text += `- Housing units: ${c.housingUnits.toLocaleString()} (${c.occupiedUnits.toLocaleString()} occupied, ${c.vacantUnits.toLocaleString()} vacant)
`;
        text += `- Occupancy rate: ${c.occupancyRate.toFixed(1)}%
`;
        text += `- Renter-occupied: ${c.renterPercentage.toFixed(1)}% (${c.renterOccupied.toLocaleString()} of ${c.occupiedUnits.toLocaleString()} occupied units)

`;
      } else {
        text += `**Demographics:** No Census data available for this ZIP.

`;
      }
      const z2 = data.zillowPricing;
      const zRows = z2 ? [["1BR", z2.br1], ["2BR", z2.br2], ["3BR", z2.br3], ["4BR", z2.br4], ["5BR", z2.br5]] : [];
      const zHasData = zRows.some(([, v]) => v != null);
      if (data.gated?.length) {
        text += `**Market data:** Zillow home values, Zillow rent index and Redfin sale stats are hidden without an fmr8 account. Connect with your fmr8 API key (https://fmr8.com/account) to include them: --header "Authorization: Bearer <key>".

`;
      } else if (z2 && zHasData) {
        text += `**Zillow Home Values (as of ${z2.dataMonth})**
`;
        text += zRows.filter(([, v]) => v != null).map(([l, v]) => `${l}: $${v.toLocaleString()}`).join(" | ") + "\n\n";
      } else {
        text += `**Zillow Home Values:** No data available for this ZIP.

`;
      }
      const zr = data.zillowMarketRent;
      if (zr) {
        text += `**Zillow Observed Rent Index (as of ${zr.dataMonth.slice(0, 10)})**
`;
        text += `Blended market rent (all bedroom sizes): $${zr.rent.toLocaleString()}/mo

`;
      }
      const rf = data.redfinMarketStats;
      if (rf) {
        text += `**Redfin Sale Market (period ending ${rf.periodEnd.slice(0, 10)}, all residential)**
`;
        const parts = [];
        if (rf.medianSalePrice != null) parts.push(`Median sale price: $${rf.medianSalePrice.toLocaleString()}${rf.medianSalePriceYoy != null ? ` (${rf.medianSalePriceYoy >= 0 ? "+" : ""}${rf.medianSalePriceYoy}% YoY)` : ""}`);
        if (rf.homesSold != null) parts.push(`Homes sold: ${rf.homesSold}`);
        if (rf.medianDaysOnMarket != null) parts.push(`Median days on market: ${rf.medianDaysOnMarket}`);
        if (rf.inventory != null) parts.push(`Active inventory: ${rf.inventory}`);
        if (rf.monthsOfSupply != null) parts.push(`Months of supply: ${rf.monthsOfSupply}`);
        if (rf.avgSaleToListRatio != null) parts.push(`Avg sale-to-list ratio: ${rf.avgSaleToListRatio}%`);
        text += parts.join(" | ") + "\n\n";
      }
      const pha = data.housingAuthority;
      if (pha) {
        text += `**Housing Authority:** ${pha.name} (${pha.state})`;
        if (pha.servingCount > 1) text += ` \u2014 ${pha.servingCount} authorities serve this ZIP; showing the largest by voucher count`;
        text += `
More info: https://fmr8.com/housing-authority/${pha.state}/${pha.slug}`;
      } else {
        text += `**Housing Authority:** No PHA data found for this ZIP.`;
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error fetching stats for ZIP ${zip_code}: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_list_glossary", {
    title: "List Section 8 / HUD Glossary Terms",
    description: `List all Section 8 and HUD glossary terms available in the knowledge base, grouped by category. Use this to discover what terms you can look up in detail.

Use this tool when someone asks:
- "What Section 8 terms are defined?"
- "Give me a list of HUD terminology"`,
    inputSchema: import_zod.z.object({}).strict(),
    annotations: { readOnlyHint: true }
  }, async () => {
    try {
      const data = await apiGet("/glossary");
      if (!data.success || !data.terms?.length) {
        return textResult("No glossary terms available.");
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
      text += "_Use `fmr_get_glossary_term` with a slug to get the full definition._";
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error listing glossary: ${formatError(err)}`);
    }
  });
  server.registerTool("fmr_get_glossary_term", {
    title: "Get Glossary Term Definition",
    description: `Get the full definition, FAQs, and related terms for a Section 8 / HUD glossary term.

Use this tool when someone asks:
- "What is Fair Market Rent?"
- "Explain Housing Choice Voucher"
- "What does SAFMR mean?"
- "How does the payment standard work?"

Available term slugs include: fair-market-rent, section-8, housing-choice-voucher, hud, safmr, payment-standard, utility-allowance, housing-authority, rent-reasonableness, housing-assistance-payment, income-limits, tenant-based-rental-assistance, project-based-voucher, voucher-portability, total-tenant-payment, housing-quality-standards, waiting-list, area-median-income, annual-adjustment-factor, landlord-section-8`,
    inputSchema: import_zod.z.object({
      slug: import_zod.z.string().min(2).regex(/^[a-z0-9-]+$/, "Slug must contain only lowercase letters, numbers, and hyphens").describe('Term slug, e.g. "fair-market-rent", "section-8", "safmr"')
    }).strict(),
    annotations: { readOnlyHint: true }
  }, async ({ slug }) => {
    try {
      const data = await apiGet(`/glossary/${slug}`);
      if (!data.success || !data.term) {
        return textResult(`Term "${slug}" not found. Use \`fmr_list_glossary\` to see available terms.`);
      }
      const t = data.term;
      const plainDef = t.fullDefinition.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      let text = `**${t.term}**
_Category: ${t.category}_

`;
      text += `${plainDef}

`;
      if (t.faqItems?.length) {
        text += "**Frequently Asked Questions:**\n\n";
        for (const faq of t.faqItems) {
          text += `**Q: ${faq.question}**
A: ${faq.answer}

`;
        }
      }
      if (t.relatedTerms?.length) {
        text += `**Related Terms:** ${t.relatedTerms.join(", ")}`;
      }
      return textResult(text.trim());
    } catch (err) {
      return textResult(`Error fetching glossary term "${slug}": ${formatError(err)}`);
    }
  });
  registerPropertyTools(server, { proGet, hasKey, formatError });
  return server;
}
var zipStr = import_zod.z.string().regex(/^\d{5}$/, "Must be a 5-digit ZIP code");
var n = (v) => {
  if (v == null || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
var usd = (v) => {
  const x = n(v);
  return x == null ? "-" : `${x < 0 ? "-" : ""}$${Math.round(Math.abs(x)).toLocaleString("en-US")}`;
};
var day = (v) => v ? String(v).slice(0, 10) : null;
var keyToAddress = (k) => k ? String(k).split("|")[0].replace(/\b\w/g, (c) => c.toUpperCase()) : null;
var join = (parts, sep = " | ") => parts.filter(Boolean).join(sep);
var bedBath = (r) => join([r.beds != null ? `${r.beds}bd` : null, r.baths != null ? `${n(r.baths)}ba` : null], "/");
function registerPropertyTools(server, { proGet, hasKey, formatError }) {
  const guard = () => hasKey ? null : textResult(AUTH_HELP);
  const fail = (what, err) => textResult(`${what}: ${formatError(err)}`);
  server.registerTool("search_properties", {
    title: "Search Property Records (Pro)",
    description: `Search fmr8's property records by ZIP code: homes for sale (with Section 8 grade, BRRRR numbers and photo-based condition), recent sales (sold comps), or for-rent listings. Requires an fmr8 Pro API key.

Use this tool when someone asks:
- "Show me houses for sale under $100k in 48341"
- "What sold in ZIP 48341 in the last 90 days?"
- "Find 3-bedroom rentals listed in 44105"
- "Which listings in 44105 have the best rent-to-price ratio?"

Each for-sale result includes source + source_id, and each sale includes property_id; pass them to get_property for full details.`,
    inputSchema: import_zod.z.object({
      zip: import_zod.z.string().regex(/^\d{5}(\s*,\s*\d{5}){0,24}$/, "One 5-digit ZIP or up to 25 comma-separated").describe('5-digit ZIP, or up to 25 comma-separated, e.g. "48341" or "48341,48342"'),
      status: import_zod.z.enum(["active", "for_sale", "pending", "contingent", "sold", "rent", "all"]).default("active").describe("active (for sale + pending + contingent, default), for_sale, pending, contingent, sold (recent sales), rent (for-rent listings), all"),
      min_price: import_zod.z.number().nonnegative().optional().describe("Minimum price (list, sold, or monthly rent depending on status)"),
      max_price: import_zod.z.number().nonnegative().optional().describe("Maximum price (list, sold, or monthly rent depending on status)"),
      beds_min: import_zod.z.number().int().min(0).max(20).optional(),
      beds_max: import_zod.z.number().int().min(0).max(20).optional(),
      baths_min: import_zod.z.number().min(0).max(20).optional(),
      sqft_min: import_zod.z.number().int().min(0).optional(),
      sqft_max: import_zod.z.number().int().min(0).optional(),
      type: import_zod.z.enum(["sfr", "condo", "multi", "mobile"]).optional().describe("sfr (single family), condo (incl. townhouse/co-op), multi (2-4 units, apartments), mobile"),
      days: import_zod.z.number().int().min(1).max(730).optional().describe("Only records listed (or sold, for status=sold) within this many days"),
      sort: import_zod.z.enum(["newest", "price_asc", "price_desc", "rent_price"]).default("newest").describe("rent_price = highest FMR-rent-to-price ratio first (for-sale only)"),
      limit: import_zod.z.number().int().min(1).max(50).default(20).describe("Results per page (1-50, default 20)"),
      page: import_zod.z.number().int().min(1).default(1)
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async (args) => {
    const g = guard();
    if (g) return g;
    try {
      const data = await proGet(
        "/properties/search",
        { ...args, zip: args.zip.replace(/\s+/g, "") }
      );
      const label = {
        active: "for sale (active, pending, contingent)",
        for_sale: "for sale",
        pending: "pending",
        contingent: "contingent",
        sold: "sold",
        rent: "for rent",
        all: "for sale (all active statuses)"
      }[args.status];
      if (!data.results?.length) {
        return textResult(`No properties ${label} in ${data.zips.join(", ")} match those filters (${data.total} total before paging).`);
      }
      const from = (data.page - 1) * data.limit + 1;
      let text = `**Properties ${label} in ${data.zips.join(", ")}**: ${data.total} match, showing ${from}-${from + data.results.length - 1}`;
      if (from + data.results.length - 1 < data.total) text += ` (use page=${data.page + 1} for more)`;
      text += "\n\n";
      data.results.forEach((r, i) => {
        const d = r.details || {};
        const link = d.url || r.property_url;
        if (args.status === "sold") {
          text += `${from + i}. **${keyToAddress(r.property_key) || "Address n/a"}, ${r.zip_code}**: sold ${usd(r.sold_price)} on ${r.sold_date}${r.list_price ? ` (list ${usd(r.list_price)})` : ""}
`;
          text += `   ${join([
            bedBath(r),
            r.sqft ? `${r.sqft} sqft` : null,
            r.price_per_sqft ? `$${n(r.price_per_sqft)}/sqft` : null,
            r.year_built ? `built ${r.year_built}` : null,
            r.style,
            r.days_on_market != null ? `${r.days_on_market} days on market` : null
          ])}
`;
          text += `   property_id: ${r.property_id}${link ? ` | ${link}` : ""}
`;
        } else if (args.status === "rent") {
          const rent = r.rent != null ? `${usd(r.rent)}/mo` : r.rent_min != null ? `${usd(r.rent_min)}-${usd(r.rent_max)}/mo` : "rent n/a";
          text += `${from + i}. **${join([r.street, r.unit], " ")}, ${r.city || ""} ${r.state || ""} ${r.zip_code}**: ${rent}
`;
          text += `   ${join([bedBath(r), r.sqft ? `${r.sqft} sqft` : null, r.property_type, r.list_date ? `listed ${r.list_date}` : null])}
`;
          if (link) text += `   ${link}
`;
        } else {
          text += `${from + i}. **${r.street || "Address n/a"}, ${r.city || ""} ${r.state || ""} ${r.zip_code}**: ${usd(r.list_price)} (${r.status})
`;
          text += `   ${join([
            bedBath(r),
            r.sqft ? `${r.sqft} sqft` : null,
            r.year_built ? `built ${r.year_built}` : null,
            r.property_type,
            r.list_date ? `listed ${r.list_date}` : null
          ])}
`;
          const score = join([
            r.s8_grade ? `S8 grade ${r.s8_grade}` : null,
            r.matched_fmr ? `FMR ${usd(r.matched_fmr)}/mo` : null,
            r.one_pct != null ? `rent/price ${n(r.one_pct)}%` : null
          ]);
          const brrrr = r.brrrr_arv != null ? `BRRRR: ARV ${usd(r.brrrr_arv)}, rehab ${usd(r.brrrr_rehab)}, cash left ${usd(r.brrrr_cash_left)}, cash flow ${usd(r.brrrr_cashflow)}/mo (${r.brrrr_pass ? "pass" : "fail"})` : null;
          const cond = r.condition ? `photo condition: ${r.condition}${r.rehab_estimate != null ? `, rehab est ${usd(r.rehab_estimate)}` : ""}` : null;
          const line = join([score, brrrr, cond]);
          if (line) text += `   ${line}
`;
          text += `   source: ${r.source}, source_id: ${r.source_id}${link ? ` | ${link}` : ""}
`;
        }
      });
      return textResult(text.trim());
    } catch (err) {
      return fail("Property search failed", err);
    }
  });
  server.registerTool("get_property", {
    title: "Get Property Details (Pro)",
    description: `Get the full fmr8 record for one property: a for-sale listing (pass source + source_id from search_properties) or a sold home (pass property_id). Returns key facts, Section 8 score, BRRRR numbers (ARV, rehab, cash left, cash flow), photo-based condition and rehab estimate, first photos, listing agent and link. Requires an fmr8 Pro API key.

Use this tool when someone asks:
- "Tell me more about the listing at 31 Edward St"
- "What condition is this house in, and what would rehab cost?"
- "Show me photos and the agent for that listing"
- "Give me the details on that sold comp"`,
    inputSchema: import_zod.z.object({
      source: import_zod.z.string().min(1).max(40).optional().describe('Listing source from search_properties, e.g. "realtor"'),
      source_id: import_zod.z.string().min(1).max(80).optional().describe("Listing source_id from search_properties"),
      property_id: import_zod.z.string().min(1).max(80).optional().describe("Sold-home property_id from search_properties (status=sold) or property_history")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ source, source_id, property_id }) => {
    const g = guard();
    if (g) return g;
    const isListing = !!(source && source_id);
    if (!isListing && !property_id) return textResult("Pass either source + source_id (a listing) or property_id (a sold home).");
    try {
      if (isListing) {
        const d2 = await proGet(
          `/properties/listing/${encodeURIComponent(source)}/${encodeURIComponent(source_id)}`
        );
        return textResult(formatListing(d2));
      }
      const d = await proGet(`/properties/sold/${encodeURIComponent(property_id)}`);
      return textResult(formatSale(d));
    } catch (err) {
      return fail("Property lookup failed", err);
    }
  });
  server.registerTool("property_history", {
    title: "Property History by Address (Pro)",
    description: `Every listing and sale fmr8 has for one street address, plus Zestimate / Realtor.com estimate snapshots when available. Requires an fmr8 Pro API key.

Use this tool when someone asks:
- "Has 247 Lasseigne St, 48341 sold before, and for how much?"
- "What's the listing history of this address?"
- "Was this house flipped recently?"`,
    inputSchema: import_zod.z.object({
      street: import_zod.z.string().min(3).max(120).describe('Street address without city/state, e.g. "247 Lasseigne St"'),
      zip: zipStr.describe("5-digit ZIP code"),
      unit: import_zod.z.string().max(20).optional().describe('Unit or apartment, e.g. "Apt 1T"')
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ street, zip, unit }) => {
    const g = guard();
    if (g) return g;
    try {
      const d = await proGet(
        "/properties/address",
        { street, zip, unit }
      );
      const addr = `${keyToAddress(d.propertyKey) || street}, ${zip}`;
      if (!d.listings.length && !d.sales.length && !d.siteEstimates.length) {
        return textResult(`No listings or sales on record for ${addr}. Check the spelling (e.g. "St" vs "Street") or the unit.`);
      }
      let text = `**History for ${addr}**

`;
      text += `**Sales** (${d.sales.length})
`;
      text += d.sales.length ? d.sales.map((s) => `- ${s.sold_date}: sold ${usd(s.sold_price)}${s.list_price ? ` (list ${usd(s.list_price)})` : ""} | ${join([bedBath(s), s.sqft ? `${s.sqft} sqft` : null, s.year_built ? `built ${s.year_built}` : null])} | property_id ${s.property_id}`).join("\n") : "- none on record";
      text += `

**Listings** (${d.listings.length})
`;
      text += d.listings.length ? d.listings.map((l) => `- ${day(l.first_seen_at)} to ${day(l.last_seen_at)}: ${l.status}${l.is_active ? " (active)" : ""}, list ${usd(l.list_price)} | ${join([
        bedBath(l),
        l.sqft ? `${l.sqft} sqft` : null,
        l.s8_grade ? `S8 ${l.s8_grade}` : null,
        l.brrrr_arv ? `ARV ${usd(l.brrrr_arv)}` : null,
        l.condition ? `condition ${l.condition}` : null,
        l.rehab_estimate ? `rehab ${usd(l.rehab_estimate)}` : null
      ])} | source ${l.source}, source_id ${l.source_id}`).join("\n") : "- none on record";
      if (d.siteEstimates.length) {
        text += `

**Estimate snapshots**
` + d.siteEstimates.map((e) => `- ${day(e.seen_on)} ${e.site}: ${join([
          e.zestimate ? `Zestimate ${usd(e.zestimate)}` : null,
          e.rent_zestimate ? `Rent Zestimate ${usd(e.rent_zestimate)}/mo` : null,
          e.realtor_estimate ? `Realtor.com ${usd(e.realtor_estimate)}` : null
        ])}`).join("\n");
      }
      return textResult(text.trim());
    } catch (err) {
      return fail("Property history failed", err);
    }
  });
  server.registerTool("rent_comps", {
    title: "Market Rent Comps vs FMR (Pro)",
    description: `Market rent by bedroom count from active for-rent listings in a ZIP (25th percentile, median, 75th percentile, listing count) compared with the HUD Fair Market Rent, with a verdict on whether a Section 8 voucher pays above or below market. Requires an fmr8 Pro API key.

Use this tool when someone asks:
- "What do 3-bedrooms actually rent for in 44105?"
- "Does Section 8 pay more than market rent in [zip]?"
- "Rent comps for a 2BR in 48341"`,
    inputSchema: import_zod.z.object({
      zip: zipStr.describe("5-digit ZIP code"),
      beds: import_zod.z.number().int().min(0).max(8).optional().describe("Only this bedroom count")
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async ({ zip, beds }) => {
    const g = guard();
    if (g) return g;
    try {
      const d = await proGet("/properties/rent-comps", { zip, beds });
      if (!d.byBedroom.length) return textResult(`No active for-rent listings in ${zip}${beds != null ? ` with ${beds} bedrooms` : ""}.`);
      let text = `**Rent comps for ${zip}** (${d.source}; FMR FY${d.fmrYear ?? "n/a"})

`;
      text += "| Beds | Listings | P25 | Median | P75 | FMR | FMR - median | Verdict |\n|---|---|---|---|---|---|---|---|\n";
      for (const b of d.byBedroom) {
        text += `| ${b.beds} | ${b.listings} | ${usd(b.rentP25)} | ${usd(b.rentMedian)} | ${usd(b.rentP75)} | ${usd(b.fmr)} | ${b.fmrMinusMarket == null ? "-" : (b.fmrMinusMarket >= 0 ? "+" : "") + usd(b.fmrMinusMarket)} | ${b.verdict ?? "-"} |
`;
      }
      text += "\nSmall listing counts (under 5) are noisy; treat those medians as a rough guide.";
      return textResult(text.trim());
    } catch (err) {
      return fail("Rent comps failed", err);
    }
  });
  server.registerTool("evaluate_deal", {
    title: "Evaluate a Deal: ARV, 70% Rule, BRRRR (Pro)",
    description: `Underwrite a property at a given price: ARV from recent sold comps (market and after-repair values, range, method, confidence), price as % of ARV with a 70%/75% rule verdict and max offers, BRRRR results for each rehab tier (turnkey, cosmetic, moderate, heavy) using the Section 8 payment standard or FMR as rent, and fmr8's photo-based condition read when the address matches a listing. Requires an fmr8 Pro API key.

Use this tool when someone asks:
- "Is a 3-bed at 123 Main St, 48341 a good deal at $85,000?"
- "What's the ARV and max offer for this house?"
- "Does this duplex (3BR + 2BR units) work as a Section 8 BRRRR at $120k?"
- "How much would Section 8 pay on this property?"`,
    inputSchema: import_zod.z.object({
      zip: zipStr.describe("5-digit ZIP code"),
      price: import_zod.z.number().positive().describe("Purchase or list price in dollars"),
      beds: import_zod.z.number().int().min(0).max(20).describe("Total bedrooms"),
      baths: import_zod.z.number().min(0).max(20).optional(),
      sqft: import_zod.z.number().int().positive().optional().describe("Living area. Strongly improves ARV accuracy."),
      street: import_zod.z.string().max(120).optional().describe(`Street address, e.g. "31 Edward St". Excludes the subject's own sales from comps and matches fmr8 listing and photo-condition data.`),
      year: import_zod.z.number().int().min(1700).max(2100).optional().describe("Year built (sets the default rehab tier and lead-paint flag)"),
      type: import_zod.z.string().max(40).optional().describe('Property type, e.g. "SINGLE_FAMILY", "CONDO", "MULTI_FAMILY", "MOBILE"'),
      units: import_zod.z.string().regex(/^\d(\s*,\s*\d){0,7}$/, 'Comma-separated bedrooms per unit, e.g. "3,2"').optional().describe('Multi-unit only: bedrooms per unit, e.g. "3,2" for a duplex. Rent is summed per unit.')
    }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: true }
  }, async (args) => {
    const g = guard();
    if (g) return g;
    try {
      const d = await proGet("/ext/evaluate", { ...args, units: args.units?.replace(/\s+/g, "") });
      return textResult(formatEvaluation(d, args));
    } catch (err) {
      return fail("Deal evaluation failed", err);
    }
  });
}
function formatPhotoCondition(pc) {
  if (!pc?.condition) return "";
  const conf = n(pc.condition_confidence ?? pc.confidence);
  let t = `**Photo condition:** ${pc.condition}${conf != null ? ` (confidence ${Math.round(conf * 100)}%)` : ""}`;
  const est = n(pc.rehab_estimate ?? pc.rehabEstimate);
  if (est != null) t += ` | rehab est ${usd(est)} (${usd(pc.rehab_low ?? pc.rehabLow)}-${usd(pc.rehab_high ?? pc.rehabHigh)})`;
  t += "\n";
  const items = pc.rehab_items ?? pc.rehabItems;
  if (items?.length) t += `- Rehab items: ${items.map((s) => s.replace(/_/g, " ")).join(", ")}
`;
  if (pc.vacancy) t += `- Occupancy: ${pc.vacancy}
`;
  const missing = pc.missing_appliances ?? pc.missingAppliances;
  if (missing?.length) t += `- Missing appliances: ${missing.join(", ")}
`;
  const notes = pc.photoNotes ?? (pc.notes || []).map((x) => ({ photo: x.reason, note: x.note }));
  for (const x of notes.slice(0, 3)) {
    const note = String(x.note || "").replace(/\s+/g, " ").trim();
    t += `- ${x.photo}: ${note.length > 180 ? note.slice(0, 177) + "..." : note}
`;
  }
  return t + "\n";
}
function formatPhotosAgentLink(details, photos, raw, rawHint) {
  let t = "";
  if (photos?.length) t += `**Photos** (${photos.length}, first ${Math.min(5, photos.length)}):
${photos.slice(0, 5).map((p) => `- ${p}`).join("\n")}

`;
  const ag = details?.agent;
  if (ag) {
    const phone = (raw?.agent_phones || []).find((p) => p?.primary)?.number || raw?.agent_phones?.[0]?.number;
    t += `**Agent:** ${join([ag.name, ag.office, phone], ", ")}
`;
  }
  if (details?.url) t += `**Link:** ${details.url}
`;
  const fields = raw ? Object.keys(raw).length : 0;
  if (fields) t += `
_Raw record has ${fields} fields (tax history, schools, MLS ids, etc.), available from ${rawHint}._`;
  return t;
}
function formatListing({ listing: l, details, photos, raw }) {
  const d = details || {};
  let t = `**${join([l.street, raw?.unit], " ")}, ${l.city} ${l.state} ${l.zip_code}**: ${usd(l.list_price)} (${l.status}${l.is_active ? "" : ", off market"})
`;
  t += join([
    bedBath(l),
    l.sqft ? `${l.sqft} sqft` : null,
    d.lotSqft ? `lot ${d.lotSqft} sqft` : null,
    l.year_built ? `built ${l.year_built}` : null,
    l.property_type,
    d.hoaFee ? `HOA ${usd(d.hoaFee)}/mo` : null,
    l.list_date ? `listed ${day(l.list_date)}` : null,
    d.daysOnMls != null ? `${d.daysOnMls} days on MLS` : null,
    d.county ? `${d.county} County` : null
  ]) + "\n\n";
  t += `**Section 8 score:** ${join([
    l.s8_grade ? `grade ${l.s8_grade}${l.s8_score ? ` (${n(l.s8_score)}/100)` : ""}` : "not scored",
    l.matched_fmr ? `FMR ${usd(l.matched_fmr)}/mo for ${l.matched_bedroom}BR` : null,
    l.one_pct != null ? `rent/price ${n(l.one_pct)}%` : null,
    l.cash_on_cash_20 != null ? `cash-on-cash ${n(l.cash_on_cash_20)}% at 20% down` : null,
    l.s8_units > 1 ? `${l.s8_units} units` : null
  ])}
`;
  if (l.brrrr_arv != null) {
    t += `**BRRRR:** ${join([
      `ARV ${usd(l.brrrr_arv)}`,
      `rehab ${usd(l.brrrr_rehab)}`,
      `all-in ${usd(l.brrrr_all_in)}`,
      `cash left ${usd(l.brrrr_cash_left)}`,
      `cash flow ${usd(l.brrrr_cashflow)}/mo`,
      `max offer ${usd(l.brrrr_max_offer)}`,
      l.brrrr_pass ? "PASS" : "fail"
    ])}
`;
    t += `- Rent used ${usd(l.brrrr_rent)}/mo (${l.brrrr_rent_source}); ${l.brrrr_comp_count ?? 0} sold comps${l.brrrr_flags ? `; flags: ${l.brrrr_flags.split(",").join(", ")}` : ""}
`;
  }
  const est = join([
    d.realtorEstimate ? `Realtor.com estimate ${usd(d.realtorEstimate)}` : null,
    d.assessedValue ? `assessed ${usd(d.assessedValue)}` : null,
    d.lastSoldPrice ? `last sold ${usd(d.lastSoldPrice)} on ${d.lastSoldDate}` : null
  ]);
  if (est) t += `**Value:** ${est}
`;
  const likely = (v) => (n(v) ?? 0) >= 0.5;
  const flags = join([
    likely(l.cond_as_is) && "as-is",
    likely(l.cond_investor_special) && "investor special",
    likely(l.cond_fire_water) && "fire/water damage",
    likely(l.cond_tenant_occupied) && "tenant occupied",
    likely(l.cond_s8_tenant) && "Section 8 tenant in place"
  ], ", ");
  const screen = join([
    l.cond_condition ? `listing text reads ${l.cond_condition}` : null,
    flags || null,
    l.jev_top_risk ? `top risk: ${l.jev_top_risk}` : null,
    l.jev_exit ? `suggested exit: ${l.jev_exit}` : null
  ]);
  if (screen) t += `**Screening:** ${screen}
`;
  t += "\n" + formatPhotoCondition(l.photo_condition);
  if (raw?.text) {
    const desc = String(raw.text).replace(/\s+/g, " ").trim();
    t += `**Description:** ${desc.length > 300 ? desc.slice(0, 297) + "..." : desc}

`;
  }
  t += formatPhotosAgentLink(d, photos, raw, `GET https://fmr8.com/api/properties/listing/${l.source}/${l.source_id}`);
  return t.trim();
}
function formatSale({ sale: s, details, photos, raw }) {
  const d = details || {};
  let t = `**${keyToAddress(s.property_key) || "Address n/a"}, ${s.zip_code}**: sold ${usd(s.sold_price)} on ${day(s.sold_date)}${s.list_price ? ` (list ${usd(s.list_price)})` : ""}
`;
  t += join([
    bedBath(s),
    s.sqft ? `${s.sqft} sqft` : null,
    s.lot_sqft ? `lot ${s.lot_sqft} sqft` : null,
    s.year_built ? `built ${s.year_built}` : null,
    s.style,
    s.price_per_sqft ? `$${n(s.price_per_sqft)}/sqft` : null,
    s.days_on_market != null ? `${s.days_on_market} days on market` : null,
    d.county ? `${d.county} County` : null
  ]) + "\n";
  const est = join([
    d.realtorEstimate ? `Realtor.com estimate ${usd(d.realtorEstimate)}` : null,
    d.assessedValue ? `assessed ${usd(d.assessedValue)}` : null,
    d.hoaFee ? `HOA ${usd(d.hoaFee)}/mo` : null
  ]);
  if (est) t += `**Value:** ${est}
`;
  t += "\n" + formatPhotosAgentLink(d, photos, raw, `GET https://fmr8.com/api/properties/sold/${s.property_id}`);
  return t.trim();
}
function formatEvaluation(d, a) {
  const verdicts = {
    under70: "at or under 70% of ARV (passes the 70% rule)",
    under75: "between 70% and 75% of ARV (tight; passes only a 75% rule)",
    over75: "over 75% of ARV (fails the 70% and 75% rules before rehab)",
    unknown: "unknown (no ARV)"
  };
  let t = `**Deal evaluation: ${a.street ? `${a.street}, ` : ""}${a.zip}** at ${usd(d.price ?? a.price)}, ${a.beds} bed

`;
  if (d.arv == null) {
    t += "**ARV:** not enough sold comps in the last 12 months, and no ZIP fallback (add sqft to enable it).\n";
  } else {
    t += `**ARV:** ${usd(d.arv)} used for the math | market ${usd(d.arvMarket)} | after-repair ${usd(d.arvAfterRepair)} | range ${usd(d.arvLow)}-${usd(d.arvHigh)}
`;
    t += `- Method ${d.arvMethod} (${d.arvBasis}), ${d.compCount} comps, confidence ${d.confidence}
`;
    t += `**Verdict:** price is ${d.pctOfArv}% of ARV, ${verdicts[d.verdict] || d.verdict}. Max offer before rehab: 70% ${usd(d.max70)}, 75% ${usd(d.max75)}
`;
  }
  t += `**Voucher rent:** ${join([
    d.fmrRent != null ? `FMR ${usd(d.fmrRent)}/mo (FY${d.fmrYear}, ${d.fmrBedrooms}BR)` : "no FMR",
    d.paymentStandard ? `payment standard ${usd(d.paymentStandard.amount)}/mo (PHA ${d.paymentStandard.phaCode}${d.paymentStandard.effectiveDate ? `, effective ${day(d.paymentStandard.effectiveDate)}` : ""})` : "no local payment standard on file"
  ])}
`;
  if (d.rentBreakdown?.length) {
    t += `- Units (${d.unitMix.join(" + ")} BR): ${d.rentBreakdown.map((u) => `${u.beds}BR ${usd(u.rent)} (${u.source})`).join(", ")}
`;
  }
  const b = d.brrrr;
  if (b) {
    t += `
**BRRRR** (rent ${usd(b.rent)}/mo from ${b.rentSource}, vacancy ${Math.round(b.vacancy * 1e3) / 10}%, 28% opex; refi 75% of ARV = ${usd(b.refi)} at ${b.rate}%, payment ${usd(b.payment)}/mo; cash flow ${usd(b.cashflow)}/mo${b.sqftEstimated ? "; sqft estimated from beds" : ""})
`;
    t += "| Rehab tier | Rehab | All-in | Cash left | Max offer 70% | Max offer 75% | Pass |\n|---|---|---|---|---|---|---|\n";
    for (const [tier, x] of Object.entries(b.tiers)) {
      t += `| ${tier}${tier === b.defaultTier ? " (likely)" : ""} | ${usd(x.rehab)} ($${x.perSqft}/sqft) | ${usd(x.allIn)} | ${usd(x.cashLeft)} | ${usd(x.max70)} | ${usd(x.max75)} | ${x.pass ? "yes" : "no"} |
`;
    }
    if (b.flags?.length) t += `Flags: ${b.flags.map((f) => f.replace(/_/g, " ")).join(", ")}
`;
    t += "Pass = cash left at most 25% of all-in and positive cash flow.\n";
  } else {
    t += "\n**BRRRR:** not computed (needs an ARV and a rent figure).\n";
  }
  if (d.fmr8Listing) {
    const m = d.fmr8Listing;
    t += `
**Matching fmr8 listing:** ${join([
      m.s8Grade ? `S8 grade ${m.s8Grade}` : null,
      m.arv ? `fmr8 ARV ${usd(m.arv)}` : null,
      m.cashLeft != null ? `cash left ${usd(m.cashLeft)}` : null,
      m.cashflow != null ? `cash flow ${usd(m.cashflow)}/mo` : null,
      m.condition ? `listing text reads ${m.condition}` : null,
      m.topRisk ? `top risk: ${m.topRisk}` : null
    ])}
`;
  }
  if (d.photoCondition) t += "\n" + formatPhotoCondition(d.photoCondition);
  if (d.comps?.length) {
    t += `
**Top comps:**
${d.comps.map((c) => `- ${c.address || "n/a"}: ${usd(c.soldPrice)} on ${c.soldDate} | ${join([
      bedBath(c),
      c.sqft ? `${c.sqft} sqft` : null,
      c.distance != null ? `${c.distance} mi` : null
    ])}`).join("\n")}
`;
  }
  t += `
ZIP data: ${d.zipUrl}`;
  return t.trim();
}

// src/http-server.ts
var PORT = parseInt(process.env.MCP_PORT || "3099", 10);
process.env.FMR_API_BASE ||= "http://localhost:3021/api/fmr";
function clientKey(req, url) {
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization || "")?.[1];
  const header = req.headers["x-api-key"];
  const key = bearer || (Array.isArray(header) ? header[0] : header) || url.searchParams.get("key") || "";
  return /^[\x21-\x7e]{8,200}$/.test(key.trim()) ? key.trim() : void 0;
}
var httpServer = import_node_http.default.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-api-key, mcp-session-id, mcp-protocol-version");
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  if (url.pathname !== "/mcp") {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const transport = new import_streamableHttp.StreamableHTTPServerTransport({
    sessionIdGenerator: void 0
  });
  const mcpServer = createMcpServer("1.1.0", { apiKey: clientKey(req, url) });
  res.on("close", () => {
    transport.close().catch(() => {
    });
    mcpServer.close().catch(() => {
    });
  });
  await mcpServer.connect(transport);
  await transport.handleRequest(req, res);
});
httpServer.listen(PORT, () => {
  console.log(`FMR8 MCP HTTP Server running on port ${PORT}`);
  console.log(`Endpoint: http://localhost:${PORT}/mcp`);
});
