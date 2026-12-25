import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    const lanEnabled = process.env.KJL_LAN === '1' || env.KJL_LAN === '1';
    return {
      server: {
        port: 3000,
        host: lanEnabled ? '0.0.0.0' : '127.0.0.1',
        watch: {
          ignored: [
            '**/.kjl_cache/**',
            '**/workspaces/**',
            '**/library_source/**',
            '**/acad_plugin/**',
            '**/backend/**',
            '**/cad_backend/**',
            '**/tests/**',
            '**/.pydeps_linux/**',
            '**/*.dwg',
            '**/*.dxf',
            '**/*.bak',
            '**/*.dwl',
            '**/*.dwl2',
            '**/*.tmp',
          ],
        },
        proxy: {
          '/api/workflow/': {
            target: 'http://127.0.0.1:5001',
            changeOrigin: true,
            secure: false,
            configure: (proxy) => {
              proxy.on('error', (_err, _req, res) => {
                if (res && 'writeHead' in res && !res.headersSent) {
                  res.writeHead(502, { 'Content-Type': 'application/json' });
                }
                if (res && 'end' in res && !res.writableEnded) {
                  res.end(JSON.stringify({
                    success: false,
                    code: 'AI_SERVER_OFFLINE',
                    error: "Service IA Workflow indisponible sur le port 5001."
                  }));
                }
              });
            }
          },
          '/api': {
            target: 'http://127.0.0.1:5000',
            changeOrigin: true,
            secure: false,
            configure: (proxy) => {
              proxy.on('error', (_err, _req, res) => {
                if (res && 'writeHead' in res && !res.headersSent) {
                  res.writeHead(502, { 'Content-Type': 'application/json' });
                }
                if (res && 'end' in res && !res.writableEnded) {
                  res.end(JSON.stringify({
                    success: false,
                    error: "Backend Python/AutoCAD indisponible sur le port 5000."
                  }));
                }
              });
            }
          }
        },
      },
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
