import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4176/',
    trace: 'off',
  },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4176 --strictPort',
    url: 'http://localhost:4176/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    { name: 'desktop', testIgnore: /duo\.spec/, use: { viewport: { width: 1280, height: 860 } } },
    { name: 'mobile', testIgnore: /duo\.spec/, use: { ...devices['Pixel 7'] } },
    // iPhone Duo 折叠屏：各个姿态的视口尺寸在 duo.spec.ts 里逐个设置
    {
      name: 'duo',
      testMatch: /duo\.spec/,
      use: { ...devices['iPhone 15 Pro'], browserName: 'chromium', viewport: { width: 382, height: 580 }, deviceScaleFactor: 3 },
    },
  ],
});
