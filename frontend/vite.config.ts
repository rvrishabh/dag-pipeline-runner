import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const proxy = { '/api': `http://localhost:${process.env.PORT ?? '3000'}` };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy },
  preview: { port: 8080, strictPort: true, proxy },
  test: { environment: 'jsdom', setupFiles: './src/test-setup.ts' },
});
