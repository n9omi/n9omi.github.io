// Per-visitor conveniences (rain on/off, motion paused). Kept out of the URL;
// storage can be missing or throw, in which case these just don't persist.
const KEY = "n9omi.matrix.";

export function getPref(name: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(KEY + name);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

export function setPref(name: string, value: boolean) {
  try { localStorage.setItem(KEY + name, value ? "1" : "0"); } catch { /* not persisted */ }
}
