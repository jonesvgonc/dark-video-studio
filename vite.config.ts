import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiTarget = process.env.VITE_UI_API_TARGET ?? "http://127.0.0.1:4174";

export default defineConfig({
  root: "src/ui",
  cacheDir: process.env.VITE_CACHE_DIR ?? "node_modules/.vite",
  plugins: [react(), tailwindcss()],
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy: { "/api/": apiTarget } },
  preview: { host: "127.0.0.1", port: 4175, strictPort: true },
  build: { outDir: process.env.VITE_UI_BUILD_DIR ?? "../../dist/ui", emptyOutDir: true },
});
