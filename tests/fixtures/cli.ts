import { createProgram } from '../../src/commands.js';
import type { KsefClient } from '../../src/client.js';
import { RateLimitError } from '../../src/errors.js';
import { metadata, xml } from '../helpers.js';

// Subprocess tests use only synthetic data and cannot connect to KSeF.
globalThis.fetch = async () => {
  throw new Error('Network disabled in CLI fixture');
};
const api = {
  connect: async () => {},
  list: async (query: unknown) => [{ ...metadata, query }],
  download: async () => {
    if (process.env.FIXTURE_FAILURE) throw new RateLimitError('Retry later', 90000);
    return { xml, hash: metadata.invoiceHash };
  },
};
try {
  await createProgram(() => api as unknown as KsefClient).parseAsync();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
