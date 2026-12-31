export const WEB_SETTINGS_STORAGE_KEY = 'fa_web_settings';

export const DEFAULT_WEB_SETTINGS = {
  motion: 'full', // 'full' | 'reduced'
  density: 'spacious', // 'spacious' | 'compact'
  accent: 'gold-blue', // 'gold-blue' | 'mono'
};

export function loadWebSettings() {
  if (typeof window === 'undefined') return { ...DEFAULT_WEB_SETTINGS };
  try {
    const raw = window.localStorage.getItem(WEB_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WEB_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      motion: parsed?.motion === 'reduced' ? 'reduced' : 'full',
      density: parsed?.density === 'compact' ? 'compact' : 'spacious',
      accent: parsed?.accent === 'mono' ? 'mono' : 'gold-blue',
    };
  } catch {
    return { ...DEFAULT_WEB_SETTINGS };
  }
}

export function applyWebSettings(settings) {
  if (typeof document === 'undefined') return;
  const resolved = {
    motion: settings?.motion === 'reduced' ? 'reduced' : 'full',
    density: settings?.density === 'compact' ? 'compact' : 'spacious',
    accent: settings?.accent === 'mono' ? 'mono' : 'gold-blue',
  };
  const root = document.documentElement;
  root.setAttribute('data-motion', resolved.motion);
  root.setAttribute('data-density', resolved.density);
  root.setAttribute('data-accent', resolved.accent);
}

export function saveWebSettings(settings) {
  const resolved = {
    motion: settings?.motion === 'reduced' ? 'reduced' : 'full',
    density: settings?.density === 'compact' ? 'compact' : 'spacious',
    accent: settings?.accent === 'mono' ? 'mono' : 'gold-blue',
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEB_SETTINGS_STORAGE_KEY, JSON.stringify(resolved));
    } catch {
      // Ignore storage quota errors
    }
  }
  applyWebSettings(resolved);
  return resolved;
}
