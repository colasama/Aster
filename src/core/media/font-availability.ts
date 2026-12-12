import { installedFontNames } from "../../desktop/fonts";
import { isGenericFontFamily } from "../layers/text-style";
import type { Project } from "../types";

/** The standalone web editor can estimate fallback when local font access is denied. */
export function checkFontAvailability(family: string) {
  if (isGenericFontFamily(family)) return { family, available: true, method: "generic-family" };
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("Font measurement is unavailable");
  const sample = "mmmmWWWWii0123456789汉字";
  const available = ["serif", "sans-serif", "monospace"].some((fallback) => {
    context.font = `72px ${fallback}`;
    const baseline = context.measureText(sample).width;
    context.font = `72px ${JSON.stringify(family)}, ${fallback}`;
    return Math.abs(context.measureText(sample).width - baseline) > 0.01;
  });
  return { family, available, method: "fallback-metrics" };
}

export type FontAvailability = (family: string) => boolean;

/** Native names include localized aliases recognized by the renderer's font index. */
export async function resolveFontAvailability(project: Project): Promise<FontAvailability> {
  const embedded = new Set((project.fonts ?? []).map((font) => font.family.toLowerCase()));
  let installed: ReadonlySet<string> = new Set();
  try {
    installed = await installedFontNames();
  } catch (error) {
    if (window.asterDesktop) throw error;
  }
  const measured = new Map<string, boolean>();
  return (family) => {
    const key = family.trim().toLowerCase();
    if (!key || isGenericFontFamily(key) || embedded.has(key) || installed.has(key)) return true;
    if (window.asterDesktop) return false;
    let available = measured.get(key);
    if (available === undefined) {
      try {
        available = checkFontAvailability(family.trim()).available;
      } catch {
        available = true;
      }
      measured.set(key, available);
    }
    return available;
  };
}
