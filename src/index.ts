import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './tools.js';

async function main(): Promise<void> {
  const server = createMcpServer('1.0.0');
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('FMR8 MCP Server running on stdio\n');
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${err}\n`);
  process.exit(1);
});
