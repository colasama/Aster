export interface SystemFont {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
}

export interface DesktopFonts {
  list(): Promise<SystemFont[]>;
  names(): Promise<string[]>;
}

export async function listSystemFonts(): Promise<SystemFont[]> {
  if (window.asterDesktop) {
    if (!window.asterDesktop.fonts) throw new Error("Native font inventory is unavailable");
    return window.asterDesktop.fonts.list();
  }
  const browser = window as Window & { queryLocalFonts?: () => Promise<SystemFont[]> };
  if (!browser.queryLocalFonts)
    throw new Error(
      "System font inventory requires the Aster desktop app or Local Font Access API",
    );
  return browser.queryLocalFonts();
}

let familyInventory: { expires: number; families: Promise<string[]> } | undefined;

/** Keep the picker canonical while allowing localized aliases in availability checks. */
export async function installedFontNames(): Promise<Set<string>> {
  const names = window.asterDesktop?.fonts
    ? await window.asterDesktop.fonts.names()
    : await listSystemFontFamilies();
  return new Set(names.map((name) => name.toLowerCase()));
}

export function listSystemFontFamilies(): Promise<string[]> {
  // The desktop bridge caches by native font generation. Only the web editor needs a TTL.
  if (window.asterDesktop || !familyInventory || familyInventory.expires < Date.now()) {
    const families = listSystemFonts().then((fonts) => [
      ...new Set(fonts.map((font) => font.family)),
    ]);
    if (window.asterDesktop) return families;
    familyInventory = { expires: Date.now() + 60_000, families };
    void families.catch(() => {
      if (familyInventory?.families === families) familyInventory = undefined;
    });
  }
  return familyInventory.families;
}
