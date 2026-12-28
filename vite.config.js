import { defineConfig } from 'vitest/config';
// base relativa: funziona sia alla radice sia in utente.github.io/a-quante-pinte/
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, rollupOptions: { input: ['index.html', 'come-funziona.html', 'how-it-works.html', 'privacy.html', 'privacy-policy.html'] } },
  test: { include: ['tests/**/*.test.ts'] },
});
