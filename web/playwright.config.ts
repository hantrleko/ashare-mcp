import { defineConfig } from "@playwright/test";

/** Shell-level smoke tests: the app boots, routing works, key interactions
 *  don't throw — even with the backend unreachable (CI has no data sources,
 *  and pages must degrade into error banners, not white screens). */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    // dist must exist — CI builds it in an earlier step; locally run
    // `npm run build` once before the tests
    command: "npx vite preview --port 4173 --host 127.0.0.1",
    port: 4173,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
