import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": "/src",
    },
  },
  build: {
    rollupOptions: {
      output: {
        // match by module path: the array form only catches package entry
        // points, so react-dom/client and the jsx runtime leaked into the
        // app bundle (180KB re-downloaded on every app change)
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("lightweight-charts")) return "vendor_charts";
          if (/node_modules\/(react|react-dom|react-router|scheduler)\//.test(id))
            return "vendor_react";
          return undefined;
        },
      },
    },
  },
  test: {
    // unit tests live next to src; e2e/*.spec.ts belongs to playwright
    include: ["src/**/*.test.{ts,tsx}"],
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8600",
    },
  },
});
