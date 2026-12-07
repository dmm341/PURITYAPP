import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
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
