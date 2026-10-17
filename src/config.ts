import { z } from 'zod';
import type { Environment } from './types.js';

export interface Settings {
  environment: Environment;
  nip: string;
  certificatePath: string;
  privateKeyPath: string;
  privateKeyPassword: string;
  maxWaitMs: number;
}

const schema = z.object({
  KSEF_ENVIRONMENT: z.enum(['test', 'demo', 'production']).default('test'),
  KSEF_NIP: z.string().regex(/^\d{10}$/, 'Expected a 10-digit NIP'),
  KSEF_CERT_PATH: z.string().min(1),
  KSEF_KEY_PATH: z.string().min(1),
  KSEF_KEY_PASSWORD: z.string().min(1),
  KSEF_MAX_WAIT_SECONDS: z.coerce.number().finite().min(0).max(86400).default(60),
});

export function settingsFromEnv(env: NodeJS.ProcessEnv = process.env): Settings {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Never serialize configuration or Zod inputs: they may contain secrets.
    throw new Error(
      'Invalid environment: ' +
        parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  }
  const v = parsed.data;
  return {
    environment: v.KSEF_ENVIRONMENT,
    nip: v.KSEF_NIP,
    certificatePath: v.KSEF_CERT_PATH,
    privateKeyPath: v.KSEF_KEY_PATH,
    privateKeyPassword: v.KSEF_KEY_PASSWORD,
    maxWaitMs: v.KSEF_MAX_WAIT_SECONDS * 1000,
  };
}

export function apiUrl(environment: Environment): string {
  return {
    test: 'https://api-test.ksef.mf.gov.pl/v2',
    demo: 'https://api-demo.ksef.mf.gov.pl/v2',
    production: 'https://api.ksef.mf.gov.pl/v2',
  }[environment];
}
