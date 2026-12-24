import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Η εφαρμογή επιτρέπεται να μιλά μόνο με τη δική της διεύθυνση: τίποτα δεν φεύγει σε τρίτους.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  // Σχετικές διαδρομές, ώστε να δουλεύει σε οποιοδήποτε όνομα αποθετηρίου.
  base: './',
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
      ],
    },
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['apple-touch-icon.png', 'favicon.svg'],
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'], cleanupOutdatedCaches: true },
      manifest: {
        id: './',
        name: 'Οικογενειακός προϋπολογισμός',
        short_name: 'Ταμείο',
        description: 'Έσοδα, έξοδα και ημερήσιο όριο, αποθηκευμένα στη συσκευή σου.',
        lang: 'el',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#eef2f0',
        theme_color: '#eef2f0',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts'] },
});
