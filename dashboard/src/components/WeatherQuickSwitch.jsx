import React, { useEffect, useState } from 'react';
import { CloudSun } from 'lucide-react';
import { getWeatherModes, loadWebSettings, resolveEffectiveWeather, saveWebSettings } from '../utils/webSettings';
import { useToast } from './motion/MotionPrimitives';

export default function WeatherQuickSwitch({ variant = 'icon', className = '' }) {
  const toast = useToast();
  const [weatherMode, setWeatherMode] = useState('auto');

  useEffect(() => {
    setWeatherMode(String(loadWebSettings()?.weather || 'auto'));
    const sync = (ev) => {
      const next = ev?.detail?.weather || loadWebSettings()?.weather || 'auto';
      setWeatherMode(String(next));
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
  const labelText = String(currentMeta?.label || 'Auto');
  const descText = String(currentMeta?.desc || 'Seasonal atmosphere');
  const effective = resolveEffectiveWeather(weatherMode);
  const isActive = effective !== 'off';

  const handleCycle = () => {
    const idx = modes.findIndex((m) => m.id === weatherMode);
    const next = modes[(idx + 1) % modes.length] || modes[0];
    const current = loadWebSettings();
    saveWebSettings({ ...current, weather: next.id });
    setWeatherMode(String(next.id));
    toast?.push?.(`Atmosphere: ${String(next.label || next.id)}`, String(next.desc || ''));
  };

  if (variant === 'pill') {
    return (
      <button
        type="button"
        onClick={handleCycle}
        className={`fa-weather-pill-btn ${isActive ? 'is-active' : ''} ${className}`}
        title={`Atmosphere: ${labelText} — click to cycle`}
      >
        <CloudSun size={14} style={{ color: isActive ? '#F5C418' : '#A1A1AA', flexShrink: 0 }} />
        <span>{labelText}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleCycle}
      className={`fa-nav-weather-btn ${isActive ? 'is-active' : ''} ${className}`}
      title={`Atmosphere: ${labelText} (${descText})`}
      aria-label={`Switch seasonal weather (${labelText})`}
    >
      <CloudSun size={15} style={{ color: isActive ? '#F5C418' : '#A1A1AA' }} />
    </button>
  );
}
