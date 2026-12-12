import { validateProjectFonts } from "../project/project-fonts";
import type { Project } from "../types";

/** Reject unreadable bytes before committing an import or publishing an opened project. */
export async function prepareProjectFonts(project: Pick<Project, "fonts">): Promise<void> {
  const fonts = project.fonts;
  if (!fonts?.length) return;
  validateProjectFonts(fonts);
  if (window.asterDesktop) {
    await window.asterDesktop.invoke("validate_project_fonts", { fonts });
    return;
  }
  if (import.meta.env.DEV || import.meta.env.MODE === "web") {
    const browser = await import("../../web-preview/project-fonts");
    await browser.prepareProjectFonts(project);
    return;
  }
  throw new Error("Native project font validation is unavailable");
}
