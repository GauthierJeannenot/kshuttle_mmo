import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { port: 5173, open: true },
  // three.js pèse à lui seul environ 600 ko minifié : on relève le seuil d'avertissement.
  build: { chunkSizeWarningLimit: 1000 },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
