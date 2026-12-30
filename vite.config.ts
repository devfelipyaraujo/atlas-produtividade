import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const basePath = process.env.VITE_BASE_PATH || '/';
const pkgJson = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'),
) as { version?: string };
const appVersion = pkgJson.version || '1.0.0';
let appCommit = 'local';
try {
  appCommit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() || 'local';
} catch {
  appCommit = 'local';
}

export default defineConfig({
  base: basePath,
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_COMMIT__: JSON.stringify(appCommit),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
      },
      manifest: {
        name: 'ATLAS — Produtividade, Rotina e Estudos',
        short_name: 'ATLAS',
        description:
          'Plataforma completa de organização pessoal, gerenciamento de tarefas, controle do tempo e estudos.',
        lang: 'pt-BR',
        start_url: basePath,
        scope: basePath,
        display: 'standalone',
        background_color: '#090D16',
        theme_color: '#090D16',
        orientation: 'any',
        icons: [
          {
            src: 'icons/atlas-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/atlas-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'icons/atlas-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-supabase': ['@supabase/supabase-js', '@tanstack/react-query', 'dexie', 'zustand'],
          'vendor-charts': ['recharts'],
          'vendor-pdf': ['jspdf', 'jspdf-autotable'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
