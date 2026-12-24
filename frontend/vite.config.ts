/// <reference types="vitest/config" />
import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";

// Local `npm run build` writes to dist/. `dotnet publish` sets KRIOS_WWWROOT to the publish wwwroot.
const outDir = process.env["KRIOS_WWWROOT"] || "dist";
const urlsPath = path.resolve(outDir, "krios-urls.json");
const publishing = Boolean(process.env["KRIOS_WWWROOT"]);
let preservedUrls: string | undefined;
try {
  preservedUrls = fs.readFileSync(urlsPath, "utf8");
} catch {
  preservedUrls = undefined;
}

function isLoopbackApiUrl(raw: string | undefined) {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { frontendApiBaseUrl?: string };
    return /localhost|127\.0\.0\.1/i.test(String(parsed.frontendApiBaseUrl ?? ""));
  } catch {
    return /localhost|127\.0\.0\.1/i.test(raw);
  }
}

export default defineConfig({
  // Root-relative so nested public URLs like /salonone/walk-in still load JS.
  base: "/",
  plugins: [
    TanStackRouterVite({
      target: "react",
      autoCodeSplitting: true,
    }),
    react(),
    tailwindcss(),
    {
      name: "preserve-krios-urls",
      closeBundle() {
        // Keep a custom deployed urls file, but never restore a localhost API URL into a publish folder.
        if (preservedUrls && !(publishing && isLoopbackApiUrl(preservedUrls))) {
          try {
            fs.writeFileSync(urlsPath, preservedUrls);
          } catch {
            /* ignore when target is not writable or building mobile */
          }
        }
      },
    },
  ],
  server: {
    port: Number(process.env.PORT) || 8080,
    host: true,
    proxy: {
      "/api": {
        target: process.env.VITE_API_URL || "http://localhost:5050",
        changeOrigin: true,
      },
    },
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: true,
    sourcemap: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("recharts") || id.includes("d3-")) return "charts";
          if (id.includes("@tanstack")) return "router";
          if (id.includes("lucide-react")) return "icons";
          if (id.includes("react-dom") || id.includes("/react/")) return "react-vendor";
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
