import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: '/Nova-AI/',
  plugins: [react(), tailwindcss()],
  // Local development continues to proxy /api requests to Flask on your Mac.
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:5001',
    },
  },
})
