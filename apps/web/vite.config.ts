import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Use the same repository-relative paths in the page and worker coverage maps.
function repoRelativeSourcePath(sourcePath: string, sourcemapPath: string): string {
  return path
    .relative(repoRoot, path.resolve(path.dirname(sourcemapPath), sourcePath))
    .split(path.sep)
    .join('/');
}

export default defineConfig(({ mode }) => {
  // `vite build --mode coverage` produces a sourcemapped, unminified build in
  // `dist-coverage/` for Playwright E2E coverage so V8 statement/line maps
  // align with Vitest's TypeScript LCOV when merged on Codecov. The deployed
  // `dist/` build remains minified with `sourcemap: false`.
  const coverage = mode === 'coverage';

  return {
    plugins: [react()],
    envPrefix: 'VITE_',
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: false,
        },
      },
    },
    worker: {
      format: 'es',
      rollupOptions: {
        output: { sourcemapPathTransform: coverage ? repoRelativeSourcePath : undefined },
      },
    },
    build: {
      target: 'es2022',
      outDir: coverage ? 'dist-coverage' : 'dist',
      sourcemap: coverage,
      minify: coverage ? false : 'esbuild',
      rollupOptions: {
        output: {
          sourcemapPathTransform: coverage ? repoRelativeSourcePath : undefined,
          manualChunks(id) {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/hash-wasm')) {
              return 'vendor-argon2';
            }
            if (
              id.includes('node_modules/@codemirror/view') ||
              id.includes('node_modules/@codemirror/state')
            ) {
              return 'vendor-cm-core';
            }
            if (
              id.includes('node_modules/react-markdown') ||
              id.includes('node_modules/remark-gfm') ||
              id.includes('node_modules/rehype-')
            ) {
              return 'vendor-markdown';
            }
            return undefined;
          },
        },
      },
    },
  };
});
