import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    const frontendPort = Number(process.env.KJL_FRONTEND_PORT || env.KJL_FRONTEND_PORT || 3000);
    const backendPort = Number(process.env.KJL_BACKEND_PORT || env.KJL_BACKEND_PORT || 5000);
    return {
      server: {
        port: frontendPort,
        host: '0.0.0.0',
        // Arena exposes the dev server through a per-session *.e2b.app host.
        // Vite otherwise rejects that Host header before serving the React entrypoint.
        allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'],
        proxy: {
          '/api/workflow': {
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
            target: `http://127.0.0.1:${backendPort}`,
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
