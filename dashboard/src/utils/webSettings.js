export const WEB_SETTINGS_STORAGE_KEY = 'fa_web_settings';
export const REDUCED_MOTION_STORAGE_KEY = 'fa_reduced_motion';

export const WEATHER_MODES = [
  { id: 'off', label: 'Off (Obsidian)', desc: 'Clean pure dark canvas' },
  { id: 'spring', label: '🌸 Spring Breeze', desc: 'Sideways rolling blossom wind' },
  { id: 'rain', label: '🌧️ Midnight Rain', desc: 'Angled rain & soft shimmer' },
  { id: 'sun', label: '☀️ Golden Sunbeams', desc: 'Warm diagonal light & motes' },
  { id: 'snow', label: '❄️ Winter Snowfall', desc: 'Gentle drifting snowflakes' },
  { id: 'autumn', label: '🍂 Autumn Leaves', desc: 'Tumbling amber & crimson leaves' },
];

const VALID_WEATHERS = new Set(WEATHER_MODES.map((m) => m.id));

export const DEFAULT_WEB_SETTINGS = {
  motion: 'full', // 'full' | 'reduced'
  density: 'spacious', // 'spacious' | 'compact'
  accent: 'gold-blue', // 'gold-blue' | 'mono'
  weather: 'off', // 'off' | 'spring' | 'rain' | 'sun' | 'snow' | 'autumn'
};

export function isAppReducedMotion() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(REDUCED_MOTION_STORAGE_KEY) === 'true') {
      return true;
    }
  } catch {
    // Ignore storage access errors
  }
  return document.documentElement?.getAttribute('data-motion') === 'reduced';
}

export function loadWebSettings() {
  if (typeof window === 'undefined') return { ...DEFAULT_WEB_SETTINGS };
  try {
    const explicitReduced = window.localStorage.getItem(REDUCED_MOTION_STORAGE_KEY);
    const raw = window.localStorage.getItem(WEB_SETTINGS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const motion =
      explicitReduced === 'true'
        ? 'reduced'
        : explicitReduced === 'false'
          ? 'full'
          : parsed?.motion === 'reduced'
            ? 'reduced'
            : 'full';
    const weather = VALID_WEATHERS.has(parsed?.weather) ? parsed.weather : 'off';
    return {
      motion,
      density: parsed?.density === 'compact' ? 'compact' : 'spacious',
      accent: parsed?.accent === 'mono' ? 'mono' : 'gold-blue',
      weather,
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
    weather: VALID_WEATHERS.has(settings?.weather) ? settings.weather : 'off',
  };
  const root = document.documentElement;
  root.setAttribute('data-motion', resolved.motion);
  root.setAttribute('data-density', resolved.density);
  root.setAttribute('data-accent', resolved.accent);
  root.setAttribute('data-weather', resolved.weather);
}

export function saveWebSettings(settings) {
  const resolved = {
    motion: settings?.motion === 'reduced' ? 'reduced' : 'full',
    density: settings?.density === 'compact' ? 'compact' : 'spacious',
    accent: settings?.accent === 'mono' ? 'mono' : 'gold-blue',
    weather: VALID_WEATHERS.has(settings?.weather) ? settings.weather : 'off',
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEB_SETTINGS_STORAGE_KEY, JSON.stringify(resolved));
      window.localStorage.setItem(
        REDUCED_MOTION_STORAGE_KEY,
        resolved.motion === 'reduced' ? 'true' : 'false'
      );
      window.dispatchEvent(
        new CustomEvent('fa-motion-change', {
          detail: { reduced: resolved.motion === 'reduced' },
        })
      );
      window.dispatchEvent(
        new CustomEvent('fa-web-settings-change', {
          detail: resolved,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  applyWebSettings(resolved);
  return resolved;
}
