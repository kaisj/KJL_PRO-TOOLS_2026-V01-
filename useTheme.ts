import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'kjl.theme';

interface ThemeState {
  mode: ThemeMode;
  hasUserSelection: boolean;
}

function readInitialTheme(): ThemeState {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return { mode: saved, hasUserSelection: true };
    }
  } catch {
    // Continue with the system preference when local storage is unavailable.
  }

  return {
    mode: window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
    hasUserSelection: false,
  };
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeState>(readInitialTheme);
  const { mode, hasUserSelection } = theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.style.colorScheme = mode;

    if (!hasUserSelection) return;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // The selected theme remains active for this session.
    }
  }, [mode, hasUserSelection]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (event: MediaQueryListEvent) => {
      setThemeState(previous => previous.hasUserSelection
        ? previous
        : { ...previous, mode: event.matches ? 'light' : 'dark' });
    };

    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState(previous => ({
      mode: previous.mode === 'dark' ? 'light' : 'dark',
      hasUserSelection: true,
    }));
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState({ mode, hasUserSelection: true });
  }, []);

  return { mode, isDarkMode: mode === 'dark', toggleTheme, setTheme };
}

export default useTheme;
