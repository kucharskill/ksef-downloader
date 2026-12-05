import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from '../../src/mcp.js';
import type { KsefClient } from '../../src/client.js';
import { metadata, xml } from '../helpers.js';

// The subprocess has no credentials and never connects to KSeF.
globalThis.fetch = async () => {
  throw new Error('Network access is disabled in this fixture');
};
const api = {
  list: async () => [metadata],
  download: async () => ({ xml, hash: metadata.invoiceHash }),
};
await createMcpServer(api as unknown as KsefClient).connect(new StdioServerTransport());
