import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Unit and component tests. Files end in .test.tsx (even without JSX) so the repo root's
// `node --test`, which picks up *.test.js/.ts, never runs them.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.tsx"],
    setupFiles: ["tests/unit/setup.tsx"],
    restoreMocks: true,
    env: {
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      NEXT_PUBLIC_API_MODE: "mock",
    },
    coverage: {
      provider: "v8",
      include: ["lib/**", "components/**"],
      exclude: ["**/*.module.css"],
      reporter: ["text-summary", "text", "html"],
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 75 },
    },
  },
});
