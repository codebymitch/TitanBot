import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ClipboardList,
  CloudSun,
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
  Smile,
  Sparkles,
  Terminal,
  Ticket,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, newIdempotencyKey } from '../api';
import {
  DashboardSkeleton,
  GoldCrownIcon,
  SyncStatusContext,
  SyncStatusPill,
  ProBadge,
  ProUnlockModal,
  SwapContent,
  ToastContainer,
} from './UiPrimitives';
import { ConfettiBurst } from './motion/MotionPrimitives';
import { WebsiteSettingsModal } from './WebsiteSettingsModal';
import WeatherCanvas from './WeatherCanvas';
import { WEATHER_MODES, loadWebSettings, resolveEffectiveWeather, saveWebSettings } from '../utils/webSettings';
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
import PremiumPanel from './panels/PremiumPanel';
import ProCustomizationPanel from './panels/ProCustomizationPanel';
import EmojisPanel from './panels/EmojisPanel';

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
  { key: 'emojis', label: 'Emojis', icon: Smile },
  { key: 'logging', label: 'Logging', icon: ClipboardList },
];

const FEATURE_SEARCH_INDEX = [
  { tab: 'home', title: 'Home Overview', hint: 'Welcome bento grid & quick actions' },
  { tab: 'pro-studio', title: 'Pro Studio & Upgrades', hint: 'White-label bot, AI Auto-Mod, Card Studio, Voice XP & Feeds' },
  { tab: 'premium', title: 'FallenAngel Pro & Billing', hint: 'Upgrade server, UPI/Stripe checkout, Free Quests & billing' },
  { tab: 'emojis', title: 'Emojis & App Emoji Vault', hint: 'Upload, rename, delete or 1-click install 135+ emojis' },
  { tab: 'general', title: 'General Settings', hint: 'Prefix, Mod/Admin roles, Verification & Music DJ rules' },
  { tab: 'commands', title: 'Command Toggles', hint: 'Enable/disable slash commands, categories & channel rules' },
  { tab: 'messages', title: 'Messages & Auto-Panels', hint: 'Server Rules, Ticket Panel, Info Guides & Custom Embeds' },
  { tab: 'custom-commands', title: 'Custom Commands', hint: 'Prefix triggers & /customcmd tags' },
  { tab: 'automod', title: 'Auto Moderation', hint: 'Anti-spam, bad words, links, invites, AI Smart Shield & anti-raid' },
  { tab: 'moderation', title: 'Moderation Cases & Warnings', hint: 'Live warn/timeout/kick/ban, mod cases, appeals & criminal records' },
  { tab: 'layout', title: 'Layout & 1-Click Setup', hint: 'Channel locks, categories, counters & Join-to-Create voice' },
  { tab: 'roles', title: 'Join & Grind Roles', hint: 'Auto-join roles, 6 level-tier roles & 5 economy habit badges' },
  { tab: 'reaction-roles', title: 'Reaction Roles', hint: 'Self-assignable role select menus' },
  { tab: 'welcome', title: 'Welcome & Boosts', hint: 'Join embed builder, goodbye & server boost messages' },
  { tab: 'economy', title: 'Economy, Crime & Casino', hint: 'Currency, Voice XP, starting balance, bail multipliers & casino' },
  { tab: 'giveaways', title: 'Giveaways & Birthdays', hint: 'Launch giveaways, reroll drops & birthday announcements' },
  { tab: 'tickets', title: 'Tickets & Transcripts', hint: 'Deploy ticket panels, Auto-Helper, Support Staff & HTML/PDF export' },
  { tab: 'logging', title: 'Logging', hint: 'Audit, application & report log channels and 1-click log exports' },
];

