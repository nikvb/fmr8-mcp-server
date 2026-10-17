# FMR8 MCP Server

An MCP (Model Context Protocol) server for looking up **Section 8 Fair Market Rent (FMR)** data. Powered by [fmr8.com](https://fmr8.com) — covering 30,000+ US ZIP codes with HUD FMR data.

## Features

- **ZIP code lookup** — Instant FMR values for Studio through 4BR units
- **State & county browsing** — Browse all ZIP codes in any state or county
- **City lookup** — FMR values for any US city
- **Historical trends** — Year-over-year FMR history per ZIP code
- **Autocomplete** — Search ZIP codes, cities, and counties
- **HUD Glossary** — Full definitions for 20 Section 8 / HUD terms (SAFMR, payment standard, HAP, etc.)
- **Property records (Pro)**: Listings, sold comps, rentals, address history, rent comps and deal evaluation (ARV, 70% rule, BRRRR)

## Tools

Free tools (no key needed; without a key, ZIP stats omit Zillow and Redfin market data):

| Tool | Arguments | Description |
|------|-----------|-------------|
| `fmr_lookup_zip` | `zip_code`, `year?` | FMR by ZIP code, Studio to 4BR |
| `fmr_search` | `state?`, `county?`, `year?`, `limit?` (1-100) | Search by state and/or county |
| `fmr_list_states` | none | States with FMR data |
| `fmr_get_state` | `state`, `year?` | State overview with counties and stats |
| `fmr_get_county` | `county`, `state`, `year?` | All ZIP codes in a county |
| `fmr_get_city` | `city`, `state`, `year?` | FMR values for a city |
| `fmr_autocomplete` | `query`, `type?` (zip, city, county) | Autocomplete ZIPs, cities, counties |
| `fmr_historical_trends` | `zip_code` | Year-over-year FMR trends for a ZIP |
| `fmr_zip_stats` | `zip_code` | Demographics, housing authority, and (with a key) Zillow/Redfin market data |
| `fmr_list_glossary` | none | HUD / Section 8 glossary terms |
| `fmr_get_glossary_term` | `slug` | Full definition for a glossary term |

Pro tools (need an fmr8 Pro API key):

| Tool | Arguments | Description |
|------|-----------|-------------|
| `search_properties` | `zip` (one, or up to 25 comma-separated), `status?` (active, for_sale, pending, contingent, sold, rent, all; default active), `min_price?`, `max_price?`, `beds_min?`, `beds_max?`, `baths_min?`, `sqft_min?`, `sqft_max?`, `type?` (sfr, condo, multi, mobile), `days?`, `sort?` (newest, price_asc, price_desc, rent_price), `limit?` (1-50, default 20), `page?` | Listings for sale with Section 8 grade, BRRRR numbers and photo condition; recent sales; or for-rent listings |
| `get_property` | `source` + `source_id` (a listing), or `property_id` (a sold home) | Full record: key facts, scores, ARV, rehab, photo condition, first 5 photos, agent, link |
| `property_history` | `street`, `zip`, `unit?` | Every listing and sale on record for an address, plus estimate snapshots |
| `rent_comps` | `zip`, `beds?` | Market rent by bedroom (P25 / median / P75) vs HUD FMR |
| `evaluate_deal` | `zip`, `price`, `beds`, `baths?`, `sqft?`, `street?`, `year?`, `type?`, `units?` (e.g. `"3,2"`) | ARV (market, after-repair, range, method), 70%/75% verdict and max offers, BRRRR per rehab tier, FMR and payment standard, photo condition |

## Hosted server

fmr8 runs this server at `https://fmr8.com/mcp` (Streamable HTTP, stateless). Each user authenticates with their own fmr8 API key; create one at https://fmr8.com/account (Pro membership required for the property tools).

The server reads the key from, in order:

1. `Authorization: Bearer <key>` (preferred)
2. `x-api-key: <key>`
3. `?key=<key>` query parameter (fallback for clients that cannot send headers, see the warning below)

The key is forwarded to the fmr8 API as `x-api-key`, so you get exactly what your account is entitled to. Without a key the free FMR tools still work with anonymous (free-tier) data, and the Pro tools reply with instructions to add a key.

### Claude Code

```bash
claude mcp add --transport http fmr8 https://fmr8.com/mcp --header "Authorization: Bearer <key>"
```

### Cursor

`~/.cursor/mcp.json` (or `.cursor/mcp.json` in a project):

```json
{
  "mcpServers": {
    "fmr8": {
      "url": "https://fmr8.com/mcp",
      "headers": { "Authorization": "Bearer <key>" }
    }
  }
}
```

### Claude Desktop

Through `mcp-remote`, which can send headers, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "fmr8": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://fmr8.com/mcp", "--header", "Authorization: Bearer ${FMR8_KEY}"],
      "env": { "FMR8_KEY": "<key>" }
    }
  }
}
```

### claude.ai and Claude Desktop custom connectors

The custom connector form (Settings > Connectors > Add custom connector) takes a URL and optional OAuth settings, but no custom headers. Put the key in the URL instead:

```
https://fmr8.com/mcp?key=<key>
```

Warning: a key in a URL is easier to leak than a header. It can end up in proxy and server access logs, browser history and screenshots of the connector settings. Prefer the header wherever the client supports it. If you use the URL form, use a key just for that connector, and revoke it at https://fmr8.com/account if it may have been exposed.

Leave the connector without a key (`https://fmr8.com/mcp`) to use only the free tools.

## Local (stdio)

```bash
npx fmr8-mcp-server
```

Claude Desktop `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "fmr8": {
      "command": "npx",
      "args": ["-y", "fmr8-mcp-server"],
      "env": {
        "FMR_API_BASE": "https://fmr8.com/api/fmr",
        "FMR8_API_KEY": "<key>"
      }
    }
  }
}
```

Environment variables (stdio entry only; the hosted HTTP server ignores them and uses each caller's key):

| Variable | Purpose |
|----------|---------|
| `FMR8_API_KEY` | Your fmr8 API key, sent as `x-api-key` |
| `FMR8_SERVICE_TOKEN` | Internal service token, for running on the fmr8 host itself. Takes precedence over `FMR8_API_KEY` |
| `FMR_API_BASE` | FMR API base URL. Defaults to `https://fmr8.com/api/fmr` |
| `FMR8_API_ROOT` | Base for the Pro endpoints (`/properties`, `/ext`). Defaults to `FMR_API_BASE` without the trailing `/fmr` |

## Example Prompts

Once connected, you can ask Claude:

- *"What is the Section 8 rent limit for a 2-bedroom in ZIP 90210?"*
- *"Show me FMR values across Los Angeles County"*
- *"How have rent limits changed in New York City over the past 3 years?"*
- *"What is the difference between FMR and SAFMR?"*
- *"List all counties in Texas with their average 2BR FMR"*
- *"What sold in 48341 in the last 90 days?"* (Pro)
- *"Is a 3-bed in 48341 a good BRRRR at $80,000?"* (Pro)

## Data Source

Data sourced from the US Department of Housing and Urban Development (HUD). Covers FY2025 and FY2026 SAFMRs for 30,000+ ZIP codes across all 50 states.

## License

MIT
