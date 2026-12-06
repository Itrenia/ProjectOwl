/**
 * Light (Cream Sode) and dark (Night) themes, shared with Itrenia Hub.
 *
 * Both apps read and write the same localStorage key, so on itrenia.com one
 * choice themes the Hub and ItreSplit alike. Until someone picks, the device's
 * prefers-color-scheme decides, and the page follows it live.
 *
 * The colours themselves live in globals.css: :root is light, and
 * :root[data-theme="dark"] re-points the same tokens to Night.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "itrenia-theme";

/**
 * Runs first in <head>, before any paint, so a saved dark choice never
 * flashes cream. Kept byte-for-byte in step with the Hub's pages.
 */
export const THEME_INIT_SCRIPT =
  "try{var t=localStorage.getItem('itrenia-theme');document.documentElement.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}";

/** Browser chrome colour per theme (Android toolbar, Safari tab bar). */
export const THEME_COLOR: Record<Theme, string> = {
  light: "#243b8f",
  dark: "#0a0d14",
};

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function savedTheme(): Theme | null {
  try {
    const t = localStorage.getItem(THEME_STORAGE_KEY);
    return t === "light" || t === "dark" ? t : null;
  } catch {
    return null;
  }
}

/** Paints a theme without remembering it. */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", THEME_COLOR[theme]));
  document.dispatchEvent(new CustomEvent("themechange", { detail: theme }));
}

/** An explicit choice: remembered, and it stops the page following the device. */
export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode: the switch still applies to this page.
  }
  applyTheme(theme);
}

/**
 * Syncs the browser chrome to the theme the head script chose, then follows
 * the device setting until the person makes a choice. Returns a cleanup.
 */
export function startThemeSync(): () => void {
  applyTheme(currentTheme());
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = (event: MediaQueryListEvent) => {
    if (!savedTheme()) applyTheme(event.matches ? "dark" : "light");
  };
  system.addEventListener("change", onChange);
  return () => system.removeEventListener("change", onChange);
}
