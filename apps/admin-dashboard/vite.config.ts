import { startupSkeleton } from '../../packages/shared-ui/startup'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { visualizer } from 'rollup-plugin-visualizer'

export default defineConfig({
  plugins: [
    startupSkeleton(true),
    react(),
    tailwindcss(),
    visualizer({ filename: 'dist/bundle-report.html', gzipSize: true, brotliSize: true }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          recharts: ['recharts'],
          motion: ['framer-motion'],
          heroui: ['@heroui/react'],
          redux: ['@reduxjs/toolkit', 'react-redux'],
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5079,
    strictPort: true,
    watch: {
      usePolling: true,
    },
    hmr: {
      clientPort: 5079,
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
