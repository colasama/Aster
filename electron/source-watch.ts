import { watch } from "node:fs";

export function watchSource(root: string, changed: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const notify = () => {
    clearTimeout(timer);
    timer = setTimeout(changed, 160);
  };
  const watcher = watch(root, { recursive: true }, (_event, file) => {
    if (!file) return notify();
    const name = file.replaceAll("\\", "/");
    if (name.startsWith(".") || name.startsWith("node_modules/")) return;
    if (name === "overrides.json" || name.endsWith(".ts") || name.startsWith("assets/")) notify();
  });
  watcher.on("error", notify);
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}
