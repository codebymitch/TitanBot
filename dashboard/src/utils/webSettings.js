export const WEB_SETTINGS_STORAGE_KEY = 'fa_web_settings';
export const REDUCED_MOTION_STORAGE_KEY = 'fa_reduced_motion';
export const WEATHER_MODE_STORAGE_KEY = 'fa_weather_pref_v2';

const SEASON_LABELS = {
  snow: { id: 'snow', shortLabel: 'Winter ❄️', label: '❄️ Winter Snowfall', desc: 'Gentle drifting snowflakes' },
  winter: { id: 'snow', shortLabel: 'Winter ❄️', label: '❄️ Winter Snowfall', desc: 'Gentle drifting snowflakes' },
  spring: { id: 'spring', shortLabel: 'Spring 🌸', label: '🌸 Spring Breeze', desc: 'Sideways rolling blossom wind' },
  sun: { id: 'sun', shortLabel: 'Sunny ☀️', label: '☀️ Golden Sunbeams', desc: 'Warm diagonal light & motes' },
  sunny: { id: 'sun', shortLabel: 'Sunny ☀️', label: '☀️ Golden Sunbeams', desc: 'Warm diagonal light & motes' },
  rain: { id: 'rain', shortLabel: 'Rain 🌧️', label: '🌧️ Midnight Rain', desc: 'Angled rain & soft shimmer' },
  autumn: { id: 'autumn', shortLabel: 'Autumn 🍂', label: '🍂 Autumn Leaves', desc: 'Tumbling amber & crimson leaves' },
  off: { id: 'off', shortLabel: 'Off', label: 'Off (Obsidian)', desc: 'Clean pure dark canvas' },
};

const SOUTHERN_HEMISPHERE_TZ_RE =
  /^(Australia\/|Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Tahiti|Noumea|Port_Moresby)|America\/(Sao_Paulo|Argentina|Buenos_Aires|Santiago|Montevideo|Asuncion|La_Paz)|Africa\/(Johannesburg|Harare|Maputo|Windhoek|Lusaka|Gaborone)|Indian\/(Mauritius|Reunion|Antananarivo)|Antarctica\/)/i;

export function detectLocalSeason() {
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    tz = '';
  }
  const isSouth = SOUTHERN_HEMISPHERE_TZ_RE.test(tz);
  const month = new Date().getMonth(); // 0 = Jan ... 11 = Dec
  const northEquiv = isSouth ? (month + 6) % 12 : month;

  if (northEquiv === 11 || northEquiv <= 1) return 'winter';
  if (northEquiv >= 2 && northEquiv <= 4) return 'spring';
  if (northEquiv >= 5 && northEquiv <= 7) {
    if (/^(Asia|Indian)\//i.test(tz)) return 'rain';
    return 'sunny';
  }
  return 'autumn';
}

export const getAutoSeason = detectLocalSeason;

export function normalizeWeatherId(mode) {
  if (!mode || mode === 'auto') return 'auto';
  if (mode === 'winter') return 'snow';
  if (mode === 'sunny') return 'sun';
  if (SEASON_LABELS[mode]) return SEASON_LABELS[mode].id;
  return 'auto';
}

export function resolveEffectiveWeather(mode) {
  const normalized = normalizeWeatherId(mode);
  if (normalized === 'auto') {
    const autoSeason = detectLocalSeason();
    return SEASON_LABELS[autoSeason]?.id || 'snow';
  }
  return normalized;
}

export function getWeatherModes() {
  const autoMeta = SEASON_LABELS[detectLocalSeason()] || SEASON_LABELS.snow;
  return [
    { id: 'auto', label: `Auto (${autoMeta.shortLabel})`, desc: 'Auto-detected from your timezone & season' },
    { id: 'spring', label: '🌸 Spring Breeze', desc: 'Sideways rolling blossom wind' },
    { id: 'sun', label: '☀️ Golden Sunbeams', desc: 'Warm diagonal light & motes' },
    { id: 'rain', label: '🌧️ Midnight Rain', desc: 'Angled rain & soft shimmer' },
    { id: 'autumn', label: '🍂 Autumn Leaves', desc: 'Tumbling amber & crimson leaves' },
    { id: 'snow', label: '❄️ Winter Snowfall', desc: 'Gentle drifting snowflakes' },
    { id: 'off', label: 'Off (Obsidian)', desc: 'Clean pure dark canvas' },
  ];
}

export const WEATHER_MODES = getWeatherModes();

const VALID_WEATHERS = new Set(['auto', 'off', 'spring', 'rain', 'sun', 'sunny', 'snow', 'winter', 'autumn']);

export const DEFAULT_WEB_SETTINGS = {
  motion: 'full', // 'full' | 'reduced'
  density: 'spacious', // 'spacious' | 'compact'
  accent: 'gold-blue', // 'gold-blue' | 'mono'
  weather: 'auto', // 'auto' | 'off' | 'spring' | 'rain' | 'sun' | 'snow' | 'autumn'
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
    const explicitWeatherV2 = window.localStorage.getItem(WEATHER_MODE_STORAGE_KEY);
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
    // Only honor explicit v2 weather preference; stale v1 'off' resets cleanly to 'auto'
    const weather =
      explicitWeatherV2 && VALID_WEATHERS.has(explicitWeatherV2)
        ? normalizeWeatherId(explicitWeatherV2)
        : 'auto';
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
  const rawWeather = VALID_WEATHERS.has(settings?.weather) ? normalizeWeatherId(settings.weather) : 'auto';
  const resolved = {
    motion: settings?.motion === 'reduced' ? 'reduced' : 'full',
    density: settings?.density === 'compact' ? 'compact' : 'spacious',
    accent: settings?.accent === 'mono' ? 'mono' : 'gold-blue',
    weather: resolveEffectiveWeather(rawWeather),
  };
  const root = document.documentElement;
  root.setAttribute('data-motion', resolved.motion);
  root.setAttribute('data-density', resolved.density);
  root.setAttribute('data-accent', resolved.accent);
  root.setAttribute('data-weather', resolved.weather);
}

export function saveWebSettings(settings) {
  const weather = VALID_WEATHERS.has(settings?.weather) ? normalizeWeatherId(settings.weather) : 'auto';
  const resolved = {
    motion: settings?.motion === 'reduced' ? 'reduced' : 'full',
    density: settings?.density === 'compact' ? 'compact' : 'spacious',
    accent: settings?.accent === 'mono' ? 'mono' : 'gold-blue',
    weather,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEB_SETTINGS_STORAGE_KEY, JSON.stringify(resolved));
      window.localStorage.setItem(WEATHER_MODE_STORAGE_KEY, resolved.weather);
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
