import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ClipboardList,
  Coins,
  ExternalLink,
  Gift,
  Hammer,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Ticket,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, newIdempotencyKey } from '../api';
import { DashboardSkeleton, ErrorBanner, ToastContainer } from './UiPrimitives';
import { WebsiteSettingsModal } from './WebsiteSettingsModal';
import OverviewPanel from './panels/OverviewPanel';
import GeneralSettingsPanel from './panels/GeneralSettingsPanel';
import CommandsPanel from './panels/CommandsPanel';
import MessagesPanel from './panels/MessagesPanel';
import CustomCommandsPanel from './panels/CustomCommandsPanel';
import ModerationPanel from './panels/ModerationPanel';
import LayoutSetupPanel from './panels/LayoutSetupPanel';
import RolesProgressionPanel from './panels/RolesProgressionPanel';
import ReactionRolesPanel from './panels/ReactionRolesPanel';
import WelcomePanel from './panels/WelcomePanel';
import LevelingEconomyPanel from './panels/LevelingEconomyPanel';
import GiveawaysBirthdaysPanel from './panels/GiveawaysBirthdaysPanel';
import TicketsPanel from './panels/TicketsPanel';
import LoggingPanel from './panels/LoggingPanel';

const PRIMARY_LINKS = [
  { key: 'general', label: 'General Settings', icon: Settings },
  { key: 'commands', label: 'Commands', icon: Terminal },
  { key: 'messages', label: 'Messages', icon: MessageSquare },
  { key: 'custom-commands', label: 'Custom Commands', icon: Sparkles },
];

const MODULE_LINKS = [
  { key: 'automod', label: 'Auto Moderation', icon: Shield },
  { key: 'moderation', label: 'Moderation', icon: Hammer },
  { key: 'layout', label: 'Layout & 1-Click Setup', icon: Rocket },
  { key: 'roles', label: 'Join & Grind Roles', icon: Users },
  { key: 'reaction-roles', label: 'Reaction Roles', icon: Sparkles },
  { key: 'welcome', label: 'Welcome & Boosts', icon: UserCheck },
  { key: 'economy', label: 'Economy & Casino', icon: Coins },
  { key: 'giveaways', label: 'Giveaways & Birthdays', icon: Gift },
  { key: 'tickets', label: 'Tickets & Transcripts', icon: Ticket },
  { key: 'logging', label: 'Logging', icon: ClipboardList },
];

const FEATURE_SEARCH_INDEX = [
  { tab: 'home', title: 'Home Overview', hint: 'Welcome bento grid & quick actions' },
  { tab: 'general', title: 'General Settings', hint: 'Prefix, Mod/Admin roles, Verification & Music DJ rules' },
  { tab: 'commands', title: 'Command Toggles', hint: 'Enable/disable slash commands, categories & channel rules' },
  { tab: 'messages', title: 'Messages & Auto-Panels', hint: 'Server Rules, Ticket Panel, Info Guides & Custom Embeds' },
  { tab: 'custom-commands', title: 'Custom Commands', hint: 'Prefix triggers & /customcmd tags' },
  { tab: 'automod', title: 'Auto Moderation', hint: 'Anti-spam, bad words, links, invites & anti-raid' },
  { tab: 'moderation', title: 'Moderation Cases & Warnings', hint: 'Live warn/timeout/kick/ban, mod cases, appeals & criminal records' },
  { tab: 'layout', title: 'Layout & 1-Click Setup', hint: 'Channel locks, categories, counters & Join-to-Create voice' },
  { tab: 'roles', title: 'Join & Grind Roles', hint: 'Auto-join roles, 6 level-tier roles & 5 economy habit badges' },
  { tab: 'reaction-roles', title: 'Reaction Roles', hint: 'Self-assignable role select menus' },
  { tab: 'welcome', title: 'Welcome & Boosts', hint: 'Join embed builder, goodbye & server boost messages' },
  { tab: 'economy', title: 'Economy, Crime & Casino', hint: 'Currency, starting balance, bail multipliers, casino bets & XP' },
  { tab: 'giveaways', title: 'Giveaways & Birthdays', hint: 'Launch giveaways, reroll drops & birthday announcements' },
  { tab: 'tickets', title: 'Tickets & Transcripts', hint: 'Deploy ticket panels, Support Staff role & HTML transcripts' },
  { tab: 'logging', title: 'Logging', hint: 'Audit, application & report log channels and event toggles' },
];

