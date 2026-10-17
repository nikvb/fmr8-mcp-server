import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './tools.js';

async function main(): Promise<void> {
  // Local stdio use only: authenticate with FMR8_API_KEY (your fmr8 Pro key),
  // or FMR8_SERVICE_TOKEN when running on the fmr8 host itself.
  const server = createMcpServer('1.1.0', {
    serviceToken: process.env.FMR8_SERVICE_TOKEN,
    apiKey: process.env.FMR8_API_KEY,
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('FMR8 MCP Server running on stdio\n');
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${err}\n`);
  process.exit(1);
});
