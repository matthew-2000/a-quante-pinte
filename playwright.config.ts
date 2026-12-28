import { defineConfig, devices } from '@playwright/test';

const port = 4174;
const launchOptions = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }; // WebGL senza GPU
const common = { channel: 'chrome', launchOptions, locale: 'it-IT', timezoneId: 'Europe/Rome', reducedMotion: 'reduce' } as const;

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: `http://localhost:${port}/` },
  projects: [
    { name: 'computer', use: { ...common, viewport: { width: 1280, height: 800 } } },
    { name: 'telefono', use: { ...common, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: devices['Pixel 7'].userAgent } },
  ],
  // Una build a parte, con servizi finti: i test non possono scrivere nel database vero.
  webServer: {
    command: `npx vite build --outDir dist-e2e --logLevel warn && npx vite preview --outDir dist-e2e --port ${port} --strictPort`, port, reuseExistingServer: false,
    env: { VITE_SUPABASE_URL: 'https://supabase.test', VITE_SUPABASE_KEY: 'chiave-di-prova', VITE_TURNSTILE_SITE_KEY: '1x00000000000000000000AA' },
  },
});
