import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,mjs}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/cli.ts', 'src/mcp.ts', 'src/index.ts'],
      reporter: ['text', 'lcov'],
      thresholds: { statements: 85, lines: 90, functions: 85, branches: 75 },
    },
  },
});
