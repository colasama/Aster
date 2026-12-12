import { resolve } from "node:path";
import { build } from "vite";

await build({
  configFile: false,
  publicDir: false,
  resolve: { tsconfigPaths: true },
  define: { __APP_VERSION__: JSON.stringify("source-compiler") },
  build: {
    ssr: resolve("authoring/worker.ts"),
    target: "node22",
    outDir: "dist-electron/source",
    emptyOutDir: true,
    rolldownOptions: { output: { entryFileNames: "worker.js" } },
  },
});
