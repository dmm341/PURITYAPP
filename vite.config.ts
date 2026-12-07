import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { discoverFromSources } from './api/discover.ts';

function localDiscoverPlugin(): Plugin {
  return {
    name: 'local-discover-api',
    configureServer(server) {
      server.middlewares.use('/api/discover', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        let raw = '';
        req.on('data', (chunk) => {
          raw += chunk;
        });
        req.on('end', async () => {
          try {
            const parsed = raw ? JSON.parse(raw) : {};
            const sources = Array.isArray(parsed.sources) ? parsed.sources : [];
            const result = await discoverFromSources(sources);
            res.setHeader('content-type', 'application/json');
            res.statusCode = 200;
            res.end(JSON.stringify(result));
          } catch (err: any) {
            res.setHeader('content-type', 'application/json');
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err?.message || 'Discovery failed' }));
          }
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      localDiscoverPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        manifest: {
          name: "I'm free",
          short_name: "I'm free",
          description: 'A quiet, finite place for Scripture, worship, prayer, and reflection.',
          theme_color: '#1e293b',
          background_color: '#fafaf9',
          display: 'standalone',
          start_url: '/',
          icons: [
            {
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any maskable',
            },
          ],
          shortcuts: [
            {
              name: "Read Today's Passage",
              short_name: 'Read',
              url: '/read',
              icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
            },
            {
              name: 'Reset My Mind (45s)',
              short_name: 'Reset',
              url: '/reset',
              icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
            },
            {
              name: 'Review Memory Verses',
              short_name: 'Memorize',
              url: '/memorize',
              icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        },
      }),
    ],
    server: {
      proxy: {
        '/api/bible': {
          target: 'https://rest.api.bible',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/bible/, '/v1'),
          headers: env.API_BIBLE_KEY ? { 'api-key': env.API_BIBLE_KEY } : {},
        },
      },
    },
  };
});