export default function DashboardShell({
  server,
  guilds = [],
  user,
  initialTab = 'home',
  onSelectServer,
  onInstallBot,
  onSwitchServer,
  onLanding,
  onSwitchToMember,
  onLogout,
}) {
  const [tab, setTab] = useState(initialTab || 'home');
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
  const [unlockModalFeature, setUnlockModalFeature] = useState(null);
  const [weatherMode, setWeatherMode] = useState(() => loadWebSettings().weather || 'auto');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchActiveIdx, setSearchActiveIdx] = useState(0);
  const [celebrateKey, setCelebrateKey] = useState(0);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [liveSyncState, setLiveSyncState] = useState('synced');
  const [liveSyncError, setLiveSyncError] = useState(null);

  const switcherRef = useRef(null);
  const userMenuRef = useRef(null);
  const searchRef = useRef(null);
  const searchInputRef = useRef(null);
  const mainScrollRef = useRef(null);
  const bundleRef = useRef(null);
  bundleRef.current = bundle;

  // Per-field in-flight mutation tracker so stale server responses NEVER snap toggles back
  const pendingKeysRef = useRef(new Map());
  const patchSeqRef = useRef(0);
  const toastTimersRef = useRef(new Map());

  useEffect(() => {
    function handleOutside(e) {
      if (switcherRef.current && !switcherRef.current.contains(e.target)) setSwitcherOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchFocused(false);
    }
    function handleKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSearchOpen(true);
        } else {
          setSearchFocused(true);
          searchInputRef.current?.focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setUserMenuOpen(false);
        setSearchFocused(false);
        setMobileNavOpen(false);
        setMobileSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 150);
  }, []);

  const pushToast = useCallback(
    (toast) => {
      const dedupeKey = toast.dedupeKey || `${toast.type || 'info'}:${toast.title || ''}`;
      const existingTimer = toastTimersRef.current.get(dedupeKey);
      if (existingTimer) clearTimeout(existingTimer);

      const id = `toast_${dedupeKey}`;
      setToasts((prev) => {
        const filtered = prev.filter((t) => t.dedupeKey !== dedupeKey);
        return [...filtered.slice(-3), { ...toast, id, dedupeKey, exiting: false }];
      });

      const timer = setTimeout(() => {
        toastTimersRef.current.delete(dedupeKey);
        dismissToast(id);
      }, 3600);
      toastTimersRef.current.set(dedupeKey, timer);
    },
    [dismissToast]
  );

  // Helpers to deep-merge configs and apply pending field overrides
  const deepMergeCfg = (base, patch) => {
    const out = { ...(base || {}) };
    for (const [k, v] of Object.entries(patch || {})) {
      if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
        out[k] = deepMergeCfg(out[k], v);
      } else {
        out[k] = v;
      }
    }
    return out;
  };

  const collectLeafPaths = (obj, prefix = '', acc = []) => {
    for (const [k, v] of Object.entries(obj || {})) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        collectLeafPaths(v, path, acc);
      } else {
        acc.push([path, v]);
      }
    }
    return acc;
  };

  const setByPath = (obj, path, value) => {
    const parts = path.split('.');
    const root = { ...(obj || {}) };
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      cursor[p] = cursor[p] && typeof cursor[p] === 'object' && !Array.isArray(cursor[p]) ? { ...cursor[p] } : {};
      cursor = cursor[p];
    }
    cursor[parts[parts.length - 1]] = value;
    return root;
  };

  const getByPath = (obj, path) => {
    return path.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), obj);
  };

  const preserveNewerPendingKeys = useCallback((incomingCfg, mySeq = 0) => {
    let next = { ...(incomingCfg || {}) };
    for (const [path, entry] of pendingKeysRef.current.entries()) {
      if (entry.seq > mySeq) {
        next = setByPath(next, path, entry.value);
      }
    }
    return next;
  }, []);

  const loadBundle = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setSyncing(true);
      setError(null);
      try {
        const data = await apiRequest(`/api/guilds/${server.id}/bundle`, { timeoutMs: 12000 });
        setBundle((curr) => ({
          ...data,
          guildConfig: preserveNewerPendingKeys(data?.guildConfig || curr?.guildConfig || {}, 0),
        }));
        if (silent) {
          setSyncDone(true);
          setTimeout(() => setSyncDone(false), 1400);
        }
      } catch (err) {
        const msg = err?.message || 'Failed to load server dashboard.';
        setError(msg);
        pushToast({
          type: 'error',
          title: 'Could Not Load Dashboard',
          message: msg,
          dedupeKey: 'bundle-load-err',
          onRetry: () => loadBundle(),
        });
      } finally {
        setSyncing(false);
        if (!silent) setLoading(false);
      }
    },
    [server.id, preserveNewerPendingKeys]
  );

  useEffect(() => {
    pendingKeysRef.current.clear();
    setTab(initialTab || 'home');
    loadBundle();
  }, [loadBundle, initialTab]);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [tab, server?.id]);

  const patchConfig = useCallback(
    async (domain, patch, successMessage = 'Settings saved') => {
      const mySeq = ++patchSeqRef.current;
      const leaves = collectLeafPaths(patch);
      const prevSnapshots = [];
      const currentCfg = bundleRef.current?.guildConfig || {};

      for (const [path, val] of leaves) {
        const prevVal = getByPath(currentCfg, path);
        prevSnapshots.push([path, prevVal !== undefined ? prevVal : null]);
        pendingKeysRef.current.set(path, { seq: mySeq, value: val });
      }

      // Immediate <16ms functional optimistic update (prevents stale closure snap-back)
      setBundle((curr) =>
        curr
          ? {
              ...curr,
              guildConfig: deepMergeCfg(curr.guildConfig, patch),
            }
          : curr
      );

      const dedupeId = `${domain}:${leaves.map(([p]) => p).sort().join(',') || successMessage}`;

      pushToast({
        type: 'success',
        title: successMessage,
        dedupeKey: dedupeId,
        onUndo: async () => {
          const rollbackPatch = {};
          const undoSeq = ++patchSeqRef.current;
          for (const [path, prevVal] of prevSnapshots) {
            const parts = path.split('.');
            let ptr = rollbackPatch;
            for (let i = 0; i < parts.length - 1; i++) {
              ptr[parts[i]] = ptr[parts[i]] || {};
              ptr = ptr[parts[i]];
            }
            ptr[parts[parts.length - 1]] = prevVal;
            pendingKeysRef.current.set(path, { seq: undoSeq, value: prevVal });
          }

          setBundle((curr) =>
            curr ? { ...curr, guildConfig: deepMergeCfg(curr.guildConfig, rollbackPatch) } : curr
          );

          try {
            const reverted = await apiRequest(`/api/guilds/${server.id}/config`, {
              method: 'PATCH',
              body: { domain, patch: rollbackPatch },
              timeoutMs: 10000,
            });
            for (const [path] of prevSnapshots) {
              if (pendingKeysRef.current.get(path)?.seq === undoSeq) {
                pendingKeysRef.current.delete(path);
              }
            }
            if (reverted?.guildConfig) {
              setBundle((curr) =>
                curr
                  ? { ...curr, guildConfig: preserveNewerPendingKeys(reverted.guildConfig, undoSeq) }
                  : curr
              );
            }
            pushToast({ type: 'info', title: 'Change undone', dedupeKey: dedupeId });
          } catch (undoErr) {
            for (const [path] of prevSnapshots) {
              if (pendingKeysRef.current.get(path)?.seq === undoSeq) {
                pendingKeysRef.current.delete(path);
              }
            }
            pushToast({ type: 'error', title: 'Could not undo change', message: undoErr.message });
          }
        },
      });

      setLiveSyncState('saving');
      setLiveSyncError(null);

      try {
        const res = await apiRequest(`/api/guilds/${server.id}/config`, {
          method: 'PATCH',
          body: { domain, patch },
          timeoutMs: 10000,
        });

        for (const [path] of leaves) {
          if (pendingKeysRef.current.get(path)?.seq === mySeq) {
            pendingKeysRef.current.delete(path);
          }
        }

        setLiveSyncState(res?.syncStatus?.lastSyncStatus || 'synced');
        setLiveSyncError(res?.syncStatus?.lastSyncError || null);

        setBundle((curr) => {
          if (!curr) return curr;
          const nextLogs = res?.auditEntry
            ? [res.auditEntry, ...(curr.dashboardAuditLogs || []).filter((x) => x.id !== res.auditEntry.id)].slice(0, 60)
            : curr.dashboardAuditLogs;
          return {
            ...curr,
            ...(res?.guildConfig ? { guildConfig: preserveNewerPendingKeys(res.guildConfig, mySeq) } : {}),
            ...(res?.syncStatus ? { syncStatus: res.syncStatus } : {}),
            ...(nextLogs ? { dashboardAuditLogs: nextLogs } : {}),
          };
        });
        return res;
      } catch (err) {
        setLiveSyncState(err?.status === 403 || /permission/i.test(err?.message || '') ? 'permission_error' : 'error');
        setLiveSyncError(err?.message || 'Could not sync to Discord.');
        // Revert only fields where this request is still the latest mutation
        setBundle((curr) => {
          if (!curr) return curr;
          let revertedCfg = curr.guildConfig;
          for (const [path, prevVal] of prevSnapshots) {
            if (pendingKeysRef.current.get(path)?.seq === mySeq) {
              pendingKeysRef.current.delete(path);
              revertedCfg = setByPath(revertedCfg, path, prevVal);
            }
          }
          return { ...curr, guildConfig: revertedCfg };
        });
        pushToast({
          type: 'error',
          title: 'Could not save setting — reverted',
          message: err.message || 'Please try again.',
          dedupeKey: `err:${dedupeId}`,
        });
        throw err;
      }
    },
    [server.id, pushToast, preserveNewerPendingKeys]
  );

  const CELEBRATION_ACTIONS = useMemo(
    () =>
      new Set([
        'deploy-ticket-panel',
        'deploy-verification-panel',
        'deploy-reaction-role',
        'sync-progression-roles',
        'create-channel',
        'create-role',
        'save-message-template',
      ]),
    []
  );

  const runAction = useCallback(
    async (action, payload, successMessage = 'Changes saved') => {
      setLiveSyncState('saving');
      setLiveSyncError(null);
      try {
        const res = await apiRequest(`/api/guilds/${server.id}/actions/${action}`, {
          method: 'POST',
          body: payload,
          idempotencyKey: newIdempotencyKey(),
          timeoutMs: 12000,
        });
        setLiveSyncState(res?.syncStatus?.lastSyncStatus || 'synced');
        setLiveSyncError(res?.syncStatus?.lastSyncError || null);
        if (res?.syncStatus || res?.auditEntry) {
          setBundle((curr) => {
            if (!curr) return curr;
            const nextLogs = res?.auditEntry
              ? [res.auditEntry, ...(curr.dashboardAuditLogs || []).filter((x) => x.id !== res.auditEntry.id)].slice(0, 60)
              : curr.dashboardAuditLogs;
            return {
              ...curr,
              ...(res?.syncStatus ? { syncStatus: res.syncStatus } : {}),
              ...(nextLogs ? { dashboardAuditLogs: nextLogs } : {}),
            };
          });
        }
        pushToast({
          type: 'success',
          title: successMessage,
          dedupeKey: `action:${action}`,
        });
        if (CELEBRATION_ACTIONS.has(action)) {
          setCelebrateKey((k) => k + 1);
        }
        return res;
      } catch (err) {
        setLiveSyncState(err?.status === 403 || /permission/i.test(err?.message || '') ? 'permission_error' : 'error');
        setLiveSyncError(err?.message || 'Discord sync error.');
        pushToast({
          type: 'error',
          title: err?.status === 403 || /permission/i.test(err?.message || '') ? 'Check Bot Permissions' : 'Action could not complete',
          message: err.message,
          dedupeKey: `err:${action}`,
        });
        throw err;
      }
    },
    [server.id, pushToast, CELEBRATION_ACTIONS]
  );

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

  useEffect(() => {
    const syncWeather = (ev) => {
      const next = ev?.detail?.weather || loadWebSettings().weather || 'auto';
      setWeatherMode(next);
    };
    window.addEventListener('fa-web-settings-change', syncWeather);
    window.addEventListener('storage', syncWeather);
    return () => {
      window.removeEventListener('fa-web-settings-change', syncWeather);
      window.removeEventListener('storage', syncWeather);
    };
  }, []);

  const cycleWeather = () => {
    const idx = WEATHER_MODES.findIndex((m) => m.id === weatherMode);
    const next = WEATHER_MODES[(idx + 1) % WEATHER_MODES.length];
    const current = loadWebSettings();
    saveWebSettings({ ...current, weather: next.id });
    setWeatherMode(next.id);
    pushToast({
      type: 'success',
      title: `Atmosphere: ${next.label}`,
      message: next.desc,
      dedupeKey: 'weather-toggle',
    });
  };

  function selectTab(nextTab) {
    setTab(nextTab);
    setMobileNavOpen(false);
    setSearchFocused(false);
    if (typeof window !== 'undefined' && server?.id) {
      const targetPath = nextTab === 'premium' ? `/dashboard/${server.id}/premium` : `/dashboard/${server.id}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }

  const syncContextValue = useMemo(
    () => ({
      state:
        liveSyncState === 'saving'
          ? 'saving'
          : bundle?.syncStatus?.lastSyncStatus === 'permission_error'
            ? 'permission_error'
            : liveSyncState,
      lastSyncedAt: bundle?.syncStatus?.lastSyncedAt || null,
      lastError: liveSyncError || bundle?.syncStatus?.lastSyncError || null,
    }),
    [liveSyncState, liveSyncError, bundle?.syncStatus]
  );

  return (
    <SyncStatusContext.Provider value={syncContextValue}>
    <div className="sapphire-dash-shell">
      <WeatherCanvas mode={resolveEffectiveWeather(weatherMode)} />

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
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              placeholder="Search modules & settings... (⌘K)"
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchActiveIdx(0);
                setSearchFocused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSearchFocused(true);
                  setSearchActiveIdx((i) => (searchResults.length ? (i + 1) % searchResults.length : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSearchFocused(true);
                  setSearchActiveIdx((i) =>
                    searchResults.length ? (i - 1 + searchResults.length) % searchResults.length : 0
                  );
                } else if (e.key === 'Enter' && searchResults.length > 0) {
                  e.preventDefault();
                  const hit = searchResults[Math.min(searchActiveIdx, searchResults.length - 1)];
                  if (hit) {
                    selectTab(hit.tab);
                    setSearchQuery('');
                    setSearchActiveIdx(0);
                  }
                } else if (e.key === 'Escape') {
                  setSearchFocused(false);
                  searchInputRef.current?.blur();
                }
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="sapphire-search-clear"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  setSearchActiveIdx(0);
                  setSearchFocused(false);
                }}
              >
                <X size={12} />
              </button>
            )}
          </div>

          {searchFocused && searchQuery.trim() && (
            <div className="sapphire-search-results sapphire-scroll fa-command-palette">
              {searchResults.length === 0 ? (
                <div style={{ padding: '12px 10px', fontSize: 12.5, color: '#9CA3AF' }}>
                  No matching features found.
                </div>
              ) : (
                searchResults.map((hit, idx) => (
                  <button
                    key={hit.tab}
                    type="button"
                    className={`sapphire-search-hit ${idx === searchActiveIdx ? 'is-kbd-active' : ''}`}
                    onMouseEnter={() => setSearchActiveIdx(idx)}
                    onClick={() => {
                      selectTab(hit.tab);
                      setSearchQuery('');
                      setSearchActiveIdx(0);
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

        {/* Right Weather Quick-Toggle + Crown Upgrade Pill + User Dropdown */}
        <div className="sapphire-topbar-right" ref={userMenuRef}>
          <div className="fa-topbar-sync-wrap">
            <SyncStatusPill />
          </div>
          <button
            type="button"
            className="sapphire-mobile-search-btn"
            aria-label="Search dashboard modules"
            title="Search modules (⌘K)"
            onClick={() => {
              setSearchQuery('');
              setMobileSearchOpen(true);
            }}
          >
            <Search size={16} />
          </button>
          <button
            type="button"
            className="sapphire-reload-icon-btn"
            onClick={cycleWeather}
            style={{ width: 34, height: 34, minHeight: 34 }}
            title={`Atmosphere: ${WEATHER_MODES.find((m) => m.id === weatherMode)?.label || 'Off'} (click to cycle)`}
            aria-label="Cycle dashboard weather atmosphere"
          >
            <CloudSun size={15} style={{ color: weatherMode !== 'off' ? '#F5C418' : '#A1A1AA' }} />
          </button>

          <button
            type="button"
            className={`fa-topbar-crown-pill ${bundle?.entitlement?.isPro ? 'is-pro' : ''}`}
            onClick={() => selectTab('premium')}
            title="FallenAngel Pro & Billing"
          >
            <GoldCrownIcon size={15} />
            <span>
              {bundle?.entitlement?.isPro
                ? `Pro • ${String(bundle.entitlement.tier || 'mini').toUpperCase()}`
                : 'Upgrade'}
            </span>
          </button>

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

      {mobileSearchOpen && (
        <div
          className="fa-mobile-search-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Search dashboard modules"
          onClick={() => setMobileSearchOpen(false)}
        >
          <div className="fa-mobile-search-modal" onClick={(e) => e.stopPropagation()}>
            <div className="sapphire-search-box" style={{ marginBottom: 10 }}>
              <Search size={14} style={{ color: '#9CA3AF', flexShrink: 0 }} />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Jump to Welcome, Auto-Mod, Reaction Roles, Pro..."
                aria-label="Search features"
              />
              <button
                type="button"
                className="sapphire-search-clear"
                aria-label="Close search"
                onClick={() => setMobileSearchOpen(false)}
              >
                <X size={13} />
              </button>
            </div>
            <div style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {(searchResults.length > 0 ? searchResults : FEATURE_SEARCH_INDEX.slice(0, 8)).map((hit) => (
                <button
                  key={`${hit.module}:${hit.title}`}
                  type="button"
                  className="sapphire-search-hit"
                  onClick={() => {
                    navigateModule(hit.module);
                    setSearchQuery('');
                    setMobileSearchOpen(false);
                  }}
                >
                  <div>
                    <strong>{hit.title}</strong>
                    <span>{hit.hint}</span>
                  </div>
                  <ChevronRight size={14} style={{ color: '#6b7280', flexShrink: 0 }} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="sapphire-body">
        {mobileNavOpen && (
          <div className="sapphire-sidebar-backdrop" onClick={() => setMobileNavOpen(false)} />
        )}

        {/* 2. Clean Left Sidebar */}
        <aside className={`sapphire-sidebar sapphire-scroll ${mobileNavOpen ? 'open' : ''}`} data-lenis-prevent>
          <div className="sapphire-sidebar-top">
            <button
              type="button"
              className={`sapphire-home-pill ${tab === 'home' ? 'active' : ''}`}
              onClick={() => selectTab('home')}
            >
              <Home size={16} strokeWidth={2} />
              <span>Home</span>
            </button>

            <button
              type="button"
              className="sapphire-reload-icon-btn"
              title="Refresh roles & channels"
              aria-label="Refresh roles & channels"
              onClick={async () => {
                await loadBundle({ silent: true });
                pushToast({
                  type: 'success',
                  title: 'Roles and channels refreshed',
                  dedupeKey: 'fetch-meta',
                });
              }}
            >
              <SwapContent swapKey={syncDone ? 'done' : syncing ? 'sync' : 'idle'}>
                {syncDone ? (
                  <Check size={16} strokeWidth={2.2} style={{ color: '#34D399' }} />
                ) : (
                  <RefreshCw size={16} strokeWidth={2} className={syncing ? 'fa-spin' : ''} />
                )}
              </SwapContent>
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
                <Icon size={16} strokeWidth={2} />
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
                <Icon size={16} strokeWidth={2} />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="sapphire-sidebar-footer">
            <button
              type="button"
              className={`sapphire-nav-link fa-pro-nav-link ${tab === 'pro-studio' ? 'active' : ''}`}
              onClick={() => selectTab('pro-studio')}
            >
              <GoldCrownIcon size={16} />
              <span style={{ flex: 1 }}>Pro Studio</span>
              {!bundle?.entitlement?.isPro && <ProBadge />}
            </button>

            <button
              type="button"
              className={`sapphire-nav-link ${tab === 'premium' ? 'active' : ''}`}
              onClick={() => selectTab('premium')}
            >
              <GoldCrownIcon size={16} />
              <span>FallenAngel Pro</span>
            </button>

            <button
              type="button"
              className="sapphire-nav-link sapphire-nav-settings-btn"
              onClick={() => {
                setMobileNavOpen(false);
                setSettingsOpen(true);
              }}
            >
              <SlidersHorizontal size={16} strokeWidth={2} style={{ color: '#F5C418' }} />
              <span>Website Settings</span>
            </button>
          </div>
        </aside>

        {/* 3. Main Canvas */}
        <main ref={mainScrollRef} className="sapphire-main sapphire-scroll" data-lenis-prevent>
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
                    {tab === 'premium'
                      ? 'FallenAngel Pro'
                      : tab === 'pro-studio'
                        ? 'Pro Studio'
                        : [...PRIMARY_LINKS, ...MODULE_LINKS].find((m) => m.key === tab)?.label || 'Module'}
                  </span>
                </div>
              </div>
            )}

            {bundle?.entitlement?.inGracePeriod && tab !== 'premium' && (
              <div className="fa-grace-banner is-compact" role="alert">
                <div className="fa-grace-copy">
                  <GoldCrownIcon size={16} />
                  <span>
                    <strong>7-Day Growth Grace Period ({bundle.entitlement.graceDaysRemaining}d left):</strong>{' '}
                    Your server outgrew the <b>{bundle.entitlement.tier}</b> bracket.
                  </span>
                </div>
                <button
                  type="button"
                  className="sapphire-blue-btn btn-3d"
                  onClick={() => selectTab('premium')}
                >
                  <span>Upgrade Tier</span>
                </button>
              </div>
            )}

            {loading && !bundle ? (
              <DashboardSkeleton />
            ) : bundle ? (
              <div key={tab} className="sapphire-page-stage">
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
                    onRequestUnlock={setUnlockModalFeature}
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
                    onRequestUnlock={setUnlockModalFeature}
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

                {tab === 'economy' && (
                  <LevelingEconomyPanel
                    bundle={bundle}
                    patchConfig={patchConfig}
                    runAction={runAction}
                    onRequestUnlock={setUnlockModalFeature}
                  />
                )}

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
                    onRequestUnlock={setUnlockModalFeature}
                  />
                )}

                {tab === 'emojis' && (
                  <EmojisPanel
                    server={server}
                    session={{ user, isBotOwner: Boolean(user?.isBotOwner) }}
                    addToast={pushToast}
                    notifyError={(title, err) =>
                      pushToast({
                        type: 'error',
                        title,
                        message: typeof err === 'string' ? err : err?.message || 'Request failed.',
                      })
                    }
                  />
                )}

                {tab === 'logging' && (
                  <LoggingPanel
                    bundle={bundle}
                    patchConfig={patchConfig}
                    onRequestUnlock={setUnlockModalFeature}
                  />
                )}

                {tab === 'pro-studio' && (
                  <ProCustomizationPanel
                    server={server}
                    bundle={bundle}
                    reloadBundle={() => loadBundle({ silent: true })}
                    addToast={pushToast}
                    saveConfig={patchConfig}
                    onRequestUnlock={setUnlockModalFeature}
                  />
                )}

                {tab === 'premium' && (
                  <PremiumPanel
                    server={server}
                    user={user}
                    bundle={bundle}
                    reloadBundle={() => loadBundle({ silent: true })}
                    addToast={pushToast}
                    onOpenProCustomization={() => selectTab('pro-studio')}
                  />
                )}
              </div>
            ) : null}
          </div>
        </main>
      </div>

      <ProUnlockModal
        feature={unlockModalFeature}
        onClose={() => setUnlockModalFeature(null)}
        onGoPro={() => selectTab('premium')}
      />

      <WebsiteSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        syncing={syncing}
        onRefreshCache={async () => {
          await loadBundle({ silent: true });
          pushToast({
            type: 'success',
            title: 'Roles and channels refreshed',
            dedupeKey: 'fetch-meta',
          });
        }}
        onLogout={onLogout}
      />

      <ConfettiBurst triggerKey={celebrateKey} />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
    </SyncStatusContext.Provider>
  );
}
