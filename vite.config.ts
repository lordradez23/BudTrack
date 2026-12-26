import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.ico', 'logo.svg', 'apple-touch-icon-180x180.png'],
      workbox: { globPatterns: ['**/*.{js,css,html,svg,woff2}'], importScripts: ['push.js'] },
      manifest: {
        id: '/',
        name: 'BudTrack',
        short_name: 'BudTrack',
        description: 'Know what is safe to spend today.',
        theme_color: '#f4f4f3',
        background_color: '#f4f4f3',
        display: 'standalone',
        start_url: '/',
        categories: ['finance', 'productivity'],
        shortcuts: [{ name: 'Add expense', url: '/#add' }, { name: 'Investing', url: '/#invest' }],
        screenshots: [
          { src: 'screenshot-home.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'See what is safe to spend today' },
          { src: 'screenshot-invest.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Plan your monthly investing' },
        ],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
