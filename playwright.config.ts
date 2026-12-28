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
  webServer: { command: `npx vite preview --port ${port} --strictPort`, port, reuseExistingServer: false },
});
