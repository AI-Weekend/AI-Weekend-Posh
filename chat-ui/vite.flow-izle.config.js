// Langflow editörüne eklenecek tek dosyalık script: dist-flow-izle/flow-izle.js
import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  publicDir: false,
  build: {
    target: "es2022", outDir: "dist-flow-izle",
    lib: { entry: resolve(import.meta.dirname, "src/flow-izle.js"), formats: ["iife"], name: "flowIzle", fileName: () => "flow-izle.js" },
  },
});
