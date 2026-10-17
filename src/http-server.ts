import http from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './tools.js';

const PORT = parseInt(process.env.MCP_PORT || '3099', 10);
// Runs next to the fmr8 backend: call it directly rather than through the public URL.
process.env.FMR_API_BASE ||= 'http://localhost:3021/api/fmr';

/**
 * The caller's own fmr8 API key, from `Authorization: Bearer <key>`, `x-api-key`,
 * or (fallback for clients that cannot send headers) the `?key=` query param.
 * Malformed values are ignored, so the caller is treated as anonymous.
 */
function clientKey(req: http.IncomingMessage, url: URL): string | undefined {
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization || '')?.[1];
  const header = req.headers['x-api-key'];
  const key = bearer || (Array.isArray(header) ? header[0] : header) || url.searchParams.get('key') || '';
  return /^[\x21-\x7e]{8,200}$/.test(key.trim()) ? key.trim() : undefined;
}

const httpServer = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key, mcp-session-id, mcp-protocol-version');
  res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', 'http://localhost');

  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (url.pathname !== '/mcp') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  // Stateless: a fresh server per request, bound to this request's key. The
  // internal service token is never used for hosted users.
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  const mcpServer = createMcpServer('1.1.0', { apiKey: clientKey(req, url) });
  res.on('close', () => {
    transport.close().catch(() => {});
    mcpServer.close().catch(() => {});
  });
  await mcpServer.connect(transport);
  await transport.handleRequest(req, res);
});

httpServer.listen(PORT, () => {
  console.log(`FMR8 MCP HTTP Server running on port ${PORT}`);
  console.log(`Endpoint: http://localhost:${PORT}/mcp`);
});
