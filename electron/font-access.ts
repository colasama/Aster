import { type BrowserWindow, ipcMain } from "electron";

interface FontInventory {
  generation: number;
  fonts: unknown[];
  names: string[];
}

interface InventoryCache {
  snapshot?: FontInventory;
  pending?: Promise<FontInventory>;
}

let current: InventoryCache = {};

/** Preview and desktop bridge generations belong to separate native processes. */
export function invalidateFontInventory() {
  // An in-flight response may finish, but can only populate its old cache.
  current = {};
}

export function registerFontAccess(
  window: () => BrowserWindow | undefined,
  read: (knownGeneration?: number) => Promise<unknown>,
) {
  const inventory = async (cache: InventoryCache): Promise<FontInventory> => {
    const value = await read(cache.snapshot?.generation);
    if (value === null && cache.snapshot) return cache.snapshot;
    const result = value as Partial<FontInventory> | null;
    if (
      !result ||
      typeof result.generation !== "number" ||
      !Number.isSafeInteger(result.generation) ||
      !Array.isArray(result.fonts) ||
      !Array.isArray(result.names)
    ) {
      throw new Error("Invalid native font inventory");
    }
    cache.snapshot = { generation: result.generation, fonts: result.fonts, names: result.names };
    return cache.snapshot;
  };
  for (const [channel, field] of [
    ["aster:fonts-list", "fonts"],
    ["aster:font-family-names", "names"],
  ] as const) {
    ipcMain.handle(channel, async (event) => {
      if (event.sender !== window()?.webContents || event.senderFrame !== event.sender.mainFrame)
        throw new Error("Font inventory is restricted to the editor");
      const cache = current;
      cache.pending ??= inventory(cache);
      const request = cache.pending;
      try {
        return (await request)[field];
      } finally {
        if (cache.pending === request) cache.pending = undefined;
      }
    });
  }
}
