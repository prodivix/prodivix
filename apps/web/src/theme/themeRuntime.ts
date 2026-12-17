import {
  createThemeFontFaceCss,
  createThemeStyleText,
  officialMonochromeDarkTheme,
  officialMonochromeLightTheme,
  validateThemeManifest,
  type ThemeManifest,
} from '@prodivix/themes';
import { resolveThemeFontSourceUrl } from './fontAssets';

export type StudioThemeMode = 'light' | 'dark';

const THEME_STYLE_ELEMENT_ID = 'prodivix-theme-runtime';
const THEME_STORAGE_KEY = 'prodivix.studio.theme';

const OFFICIAL_THEME_BY_MODE: Record<StudioThemeMode, ThemeManifest> = {
  light: officialMonochromeLightTheme,
  dark: officialMonochromeDarkTheme,
};

export const getInitialThemeMode = (): StudioThemeMode => {
  if (
    typeof localStorage !== 'undefined' &&
    typeof localStorage.getItem === 'function'
  ) {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
};

const ensureThemeStyleElement = (): HTMLStyleElement => {
  const existing = document.getElementById(THEME_STYLE_ELEMENT_ID);
  if (existing instanceof HTMLStyleElement) {
    return existing;
  }
  const styleEl = document.createElement('style');
  styleEl.id = THEME_STYLE_ELEMENT_ID;
  styleEl.dataset.prodivixThemeRuntime = 'true';
  document.head.appendChild(styleEl);
  return styleEl;
};

/**
 * Applies one of the official `@prodivix/themes` monochrome manifests onto `:root`,
 * keeping `@prodivix/ui` SCSS components and Tailwind CSS 4 utility tokens in lockstep.
 */
export const applyStudioTheme = (
  mode: StudioThemeMode,
  options: { persist?: boolean } = {}
): void => {
  if (typeof document === 'undefined') {
    return;
  }
  const manifest = OFFICIAL_THEME_BY_MODE[mode];
  const validation = validateThemeManifest(manifest);
  if (!validation.valid) {
    throw new Error(
      `Invalid official theme manifest "${manifest.id}": ${validation.errors
        .map((err) => `${err.path} ${err.message}`)
        .join('; ')}`
    );
  }

  const styleEl = ensureThemeStyleElement();
  styleEl.textContent = [
    createThemeStyleText(manifest),
    createThemeFontFaceCss(manifest.fonts, {
      resolveFontSourceUrl: resolveThemeFontSourceUrl,
    }),
  ]
    .filter(Boolean)
    .join('\n\n');

  const root = document.documentElement;
  root.dataset.theme = mode;
  root.dataset.themeId = manifest.id;
  root.style.colorScheme = mode;

  if (
    (options.persist ?? true) &&
    typeof localStorage !== 'undefined' &&
    typeof localStorage.setItem === 'function'
  ) {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  }
};
