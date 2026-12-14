import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  // Next compiles JSX itself; Vitest needs the automatic runtime for .tsx tests.
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    testTimeout: 15_000, // scrypt-heavy auth tests exceed 5s on a loaded machine
    setupFiles: ['src/test/setup.ts']
  }
});
