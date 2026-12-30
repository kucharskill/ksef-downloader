#!/usr/bin/env node

// Check the runtime before loading credentials, signing libraries or commands.
if (process.versions.bun) {
  console.error(
    'Bun is not supported: encrypted PKCS8 keys may fail to decode. Run with Node.js: npx -y --prefer-online ksef-downloader@latest --help',
  );
  process.exitCode = 1;
} else {
  try {
    const { createProgram } = await import('./commands.js');
    await createProgram().parseAsync();
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
