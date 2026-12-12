import { resolve } from "node:path";
import { build } from "vite";

const destination = resolve(process.env.ASTER_DIST ?? "dist-electron");
for (const [directory, input] of [
  ["source", { worker: resolve("authoring/worker.ts") }],
  [
    "headless",
    {
      index: resolve("src/headless/index.ts"),
      "edit-worker": resolve("src/headless/edit-worker.ts"),
    },
  ],
]) {
  await build({
    configFile: false,
    publicDir: false,
    resolve: { tsconfigPaths: true },
    define: { __APP_VERSION__: JSON.stringify("source-compiler") },
    build: {
      ssr: true,
      target: "node22",
      outDir: resolve(destination, directory),
      emptyOutDir: true,
      rolldownOptions: { input, output: { entryFileNames: "[name].js" } },
    },
  });
}
