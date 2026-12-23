import { defineConfig } from "@playwright/test";
// Usa il Chrome già installato. Il server di prova ha dati finti e non esce mai su internet.
export default defineConfig({
  testDir: "browser",
  globalSetup: "./browser/pulizia.mjs",
  timeout: 30000,
  fullyParallel: true,
  workers: process.env.CI ? undefined : 4, // di più esauriscono la memoria del PC
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:8099", channel: "chrome", locale: "it-IT", timezoneId: "Europe/Rome", trace: "retain-on-failure" },
  projects: [
    { name: "telefono", use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
    { name: "computer", use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: { command: "node browser/server.mjs", url: "http://localhost:8099/healthz", reuseExistingServer: false },
});
