import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const sharedResolve = {
  alias: {
    '@scripta/protocol': path.resolve(rootDir, 'packages/protocol/src/index.ts'),
    '@scripta/crypto/core': path.resolve(rootDir, 'packages/crypto/src/core.ts'),
    '@scripta/crypto': path.resolve(rootDir, 'packages/crypto/src/index.ts'),
    react: path.resolve(rootDir, 'apps/web/node_modules/react'),
    'react-dom': path.resolve(rootDir, 'apps/web/node_modules/react-dom'),
  },
};

export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
  resolve: sharedResolve,
  test: {
    projects: [
      {
        esbuild: { jsx: 'automatic' },
        resolve: sharedResolve,
        test: {
          name: 'unit',
          include: [
            'packages/protocol/test/**/*.test.ts',
            'packages/crypto/test/**/*.test.ts',
            'apps/api/test/**/*.test.ts',
          ],
          environment: 'node',
        },
      },
      {
        esbuild: { jsx: 'automatic' },
        resolve: sharedResolve,
        test: {
          name: 'security',
          include: ['tests/security/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
        },
      },
      {
        esbuild: { jsx: 'automatic' },
        resolve: sharedResolve,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          testTimeout: 30_000,
        },
      },
    ],
  },
});
