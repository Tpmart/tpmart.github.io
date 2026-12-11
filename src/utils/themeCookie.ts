export type ThemeMode = 'light' | 'dark';

export const THEME_COOKIE_NAME = 'tpmart_theme';

export function parseThemeCookieString(cookieString: string): ThemeMode {
  if (!cookieString) return 'light';
  const parts = cookieString.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${THEME_COOKIE_NAME}=`)) continue;
    const rawVal = trimmed.slice(THEME_COOKIE_NAME.length + 1).trim();
    try {
      const decoded = decodeURIComponent(rawVal).toLowerCase();
      if (decoded === 'dark') return 'dark';
      if (decoded === 'light') return 'light';
    } catch {
      if (rawVal.toLowerCase() === 'dark') return 'dark';
    }
  }
  return 'light';
}

export function readThemeFromCookie(): ThemeMode {
  if (typeof document === 'undefined') return 'light';
  return parseThemeCookieString(document.cookie || '');
}

export function saveThemeToCookie(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const securePart =
    typeof window !== 'undefined' && window.location.protocol === 'https:'
      ? '; SameSite=None; Secure'
      : '; SameSite=Lax';
  document.cookie = `${THEME_COOKIE_NAME}=${encodeURIComponent(
    mode,
  )}; path=/; max-age=31536000${securePart}`;
}

export function applyThemeToDocument(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'dark') {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', mode === 'dark' ? '#0d1117' : '#f4f7fb');
  }
}
