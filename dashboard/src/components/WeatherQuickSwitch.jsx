import React, { useEffect, useState } from 'react';
import { CloudSun } from 'lucide-react';
import { getWeatherModes, loadWebSettings, resolveEffectiveWeather, saveWebSettings } from '../utils/webSettings';
import { useToast } from './motion/MotionPrimitives';

export default function WeatherQuickSwitch({ variant = 'icon', className = '' }) {
  const toast = useToast();
  const [weatherMode, setWeatherMode] = useState(() => loadWebSettings().weather || 'auto');

  useEffect(() => {
    const sync = (ev) => {
      setWeatherMode(ev?.detail?.weather || loadWebSettings().weather || 'auto');
    };
    window.addEventListener('fa-web-settings-change', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('fa-web-settings-change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const modes = getWeatherModes();
  const currentMeta = modes.find((m) => m.id === weatherMode) || modes[0];
  const effective = resolveEffectiveWeather(weatherMode);
  const isActive = effective !== 'off';

  const handleCycle = () => {
    const idx = modes.findIndex((m) => m.id === weatherMode);
    const next = modes[(idx + 1) % modes.length];
    const current = loadWebSettings();
    saveWebSettings({ ...current, weather: next.id });
    setWeatherMode(next.id);
    toast?.push?.({
      type: 'success',
      title: `Atmosphere: ${next.label}`,
      message: next.desc,
      dedupeKey: 'fa-public-weather-toggle',
    });
  };

  if (variant === 'pill') {
    return (
      <button
        type="button"
        onClick={handleCycle}
        className={`fa-weather-pill-btn ${isActive ? 'is-active' : ''} ${className}`}
        title={`Atmosphere: ${currentMeta.label} — click to cycle`}
      >
        <CloudSun size={14} style={{ color: isActive ? '#F5C418' : '#A1A1AA', flexShrink: 0 }} />
        <span>{currentMeta.label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleCycle}
      className={`fa-nav-weather-btn ${isActive ? 'is-active' : ''} ${className}`}
      title={`Atmosphere: ${currentMeta.label} (click to cycle)`}
      aria-label={`Switch seasonal weather (${currentMeta.label})`}
    >
      <CloudSun size={15} style={{ color: isActive ? '#F5C418' : '#A1A1AA' }} />
    </button>
  );
}
