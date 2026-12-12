import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

if (!process.argv[2]) throw new Error("Expected Studio directory and optional Render directory");
const studio = resolve(process.argv[2]);
const render = resolve(process.argv[3] ?? studio);
for (const root of new Set([studio, render]))
  assert(
    lstatSync(join(root, "bin")).isDirectory(),
    "The bundle must contain its own bin directory",
  );
const win = process.platform === "win32";
const exe = (name, dir = studio) => join(dir, "bin", win ? `${name}.exe` : name);
const compiler = existsSync(join(render, "bin", "dxcompiler.dll"))
  ? join(render, "bin", "dxcompiler.dll")
  : join(render, "..", "dxcompiler.dll");
const cwd = mkdtempSync(join(tmpdir(), "aster-verify-"));
const options = { cwd, timeout: 120000, killSignal: "SIGKILL", windowsHide: true };

function run(command, ...args) {
  const { error, status, stdout, stderr } = spawnSync(command, args, {
    ...options,
    encoding: "utf8",
  });
  if (error) throw error;
  assert(stdout.trim(), stderr || `${command} exited with ${status}`);
  const result = JSON.parse(stdout.trim().split("\n").at(-1));
  if (status !== 0) assert.equal(result.code, "gpu_unavailable", result.error || stderr);
  return result;
}

async function background() {
  const child = spawn(exe("aster-mcp"), ["--background"], {
    ...options,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exit = once(child, "exit");
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`);
    const reply = JSON.parse((await lines.next()).value);
    assert.equal(reply.id, id);
    assert(!reply.error, JSON.stringify(reply.error));
    return reply.result;
  }
  async function call(name, args = {}) {
    const reply = await rpc("tools/call", { name, arguments: args });
    const data = JSON.parse(reply.content[0].text);
    if (reply.isError) assert.equal(data.code, "gpu_unavailable", data.message);
    return data;
  }
  try {
    await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "verify-studio", version: "1" },
    });
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const context = await call("get_editor_context");
    const opened = await call("open_project", {
      path: join(cwd, "project"),
      baseRevision: context.projectRevision,
    });
    const work = await call("execute_aster_code", {
      baseRevision: opened.projectRevision,
      code: "return 1 + 2;",
    });
    assert.equal(work.result, 3);
    return await call("render_preview", {
      workspaceId: work.workspaceId,
      workspaceRevision: work.workspaceRevision,
      contactSheet: { times: [0, 1], cellWidth: 240 },
    });
  } finally {
    child.stdin.end();
    assert.equal((await exit)[0], 0);
  }
}

try {
  const cli = (command, ...args) => run(exe("aster-cli"), command, "project", "--json", ...args);
  cli("init");
  cli("check");
  const { compositionId } = cli("freeze", "--out", "bundle");
  const preview = await background();
  const frame = cli("render", "--at", "1", "--out", "frame.png");
  const result = run(
    exe("aster-render-cli", render),
    "export",
    "--frozen",
    "--project",
    "bundle",
    "--composition",
    compositionId,
    "--start",
    "1",
    "--format",
    "png",
    "--out",
    join(cwd, "frozen.png"),
    "--ffmpeg",
    exe("ffmpeg", render),
    "--ffprobe",
    exe("ffprobe", render),
    ...(win ? ["--dxcompiler", compiler] : []),
  );
  if (result.code === "gpu_unavailable") {
    assert.equal(preview.code, result.code);
    assert.equal(frame.code, result.code);
    assert(!existsSync(join(cwd, "frame.png")) && !existsSync(join(cwd, "frozen.png")));
    console.error(JSON.stringify({ status: "blocked", code: result.code, error: result.error }));
    process.exitCode = 2;
  } else {
    assert.equal(result.status, "passed");
    assert.equal(
      result.adapter.backend,
      { darwin: "Metal", linux: "Vulkan", win32: "Dx12" }[process.platform],
    );
    assert(preview.sheet.width > 240);
    assert(readFileSync(join(cwd, "frame.png")).equals(readFileSync(join(cwd, "frozen.png"))));
    console.log(
      JSON.stringify({
        status: "passed",
        adapter: result.adapter,
        rgba: result.images[0].rgba_sha256,
      }),
    );
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
