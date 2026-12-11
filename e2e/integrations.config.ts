import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".", testMatch: "integrations.spec.ts", workers: 1, timeout: 30000,
  outputDir: "../node_modules/.cache/wallet-integrations/results", reporter: "list",
  use: { ...devices["Desktop Chrome"], timezoneId: "America/Sao_Paulo" },
});
