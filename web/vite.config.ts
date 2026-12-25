import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig(({ mode }) => {
  const native = mode === 'native';
  return {
    plugins: [
      react(),
      ...(native
        ? []
        : [
            VitePWA({
              strategies: 'injectManifest',
              srcDir: 'src',
              filename: 'sw.ts',
              registerType: 'autoUpdate',
              injectRegister: false,
              devOptions: { enabled: false },
              manifest: {
                name: 'Vesten',
                short_name: 'Vesten',
                description: 'A calm, private, end-to-end encrypted social space for friends.',
                theme_color: '#b85c38',
                background_color: '#f4ede2',
                display: 'standalone',
                orientation: 'portrait-primary',
                start_url: '/',
                scope: '/',
                icons: [
                  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
                  { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
                  { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
                ],
              },
              injectManifest: {
                globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2,webmanifest}'],
                maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
              },
            }),
          ]),
    ],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    server: {
      port: 5173,
      proxy: {
        '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
        '/ws': { target: 'ws://127.0.0.1:8787', ws: true },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
    },
  };
});
