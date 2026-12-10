import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60000,
  use: { baseURL: "http://127.0.0.1:3000", headless: true },
  workers: 1,
  reporter: [
    ["list"],
    ["json", { outputFile: "artifacts/playwright-results.json" }],
  ],
  outputDir: "artifacts/playwright",
});
