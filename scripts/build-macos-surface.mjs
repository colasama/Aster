import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { macosTarget } from "./native-build.mjs";

if (process.platform === "darwin") {
  const target = macosTarget(process.env.ASTER_NATIVE_ARCH ?? process.arch);
  execFileSync(
    "cargo",
    [
      "build",
      "--release",
      "--locked",
      "-p",
      "aster-macos",
      "--features",
      "node-addon",
      "--target",
      target,
    ],
    { stdio: "inherit" },
  );
  mkdirSync("dist-electron/native", { recursive: true });
  copyFileSync(
    join(process.env.CARGO_TARGET_DIR ?? "target", target, "release", "libaster_macos.dylib"),
    "dist-electron/native/macos-surface.node",
  );
}
