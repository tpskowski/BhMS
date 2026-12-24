import { defineConfig } from "vitest/config";
import { normalizePath } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Anchor local folders to this checkout. A checkout under /tmp and src/data
// must still work.
const root = normalizePath(import.meta.dirname).replace(/[!*?{}[\]()]/g, "\\$&");
const localFiles = [
  `${root}/{data,tmp,private-imports,mockups,docs/ideas}/**`,
  `${root}/*.{xls,xlsx,csv,xlsx.expected.json,pdf}`,
  "**/{dev-data,backups,.work,target}/**",
  "**/*.log", "**/*.partial", "**/*.local",
];

export default defineConfig({
  server: {
    fs: {
      deny: [
        ".env", ".env.*", "*.{crt,pem,key,pfx,p12}", "**/.git/**",
        "**/*.sqlite*", "**/*.db", "**/*.db-*", "**/{bhms,quartermaster}-backup-*.json",
        ...localFiles,
      ],
    },
    watch: { ignored: localFiles },
    proxy: {
      // Keep the browser's Host so the API can validate same-origin writes.
      "/api": { target: "http://127.0.0.1:3003", changeOrigin: false },
      "/healthz": "http://127.0.0.1:3003",
    },
  },
  build: {
    // Keep the large, rarely changed swatch catalog cacheable across UI updates.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "paint-references", test: /[\\/]data[\\/](?:speed)?paint-colors\.json$/ }]
        }
      }
    },
    chunkSizeWarningLimit: 1000
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "favicon-dark.svg", "theme-init.js", "fonts/*.woff2"],
      manifest: {
        name: "BhMS — Behold My Stuff",
        short_name: "BhMS",
        description: "A private miniature collection and painting tracker.",
        theme_color: "#ededed",
        background_color: "#ededed",
        display: "standalone",
        start_url: "/",
        icons: [
          {
            src: "/favicon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable"
          }
        ]
      },
      workbox: {
        navigateFallback: "/index.html",
        globPatterns: ["**/*.{js,css,html,svg,woff2}"]
      }
    })
  ],
  test: {
    include: ["{src,catalog,shared}/**/*.test.{ts,tsx,mjs}"],
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts"
  }
});
