import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const proxy = { '/api': `http://localhost:${process.env.PORT ?? '3000'}` };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy },
  preview: { port: 8080, strictPort: true, proxy },
  build: {
    rolldownOptions: {
      onLog(level, log, report) {
        // React Flow ships a note for a compiler this app doesn't use. Dropping it is safe.
        const isKnown =
          log.code === 'MODULE_LEVEL_DIRECTIVE' && log.message.includes('react-compiler-runtime');
        if (!isKnown) report(level, log);
      },
    },
  },
  test: { environment: 'jsdom', setupFiles: './src/test-setup.ts' },
});
