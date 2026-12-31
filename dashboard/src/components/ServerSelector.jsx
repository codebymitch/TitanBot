import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, LogOut, Plus, RefreshCw, X } from 'lucide-react';

export default function ServerSelector({
  user,
  guilds = [],
  installingId,
  refreshing,
  onRefresh,
  onBack,
  onSelectAdmin,
  onInstall,
  onLogout,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [legalModal, setLegalModal] = useState(null); // 'terms' | 'privacy' | null
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    function handleEsc(e) {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setLegalModal(null);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  // Filter strictly to servers where user holds ADMINISTRATOR / MANAGE_GUILD / owner,
  // sorted with Bot Active first, Bot Not Added second.
  const manageableGuilds = useMemo(() => {
    return (Array.isArray(guilds) ? guilds : [])
      .filter((g) => Boolean(g.canManage || g.owner))
      .sort((a, b) => {
        if (Boolean(a.installed) !== Boolean(b.installed)) {
          return a.installed ? -1 : 1;
        }
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [guilds]);

  const displayName = user?.global_name || user?.username || 'User';
  const avatarUrl = user?.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
    : null;

  return (
    <main className="sapphire-picker-page">
      {/* Subtle ambient bokeh shapes */}
      <div className="sapphire-bokeh-layer" aria-hidden="true">
        <div className="sapphire-bokeh sapphire-bokeh-gold" />
        <div className="sapphire-bokeh sapphire-bokeh-blue" />
        <div className="sapphire-bokeh sapphire-bokeh-soft" />
      </div>

      <div className="sapphire-picker-center">
        {/* Top Brand Header */}
        <button type="button" className="sapphire-brand-header" onClick={onBack}>
          <span className="sapphire-crest">
            <img src="/assets/fallenangel-wings.webp" alt="" />
          </span>
          <span className="sapphire-brand-title">Fallen Angel</span>
        </button>

        {/* Compact Centered Sapphire Card */}
        <section className="sapphire-picker-card" aria-label="Server selection">
          <div className="sapphire-card-top">
            <span>Logged in as</span>
            <div className="sapphire-user-dropdown-wrap" ref={dropdownRef}>
              <button
                type="button"
                className="sapphire-user-trigger"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span className="sapphire-avatar-24">
                  {avatarUrl ? <img src={avatarUrl} alt="" /> : displayName.charAt(0).toUpperCase()}
                </span>
                <span>{displayName}</span>
                <ChevronDown size={13} style={{ color: '#9CA3AF' }} />
              </button>

              {menuOpen && (
                <div className="sapphire-dropdown-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="sapphire-dropdown-item"
                    disabled={refreshing}
                    onClick={() => {
                      setMenuOpen(false);
                      onRefresh();
                    }}
                  >
                    <RefreshCw size={14} className={refreshing ? 'fa-spin' : ''} />
                    <span>{refreshing ? 'Refreshing...' : 'Refresh Servers'}</span>
                  </button>
                  <div className="sapphire-dropdown-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="sapphire-dropdown-item danger"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                  >
                    <LogOut size={14} />
                    <span>Log out</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="sapphire-server-list sapphire-scroll">
            {manageableGuilds.length === 0 ? (
              <div className="sapphire-picker-empty">
                No Discord servers found where you hold Administrator or Manage Server permission.
              </div>
            ) : (
              manageableGuilds.map((guild) => {
                const isActive = Boolean(guild.installed);
                const isInstalling = installingId === guild.id;
                const iconUrl = guild.icon
                  ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`
                  : null;

                return (
                  <button
                    key={guild.id}
                    type="button"
                    disabled={isInstalling}
                    className={`sapphire-server-row ${isActive ? 'active' : 'inactive'}`}
                    onClick={() => {
                      if (isActive) {
                        onSelectAdmin(guild);
                      } else {
                        onInstall(guild);
                      }
                    }}
                  >
                    <div className="sapphire-server-left">
                      <span className="sapphire-guild-icon">
                        {iconUrl ? (
                          <img src={iconUrl} alt="" />
                        ) : (
                          (guild.name || 'S').charAt(0).toUpperCase()
                        )}
                      </span>
                      <span className="sapphire-server-name">{guild.name}</span>
                    </div>

                    {isActive ? (
                      <ChevronRight size={17} className="sapphire-row-chevron" />
                    ) : isInstalling ? (
                      <span className="spinner" />
                    ) : (
                      <Plus size={17} className="sapphire-row-chevron" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Minimal Footer */}
        <footer className="sapphire-picker-footer">
          <span>© 2026 Fallen Angel</span>
          <span aria-hidden="true">•</span>
          <button type="button" onClick={() => setLegalModal('terms')}>Terms</button>
          <span aria-hidden="true">•</span>
          <button type="button" onClick={() => setLegalModal('privacy')}>Privacy</button>
        </footer>
      </div>

      {legalModal && (
        <div className="fa-modal-backdrop" onClick={() => setLegalModal(null)}>
          <div className="fa-modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="fa-modal-head">
              <div>
                <div className="eyebrow" style={{ color: '#F5C418' }}>FALLEN ANGEL</div>
                <h3>{legalModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}</h3>
              </div>
              <button type="button" className="fa-icon-btn" onClick={() => setLegalModal(null)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="fa-modal-body" style={{ fontSize: 13.5, lineHeight: 1.65, color: '#9CA3AF' }}>
              {legalModal === 'terms' ? (
                <p style={{ margin: 0 }}>
                  Fallen Angel provides moderation, utility, ticket, leveling, and community automation tools for Discord
                  servers. Server administrators are responsible for configuring permissions, filters, and custom embeds
                  in compliance with Discord&apos;s Terms of Service and Community Guidelines.
                </p>
              ) : (
                <p style={{ margin: 0 }}>
                  Fallen Angel stores only server configuration, moderation cases, ticket transcripts, and gameplay
                  statistics in our encrypted PostgreSQL database. OAuth2 sessions use HttpOnly AES-GCM sealed cookies
                  and never expose tokens to the browser.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