export default function DashboardShell({
  server,
  guilds = [],
  user,
  onSelectServer,
  onInstallBot,
  onSwitchServer,
  onLanding,
  onSwitchToMember,
  onLogout,
}) {
  const [tab, setTab] = useState('home');
  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncDone, setSyncDone] = useState(false);
  const [error, setError] = useState(null);
  const [toasts, setToasts] = useState([]);

  // Topbar UI state
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const switcherRef = useRef(null);
  const userMenuRef = useRef(null);
  const searchRef = useRef(null);
  const bundleRef = useRef(null);
  bundleRef.current = bundle;

  useEffect(() => {
    function handleOutside(e) {
      if (switcherRef.current && !switcherRef.current.contains(e.target)) setSwitcherOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchFocused(false);
    }
    function handleEsc(e) {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setUserMenuOpen(false);
        setSearchFocused(false);
        setMobileNavOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 150);
  }, []);

  const pushToast = useCallback((toast) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id, exiting: false }]);
    setTimeout(() => {
      dismissToast(id);
    }, 4200);
  }, [dismissToast]);

  const loadBundle = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setSyncing(true);
    setError(null);
    try {
      const data = await apiRequest(`/api/guilds/${server.id}/bundle`, { timeoutMs: 12000 });
      setBundle(data);
      if (silent) {
        setSyncDone(true);
        setTimeout(() => setSyncDone(false), 1400);
      }
    } catch (err) {
      setError(err.message || 'Failed to load server dashboard.');
    } finally {
      setSyncing(false);
      if (!silent) setLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    setTab('home');
    loadBundle();
  }, [loadBundle]);

  const patchConfig = useCallback(async (domain, patch, successMessage = 'Settings saved') => {
    const prevBundle = bundleRef.current;
    const prevCfg = prevBundle?.guildConfig || {};

    const rollbackPatch = {};
    for (const key of Object.keys(patch)) {
      rollbackPatch[key] = prevCfg[key] !== undefined ? prevCfg[key] : null;
    }

    // Immediate <16ms optimistic UI update + confirmation toast
    if (prevBundle) {
      setBundle((curr) =>
        curr
          ? {
              ...curr,
              guildConfig: { ...(curr.guildConfig || {}), ...patch },
            }
          : curr
      );
    }

    pushToast({
      type: 'success',
      title: successMessage,
      onUndo: async () => {
        if (prevBundle) {
          setBundle((curr) => (curr ? { ...curr, guildConfig: prevCfg } : curr));
        }
        try {
          const reverted = await apiRequest(`/api/guilds/${server.id}/config`, {
            method: 'PATCH',
            body: { domain, patch: rollbackPatch },
            timeoutMs: 10000,
          });
          setBundle((curr) =>
            curr
              ? {
                  ...curr,
                  guildConfig: reverted?.guildConfig || { ...(curr.guildConfig || {}), ...rollbackPatch },
                }
              : curr
          );
          pushToast({ type: 'info', title: 'Change undone' });
        } catch (undoErr) {
          pushToast({ type: 'error', title: 'Could not undo change', message: undoErr.message });
        }
      },
    });

    try {
      const res = await apiRequest(`/api/guilds/${server.id}/config`, {
        method: 'PATCH',
        body: { domain, patch },
        timeoutMs: 10000,
      });

      if (res?.guildConfig) {
        setBundle((curr) => (curr ? { ...curr, guildConfig: res.guildConfig } : curr));
      }
      return res;
    } catch (err) {
      if (prevBundle) {
        setBundle((curr) => (curr ? { ...curr, guildConfig: prevCfg } : curr));
      }
      pushToast({
        type: 'error',
        title: 'Could not save settings — reverted',
        message: err.message || 'Please try again.',
      });
      throw err;
    }
  }, [server.id, pushToast]);

  const runAction = useCallback(async (action, payload, successMessage = 'Changes saved') => {
    try {
      const res = await apiRequest(`/api/guilds/${server.id}/actions/${action}`, {
        method: 'POST',
        body: payload,
        idempotencyKey: newIdempotencyKey(),
        timeoutMs: 12000,
      });
      pushToast({
        type: 'success',
        title: successMessage,
      });
      return res;
    } catch (err) {
      pushToast({ type: 'error', title: 'Action could not complete', message: err.message });
      throw err;
    }
  }, [server.id, pushToast]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return FEATURE_SEARCH_INDEX.filter(
      (item) => item.title.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const manageableGuilds = useMemo(() => {
    return (Array.isArray(guilds) ? guilds : [])
      .filter((g) => Boolean(g.canManage || g.owner))
      .sort((a, b) => {
        if (Boolean(a.installed) !== Boolean(b.installed)) return a.installed ? -1 : 1;
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [guilds]);

  const guildIcon = server.icon
    ? `https://cdn.discordapp.com/icons/${server.id}/${server.icon}.png?size=64`
    : null;
  const userName = user?.global_name || user?.username || 'User';
  const userAvatar = user?.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
    : null;

  function selectTab(nextTab) {
    setTab(nextTab);
    setMobileNavOpen(false);
    setSearchFocused(false);
  }

  return (
    <div className="sapphire-dash-shell">
      {/* 1. Full-Width Top Bar */}
      <header className="sapphire-topbar">
        <div className="sapphire-topbar-left">
          <button
            type="button"
            className="sapphire-mobile-menu-btn"
            aria-label="Toggle navigation"
            onClick={() => setMobileNavOpen((o) => !o)}
          >
            <Menu size={17} />
          </button>

          <button
            type="button"
            className="sapphire-top-logo"
            onClick={() => (onLanding ? onLanding() : selectTab('home'))}
            title="Return to Landing Page"
            aria-label="Return to Landing Page"
          >
            <span className="sapphire-top-logo-icon">
              <img src="/assets/fallenangel-wings.webp" alt="Fallen Angel" />
            </span>
          </button>

          {/* Compact Server Switcher Pill */}
          <div className="sapphire-switcher-wrap" ref={switcherRef}>
            <button
              type="button"
              className="sapphire-switcher-pill"
              aria-expanded={switcherOpen}
              onClick={() => setSwitcherOpen((o) => !o)}
            >
              <span className="sapphire-avatar-24" style={{ width: 22, height: 22 }}>
                {guildIcon ? <img src={guildIcon} alt="" /> : (server.name || 'S').charAt(0).toUpperCase()}
              </span>
              <span>{server.name}</span>
              <ChevronDown size={13} style={{ color: '#9CA3AF', flexShrink: 0 }} />
            </button>

            {switcherOpen && (
              <div className="sapphire-switcher-dropdown">
                <div className="sapphire-switcher-list sapphire-scroll">
                  {manageableGuilds
                    .filter((g) => g.installed)
                    .map((g) => {
                      const icon = g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64` : null;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className="sapphire-dropdown-item"
                          style={g.id === server.id ? { background: 'rgba(37,99,235,0.16)', color: '#fff' } : undefined}
                          onClick={() => {
                            setSwitcherOpen(false);
                            if (g.id !== server.id) onSelectServer?.(g);
                          }}
                        >
                          <span className="sapphire-avatar-24" style={{ width: 20, height: 20, fontSize: 10 }}>
                            {icon ? <img src={icon} alt="" /> : (g.name || 'S').charAt(0).toUpperCase()}
                          </span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                            {g.name}
                          </span>
                          {g.id === server.id && <Check size={13} style={{ color: '#60A5FA' }} />}
                        </button>
                      );
                    })}
                </div>
                <div className="sapphire-dropdown-sep" />
                <button
                  type="button"
                  className="sapphire-dropdown-item"
                  onClick={() => {
                    setSwitcherOpen(false);
                    if (onInstallBot) {
                      window.location.href = '/auth/install?return_to=dashboard';
                    }
                  }}
                >
                  <Plus size={14} style={{ color: '#60A5FA' }} />
                  <span>Invite to new server</span>
                </button>
                <button
                  type="button"
                  className="sapphire-dropdown-item"
                  onClick={() => {
                    setSwitcherOpen(false);
                    onSwitchServer?.();
                  }}
                >
                  <ArrowLeftRight size={14} style={{ color: '#F5C418' }} />
                  <span>All Servers</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Center Feature Search */}
        <div className="sapphire-topbar-center" ref={searchRef}>
          <div className="sapphire-search-box">
            <Search size={14} style={{ color: '#9CA3AF', flexShrink: 0 }} />
            <input
              type="text"
              value={searchQuery}
              placeholder="Search modules & settings..."
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="sapphire-search-clear"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  setSearchFocused(false);
                }}
              >
                <X size={12} />
              </button>
            )}
          </div>

          {searchFocused && searchQuery.trim() && (
            <div className="sapphire-search-results sapphire-scroll">
              {searchResults.length === 0 ? (
                <div style={{ padding: '12px 10px', fontSize: 12.5, color: '#9CA3AF' }}>
                  No matching features found.
                </div>
              ) : (
                searchResults.map((hit) => (
                  <button
                    key={hit.tab}
                    type="button"
                    className="sapphire-search-hit"
                    onClick={() => {
                      selectTab(hit.tab);
                      setSearchQuery('');
                    }}
                  >
                    <div>
                      <strong>{hit.title}</strong>
                      <span>{hit.hint}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Right User Dropdown */}
        <div className="sapphire-topbar-right" ref={userMenuRef}>
          <button
            type="button"
            className="sapphire-user-trigger"
            aria-expanded={userMenuOpen}
            onClick={() => setUserMenuOpen((o) => !o)}
          >
            <span className="sapphire-avatar-24">
              {userAvatar ? <img src={userAvatar} alt="" /> : userName.charAt(0).toUpperCase()}
            </span>
            <span>{userName}</span>
            <ChevronDown size={13} style={{ color: '#9CA3AF' }} />
          </button>

          {userMenuOpen && (
            <div className="sapphire-dropdown-menu">
              <button
                type="button"
                className="sapphire-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onSwitchServer?.();
                }}
              >
                <LayoutGrid size={14} />
                <span>Switch Server</span>
              </button>
              <button
                type="button"
                className="sapphire-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  setSettingsOpen(true);
                }}
              >
                <SlidersHorizontal size={14} style={{ color: '#F5C418' }} />
                <span>Website Settings</span>
              </button>
              <button
                type="button"
                className="sapphire-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onSwitchToMember?.();
                }}
              >
                <UserCheck size={14} />
                <span>Member Portal</span>
              </button>
              <button
                type="button"
                className="sapphire-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onLanding?.();
                }}
              >
                <ExternalLink size={14} />
                <span>Landing Page</span>
              </button>
              <div className="sapphire-dropdown-sep" />
              <button
                type="button"
                className="sapphire-dropdown-item danger"
                onClick={() => {
                  setUserMenuOpen(false);
                  onLogout?.();
                }}
              >
                <LogOut size={14} />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="sapphire-body">
        {mobileNavOpen && (
          <div className="sapphire-sidebar-backdrop" onClick={() => setMobileNavOpen(false)} />
        )}

        {/* 2. Clean Left Sidebar */}
        <aside className={`sapphire-sidebar sapphire-scroll ${mobileNavOpen ? 'open' : ''}`}>
          <div className="sapphire-sidebar-top">
            <button
              type="button"
              className={`sapphire-home-pill ${tab === 'home' ? 'active' : ''}`}
              onClick={() => selectTab('home')}
            >
              <Home size={16} />
              <span>Home</span>
            </button>

            <button
              type="button"
              className="sapphire-fetch-pill"
              title="Fetch latest Discord roles & channels"
              onClick={async () => {
                await loadBundle({ silent: true });
                pushToast({ type: 'success', title: 'Roles and channels refreshed' });
              }}
            >
              {syncDone ? (
                <Check size={14} style={{ color: '#34D399' }} />
              ) : (
                <RefreshCw size={14} className={syncing ? 'fa-spin' : ''} />
              )}
              <span>Fetch roles/channels</span>
            </button>
          </div>

          {PRIMARY_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={`sapphire-nav-link ${tab === item.key ? 'active' : ''}`}
                onClick={() => selectTab(item.key)}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="sapphire-nav-section-label">MODULES</div>

          {MODULE_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={`sapphire-nav-link ${tab === item.key ? 'active' : ''}`}
                onClick={() => selectTab(item.key)}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="sapphire-sidebar-footer">
            <button
              type="button"
              className="sapphire-nav-link sapphire-nav-settings-btn"
              onClick={() => {
                setMobileNavOpen(false);
                setSettingsOpen(true);
              }}
            >
              <SlidersHorizontal size={15} style={{ color: '#F5C418' }} />
              <span>Website Settings</span>
            </button>
          </div>
        </aside>

        {/* 3. Main Canvas */}
        <main className="sapphire-main">
          <div className="sapphire-main-ambient" aria-hidden="true" />
          <div className="sapphire-main-inner">
            {tab !== 'home' && (
              <div className="sapphire-breadcrumb-bar">
                <button
                  type="button"
                  className="sapphire-back-overview-btn"
                  onClick={() => selectTab('home')}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Dashboard Overview</span>
                </button>
                <div className="sapphire-breadcrumb-trail" aria-label="Breadcrumb">
                  <span className="sapphire-breadcrumb-server">{server.name}</span>
                  <span className="sapphire-breadcrumb-sep">/</span>
                  <span className="sapphire-breadcrumb-module">
                    {[...PRIMARY_LINKS, ...MODULE_LINKS].find((m) => m.key === tab)?.label || 'Module'}
                  </span>
                </div>
              </div>
            )}

            <ErrorBanner error={error} onRetry={() => loadBundle()} />

            {loading && !bundle ? (
              <DashboardSkeleton />
            ) : bundle ? (
              <>
                {tab === 'home' && <OverviewPanel user={user} bundle={bundle} setTab={selectTab} />}

                {tab === 'general' && (
                  <GeneralSettingsPanel
                    bundle={bundle}
                    patchConfig={patchConfig}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'commands' && <CommandsPanel bundle={bundle} patchConfig={patchConfig} />}

                {tab === 'messages' && (
                  <MessagesPanel
                    bundle={bundle}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'custom-commands' && (
                  <CustomCommandsPanel
                    bundle={bundle}
                    patchConfig={patchConfig}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'automod' && (
                  <ModerationPanel
                    serverId={server.id}
                    bundle={bundle}
                    patchConfig={patchConfig}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                    initialSubTab="automod"
                  />
                )}

                {tab === 'moderation' && (
                  <ModerationPanel
                    serverId={server.id}
                    bundle={bundle}
                    patchConfig={patchConfig}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                    initialSubTab="cases"
                  />
                )}

                {tab === 'layout' && (
                  <LayoutSetupPanel
                    bundle={bundle}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'roles' && (
                  <RolesProgressionPanel
                    bundle={bundle}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'reaction-roles' && (
                  <ReactionRolesPanel
                    bundle={bundle}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'welcome' && <WelcomePanel bundle={bundle} runAction={runAction} />}

                {tab === 'economy' && <LevelingEconomyPanel bundle={bundle} patchConfig={patchConfig} />}

                {tab === 'giveaways' && (
                  <GiveawaysBirthdaysPanel
                    bundle={bundle}
                    patchConfig={patchConfig}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'tickets' && (
                  <TicketsPanel
                    serverId={server.id}
                    bundle={bundle}
                    patchConfig={patchConfig}
                    runAction={runAction}
                    reloadBundle={() => loadBundle({ silent: true })}
                  />
                )}

                {tab === 'logging' && <LoggingPanel bundle={bundle} patchConfig={patchConfig} />}
              </>
            ) : null}
          </div>
        </main>
      </div>

      <WebsiteSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        syncing={syncing}
        onRefreshCache={async () => {
          await loadBundle({ silent: true });
          pushToast({ type: 'success', title: 'Roles and channels refreshed' });
        }}
        onLogout={onLogout}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
