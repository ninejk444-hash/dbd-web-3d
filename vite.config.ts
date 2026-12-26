import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const MODEL_EXTENSIONS = new Set(['.glb', '.gltf', '.fbx']);

function scanModelDir(rootDir: string, relativePrefix = ''): string[] {
  if (!fs.existsSync(rootDir)) return [];
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...scanModelDir(fullPath, relPath));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (MODEL_EXTENSIONS.has(ext)) {
        results.push(relPath);
      }
    }
  }
  return results;
}

function modelsScannerPlugin(): Plugin {
  const attachMiddleware = (middlewares: { use: (path: string, handler: (req: unknown, res: { setHeader: (k: string, v: string) => void; end: (b: string) => void }) => void) => void }) => {
    middlewares.use('/api/models-scan', (_req, res) => {
      const modelsDir = path.resolve(process.cwd(), 'public', 'models');
      const files = scanModelDir(modelsDir);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ files }));
    });
  };
  return {
    name: 'dbd-models-scanner',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [modelsScannerPlugin()],
  server: {
    port: 5174,
    host: true,
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:3001',
        ws: true,
        changeOrigin: true,
      },
      '/api/server-health': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        rewrite: () => '/health',
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          'three-vendor': ['three'],
        },
      },
    },
  },
});
