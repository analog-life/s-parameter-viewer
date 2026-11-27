import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: {
    host: "127.0.0.1",
    port: 7100,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
