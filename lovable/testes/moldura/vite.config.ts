import { defineConfig } from "vite";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") }, preserveSymlinks: true },
  esbuild: { jsx: "automatic" },
  server: { port: 5199, strictPort: true, host: "localhost", fs: { strict: false } },
});
