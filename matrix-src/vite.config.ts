import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// Builds to /themes/matrix/ in the site repo. The original site stays at /.
export default defineConfig({
  base: "/themes/matrix/",
  build: {
    outDir: fileURLToPath(new URL("../themes/matrix", import.meta.url)),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: "es2020",
  },
});
