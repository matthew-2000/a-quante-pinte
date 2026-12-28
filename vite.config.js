import { defineConfig } from 'vite';
// base relativa: funziona sia alla radice sia in utente.github.io/a-quante-pinte/
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1500 } });
