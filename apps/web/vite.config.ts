import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const SERVER_PORT = Number(process.env.PORT ?? 8787);

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'logo.svg'],
      manifest: {
        name: 'YTM Remote',
        short_name: 'YTM Remote',
        description: 'Controle remoto do YouTube Music do seu PC',
        lang: 'pt-BR',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b0b0e',
        theme_color: '#0b0b0e',
        // Sem start_url de propósito: o app instalado abre na URL atual, que
        // contém o token de pareamento (veja src/lib/token.ts).
        start_url: undefined,
        scope: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/ws/, /^\/healthz/],
      },
    }),
  ],
  server: {
    // Escuta na rede local para testar no iPhone durante o desenvolvimento.
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/ws': { target: `ws://127.0.0.1:${SERVER_PORT}`, ws: true },
      '/healthz': `http://127.0.0.1:${SERVER_PORT}`,
    },
  },
});
