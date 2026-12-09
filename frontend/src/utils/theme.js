import { useEffect, useState, useCallback } from 'react';

export const THEME_STORAGE_KEY = 'chaostudio_theme_v2';
export const THEME_CHANGE_EVENT = 'chaostudio-theme-change';

const THEME_META_COLORS = {
  light: '#F7F8FA',
  dark: '#121A29',
};

export function getChaoTheme() {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage restrictions
    }
  }
  return 'light';
}

export function applyChaoTheme(nextTheme, { persist = true } = {}) {
  const resolved = nextTheme === 'dark' ? 'dark' : 'light';
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_META_COLORS[resolved]);
    }
  }
  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, resolved);
    } catch {
      // Ignore storage restrictions
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme: resolved } })
    );
  }
  return resolved;
}

export function toggleChaoTheme() {
  const next = getChaoTheme() === 'dark' ? 'light' : 'dark';
  return applyChaoTheme(next);
}

export function useChaoTheme() {
  const [theme, setThemeState] = useState(() => getChaoTheme());

  useEffect(() => {
    // Sync initial attribute without overwriting user preference
    const current = getChaoTheme();
    if (document.documentElement.getAttribute('data-theme') !== current) {
      applyChaoTheme(current, { persist: false });
    }

    const handleThemeEvent = (e) => {
      const updated = e?.detail?.theme || getChaoTheme();
      setThemeState(updated);
    };
    const handleStorage = (e) => {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        applyChaoTheme(e.newValue, { persist: false });
        setThemeState(e.newValue);
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setTheme = useCallback((next) => {
    const resolved = applyChaoTheme(next);
    setThemeState(resolved);
  }, []);

  const toggleTheme = useCallback(() => {
    const resolved = toggleChaoTheme();
    setThemeState(resolved);
  }, []);

  return { theme, isDark: theme === 'dark', setTheme, toggleTheme };
}

