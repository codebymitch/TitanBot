import React, { useEffect, useState } from 'react';
import { LogOut, Monitor, Palette, RefreshCw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { applyWebSettings, loadWebSettings, saveWebSettings } from '../utils/webSettings';

export function WebsiteSettingsModal({
  open,
  onClose,
  onRefreshCache,
  onLogout,
  syncing = false,
}) {
  const [settings, setSettings] = useState(() => loadWebSettings());

  useEffect(() => {
    if (open) {
      setSettings(loadWebSettings());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const updateSetting = (key, value) => {
    const next = saveWebSettings({ ...settings, [key]: value });
    setSettings(next);
    applyWebSettings(next);
  };

  return (
    <div
      className="sapphire-settings-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Website Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="sapphire-settings-drawer">
        <div className="sapphire-settings-header">
          <div className="sapphire-settings-title-wrap">
            <SlidersHorizontal size={18} className="sapphire-settings-icon" />
            <div>
              <h2>Website Settings</h2>
              <p>Customize performance, density, and visual accents for your browser.</p>
            </div>
          </div>
          <button
            type="button"
            className="sapphire-settings-close"
            onClick={onClose}
            aria-label="Close website settings"
          >
            <X size={16} />
          </button>
        </div>

        <div className="sapphire-settings-body">
          {/* 1. Motion & 60fps Mode */}
          <div className="sapphire-settings-group">
            <div className="sapphire-settings-group-head">
              <Sparkles size={15} />
              <span>Motion &amp; 60fps Mode</span>
            </div>
            <p className="sapphire-settings-group-desc">
              Choose full 60fps spring choreography or reduced instant transitions for zero latency.
            </p>
            <div className="sapphire-settings-segmented">
              <button
                type="button"
                className={settings.motion === 'full' ? 'is-active' : ''}
                onClick={() => updateSetting('motion', 'full')}
              >
                Full High-Craft Motion
              </button>
              <button
                type="button"
                className={settings.motion === 'reduced' ? 'is-active' : ''}
                onClick={() => updateSetting('motion', 'reduced')}
              >
                Reduced / Instant Snappy
              </button>
            </div>
          </div>

          {/* 2. Layout Density */}
          <div className="sapphire-settings-group">
            <div className="sapphire-settings-group-head">
              <Monitor size={15} />
              <span>Layout Density</span>
            </div>
            <p className="sapphire-settings-group-desc">
              Switch between breathable Sapphire spacing and tighter data-dense cards.
            </p>
            <div className="sapphire-settings-segmented">
              <button
                type="button"
                className={settings.density === 'spacious' ? 'is-active' : ''}
                onClick={() => updateSetting('density', 'spacious')}
              >
                Spacious (Default)
              </button>
              <button
                type="button"
                className={settings.density === 'compact' ? 'is-active' : ''}
                onClick={() => updateSetting('density', 'compact')}
              >
                Compact
              </button>
            </div>
          </div>

          {/* 3. Accent Highlight */}
          <div className="sapphire-settings-group">
            <div className="sapphire-settings-group-head">
              <Palette size={15} />
              <span>Accent Highlight</span>
            </div>
            <p className="sapphire-settings-group-desc">
              Use our signature Bright Gold &amp; Royal Blue prestige highlights or crisp monochrome.
            </p>
            <div className="sapphire-settings-segmented">
              <button
                type="button"
                className={settings.accent === 'gold-blue' ? 'is-active' : ''}
                onClick={() => updateSetting('accent', 'gold-blue')}
              >
                Bright Gold + Royal Blue
              </button>
              <button
                type="button"
                className={settings.accent === 'mono' ? 'is-active' : ''}
                onClick={() => updateSetting('accent', 'mono')}
              >
                Pure Monochrome
              </button>
            </div>
          </div>

          {/* 4. Quick Actions */}
          <div className="sapphire-settings-group sapphire-settings-actions-group">
            <div className="sapphire-settings-group-head">
              <span>Quick Cache &amp; Session</span>
            </div>
            <div className="sapphire-settings-action-row">
              {onRefreshCache && (
                <button
                  type="button"
                  className="sapphire-blue-btn"
                  onClick={() => {
                    onRefreshCache();
                  }}
                  disabled={syncing}
                >
                  <RefreshCw size={14} className={syncing ? 'fa-spin' : ''} />
                  <span>{syncing ? 'Syncing Cache...' : 'Quick Cache Refresh'}</span>
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  className="sapphire-danger-btn"
                  onClick={() => {
                    onClose?.();
                    onLogout();
                  }}
                >
                  <LogOut size={14} />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
