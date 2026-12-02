export const DEFAULT_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
export const DEFAULT_STYLE_NIGHT_URL = 'https://tiles.openfreemap.org/styles/dark';

export function getMapStyleUrl(theme: 'light' | 'dark' = 'light'): string {
  if (theme === 'dark') {
    if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_MAP_STYLE_NIGHT_URL) {
      return import.meta.env.VITE_MAP_STYLE_NIGHT_URL;
    }
    return DEFAULT_STYLE_NIGHT_URL;
  }
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_MAP_STYLE_URL) {
    return import.meta.env.VITE_MAP_STYLE_URL;
  }
  return DEFAULT_STYLE_URL;
}
