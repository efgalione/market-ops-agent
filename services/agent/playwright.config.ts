import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_BRIDGE_PORT ?? "8011");

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
  },
  webServer: {
    command: "uv run python examples/e2e_bridge_server.py",
    cwd: "../ingestion",
    url: `http://127.0.0.1:${port}/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: {
      ...process.env,
      E2E_BRIDGE_PORT: String(port),
      HAYSTACK_TELEMETRY_ENABLED: "False",
    },
  },
});
