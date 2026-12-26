import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    // During development the page comes from Vite and the data from the API.
    // Vite passes /api requests on, so the browser sees one address (no CORS).
    proxy: { "/api": process.env.API_URL ?? "http://localhost:3000" },
  },
  test: {
    environment: "jsdom", // a pretend browser, so components can render in tests
    setupFiles: "./src/testSetup.ts",
  },
});
