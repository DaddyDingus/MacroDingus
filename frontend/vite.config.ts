import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.png", "icons/apple-touch-icon.png"],
      manifest: {
        name: "MacroDaddy",
        short_name: "MacroDaddy",
        description: "Personal nutrition and coaching tracker",
        // Static — the manifest can't follow the in-app theme picker, so
        // this matches "black" (the default theme in lib/theme.tsx). Only
        // affects the OS splash screen/task switcher before the app itself
        // has painted with the user's actual chosen theme.
        theme_color: "#000000",
        background_color: "#000000",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Typed reads and pending edits are partitioned in deviceDiary. Never cache the API in Workbox.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallback: "/index.html",
        // Downloads and API calls must reach Fastify. Without this denylist,
        // an installed PWA can treat a top-level APK link as client-side
        // navigation and return index.html instead of the package.
        navigateFallbackDenylist: [/^\/api\//, /\.apk$/i],
      },
    }),
  ],
  server: {
    proxy: {
      "/api": { target: "http://localhost:3099", changeOrigin: true },
    },
  },
});
