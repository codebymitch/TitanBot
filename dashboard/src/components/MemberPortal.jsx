import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Award,
  Cake,
  ChevronDown,
  Coins,
  FileText,
  Gift,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../api';
import {
  DashboardSkeleton,
  ModuleHeader,
  OdometerNumber,
  SegmentedTabs,
  SettingsCard,
  SwapContent,
  ToastContainer,
  TranscriptModal,
} from './UiPrimitives';
import { WebsiteSettingsModal } from './WebsiteSettingsModal';

const PORTAL_NAV = [
  { key: 'overview', label: 'Overview', icon: Home },
  { key: 'leaderboards', label: 'Leaderboards', icon: Trophy },
  { key: 'events', label: 'Giveaways & Birthdays', icon: Gift },
  { key: 'commands', label: 'Custom Commands', icon: Sparkles },
  { key: 'transcripts', label: 'My Transcripts', icon: FileText },
];

export default function MemberPortal({
  server,
  guilds = [],
  user,
  onSelectMember,
  onBackToServers,
  onSwitchToAdmin,
  onLanding,
  onLogout,
}) {
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [boardTab, setBoardTab] = useState('xp');
  const [activeTranscript, setActiveTranscript] = useState(null);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const switcherRef = useRef(null);
  const userMenuRef = useRef(null);
  const mainScrollRef = useRef(null);

  const pushPortalToast = useCallback((toast) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    const onDown = (e) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target)) setSwitcherOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setUserMenuOpen(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const loadPortal = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await apiRequest(`/api/guilds/${server.id}/member-portal`);
        setData(res);
      } catch (err) {
        pushPortalToast({
          type: 'error',
          title: 'Could Not Load Portal',
          message: err.message || 'Please try again.',
          onRetry: () => loadPortal(false),
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [server.id, pushPortalToast]
  );

  useEffect(() => {
    loadPortal(false);
  }, [loadPortal]);

  async function openTranscript(channelId) {
    try {
      const res = await apiRequest(`/api/guilds/${server.id}/member-transcripts/${channelId}`);
      if (res.transcript) {
        setActiveTranscript(res.transcript);
      }
    } catch (err) {
      pushPortalToast({
        type: 'error',
        title: 'Transcript Unavailable',
        message: err.message || 'Could not load ticket transcript.',
      });
    }
  }

  function selectTab(nextTab) {
    setTab(nextTab);
    setMobileNavOpen(false);
    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
  }

  const installedGuilds = useMemo(
    () => (Array.isArray(guilds) ? guilds.filter((g) => g.installed) : []),
    [guilds]
  );

  const rank = data?.rank || {};
  const economy = data?.economy || {};
  const giveaways = data?.giveaways || [];
  const birthdays = Object.entries(data?.birthdays || {});
  const customCommands = data?.customCommands || [];
  const transcripts = data?.transcripts || [];
  const xpLeaderboard = data?.xpLeaderboard || [];
  const economyLeaderboard = data?.economyLeaderboard || [];

  const xpPct =
    rank.xpToNextLevel > 0 ? Math.min(100, Math.round(((rank.xp || 0) / rank.xpToNextLevel) * 100)) : 0;

  const guildIcon = server?.icon
    ? `https://cdn.discordapp.com/icons/${server.id}/${server.icon}.png?size=64`
    : null;
  const userName = user?.global_name || user?.username || 'Member';
  const userAvatar = user?.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
    : null;

  return (
    <div className="sapphire-dash-shell sapphire-portal-page">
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
            onClick={() => (onLanding ? onLanding() : selectTab('overview'))}
            title="Return to Landing Page"
            aria-label="Return to Landing Page"
          >
            <span className="sapphire-top-logo-icon">
              <img src="/assets/fallenangel-wings.webp" alt="Fallen Angel" />
            </span>
          </button>

          <div className="sapphire-switcher-wrap" ref={switcherRef}>
            <button
              type="button"
              className="sapphire-switcher-pill"
              aria-expanded={switcherOpen}
              onClick={() => setSwitcherOpen((o) => !o)}
            >
              <span className="sapphire-guild-avatar-22">
                {guildIcon ? <img src={guildIcon} alt="" /> : (server.name || 'S').charAt(0).toUpperCase()}
              </span>
              <span className="sapphire-switcher-name">{server.name}</span>
              <ChevronDown size={13} style={{ color: '#9CA3AF', flexShrink: 0 }} />
            </button>

            {switcherOpen && (
              <div className="sapphire-dropdown-menu sapphire-switcher-menu">
                <div className="sapphire-dropdown-label">Member Portals</div>
                {installedGuilds.slice(0, 8).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`sapphire-dropdown-item ${g.id === server.id ? 'active' : ''}`}
                    onClick={() => {
                      setSwitcherOpen(false);
                      onSelectMember?.(g);
                    }}
                  >
                    <span className="sapphire-guild-avatar-20">
                      {g.icon ? (
                        <img src={`https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64`} alt="" />
                      ) : (
                        (g.name || 'S').charAt(0).toUpperCase()
                      )}
                    </span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
                  </button>
                ))}
                <div className="sapphire-dropdown-sep" />
                <button
                  type="button"
                  className="sapphire-dropdown-item"
                  onClick={() => {
                    setSwitcherOpen(false);
                    onBackToServers?.();
                  }}
                >
                  <ArrowLeftRight size={14} style={{ color: '#F5C418' }} />
                  <span>All Servers</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="sapphire-topbar-center" style={{ justifyContent: 'center' }}>
          <span className="sapphire-portal-badge">
            <Award size={13} style={{ color: '#F5C418' }} />
            <span>Member Portal</span>
          </span>
        </div>

        <div className="sapphire-topbar-right" ref={userMenuRef}>
          {server?.canManage && (
            <button
              type="button"
              className="sapphire-ghost-btn"
              style={{ height: 36, padding: '0 12px', fontSize: 13 }}
              onClick={onSwitchToAdmin}
            >
              <Shield size={14} style={{ color: '#60A5FA' }} />
              <span>Admin View</span>
            </button>
          )}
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
                  onBackToServers?.();
                }}
              >
                <LayoutGrid size={14} />
                <span>Switch Server</span>
              </button>
              {server?.canManage && (
                <button
                  type="button"
                  className="sapphire-dropdown-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onSwitchToAdmin?.();
                  }}
                >
                  <Shield size={14} style={{ color: '#60A5FA' }} />
                  <span>Admin Dashboard</span>
                </button>
              )}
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

        {/* 2. Left Sidebar */}
        <aside className={`sapphire-sidebar sapphire-scroll ${mobileNavOpen ? 'open' : ''}`} data-lenis-prevent>
          <div className="sapphire-sidebar-top">
            <button
              type="button"
              className={`sapphire-home-pill ${tab === 'overview' ? 'active' : ''}`}
              onClick={() => selectTab('overview')}
            >
              <Home size={16} strokeWidth={2} />
              <span>Overview</span>
            </button>

            <button
              type="button"
              className="sapphire-reload-icon-btn"
              title="Refresh member stats"
              aria-label="Refresh member stats"
              onClick={() => loadPortal(true)}
            >
              <SwapContent swapKey={refreshing ? 'sync' : 'idle'}>
                <RefreshCw size={16} strokeWidth={2} className={refreshing ? 'fa-spin' : ''} />
              </SwapContent>
            </button>
          </div>

          <div className="sapphire-nav-section-label">MEMBER PORTAL</div>

          {PORTAL_NAV.map((item) => {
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
            {server?.canManage && (
              <button
                type="button"
                className="sapphire-nav-link"
                onClick={onSwitchToAdmin}
              >
                <Shield size={16} strokeWidth={2} style={{ color: '#60A5FA' }} />
                <span>Admin Dashboard</span>
              </button>
            )}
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
            {tab !== 'overview' && (
              <div className="sapphire-breadcrumb-bar">
                <button
                  type="button"
                  className="sapphire-back-overview-btn"
                  onClick={() => selectTab('overview')}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Overview</span>
                </button>
                <div className="sapphire-breadcrumb-trail">
                  <span className="sapphire-breadcrumb-server">{server.name}</span>
                  <span className="sapphire-breadcrumb-sep">/</span>
                  <span className="sapphire-breadcrumb-module">
                    {PORTAL_NAV.find((n) => n.key === tab)?.label || 'Overview'}
                  </span>
                </div>
              </div>
            )}

            {loading ? (
              <DashboardSkeleton />
            ) : (
              <div key={tab} className="sapphire-page-stage">
                {tab === 'overview' && (
                  <div className="sapphire-overview-root">
                    <div className="sapphire-welcome-header">
                      <h1>
                        Welcome <span className="sapphire-username-gold">{userName}</span>,
                      </h1>
                      <p>Your live rank, economy balance, giveaways, and support logs in {server.name}.</p>
                    </div>

                    <div className="sapphire-portal-stats-grid">
                      <div className="sapphire-portal-stat-card">
                        <div className="sapphire-portal-stat-top">
                          <span className="sapphire-bento-icon tone-gold">
                            <Award size={19} />
                          </span>
                          <span className="sapphire-portal-rank-chip">
                            Rank #<OdometerNumber value={rank.rank || 0} />
                          </span>
                        </div>
                        <div className="sapphire-portal-stat-label">Level Progress</div>
                        <div className="sapphire-portal-stat-value">
                          Level <OdometerNumber value={rank.level || 0} />
                        </div>
                        <div className="sapphire-xp-bar-track">
                          <div className="sapphire-xp-bar-fill" style={{ width: `${xpPct}%` }} />
                        </div>
                        <div className="sapphire-portal-stat-sub">
                          <OdometerNumber value={rank.xp || 0} /> / {Number(rank.xpToNextLevel || 100).toLocaleString()} XP ·{' '}
                          <OdometerNumber value={rank.totalXp || 0} /> total XP
                        </div>
                      </div>

                      <div className="sapphire-portal-stat-card">
                        <div className="sapphire-portal-stat-top">
                          <span className="sapphire-bento-icon tone-blue">
                            <Wallet size={19} />
                          </span>
                          <span className="sapphire-portal-rank-chip tone-blue">
                            Net Worth
                          </span>
                        </div>
                        <div className="sapphire-portal-stat-label">Server Economy</div>
                        <div className="sapphire-portal-stat-value">
                          <OdometerNumber prefix="$" value={economy.total || 0} />
                        </div>
                        <div className="sapphire-portal-wallet-split">
                          <span>
                            Wallet: <b><OdometerNumber prefix="$" value={economy.wallet || 0} /></b>
                          </span>
                          <span>
                            Bank: <b><OdometerNumber prefix="$" value={economy.bank || 0} /></b>
                          </span>
                        </div>
                        <div className="sapphire-portal-stat-sub">
                          Active custom commands: <OdometerNumber value={customCommands.length} />
                        </div>
                      </div>
                    </div>

                    <div className="sapphire-bento-grid" style={{ marginTop: 22 }}>
                      <article className="sapphire-bento-card" style={{ '--stagger': 1 }}>
                        <div className="sapphire-bento-card-top">
                          <span className="sapphire-bento-icon tone-gold">
                            <Trophy size={19} />
                          </span>
                          <span className="sapphire-bento-meta">
                            {xpLeaderboard.length} ranked members
                          </span>
                        </div>
                        <h3>Server Leaderboards</h3>
                        <p>Compare your XP level and economy net worth against the top members in {server.name}.</p>
                        <div className="sapphire-bento-footer">
                          <button
                            type="button"
                            className="sapphire-blue-btn sapphire-3d-btn"
                            onClick={() => selectTab('leaderboards')}
                          >
                            View leaderboards
                          </button>
                        </div>
                      </article>

                      <article className="sapphire-bento-card" style={{ '--stagger': 2 }}>
                        <div className="sapphire-bento-card-top">
                          <span className="sapphire-bento-icon tone-blue">
                            <Gift size={19} />
                          </span>
                          <span className="sapphire-bento-meta">
                            {giveaways.length} live · {birthdays.length} birthdays
                          </span>
                        </div>
                        <h3>Giveaways &amp; Birthdays</h3>
                        <p>See active Discord giveaways you can join right now and upcoming server birthdays.</p>
                        <div className="sapphire-bento-footer">
                          <button
                            type="button"
                            className="sapphire-blue-btn sapphire-3d-btn"
                            onClick={() => selectTab('events')}
                          >
                            Explore events
                          </button>
                        </div>
                      </article>

                      <article className="sapphire-bento-card" style={{ '--stagger': 3 }}>
                        <div className="sapphire-bento-card-top">
                          <span className="sapphire-bento-icon tone-gold">
                            <Sparkles size={19} />
                          </span>
                          <span className="sapphire-bento-meta">{customCommands.length} commands</span>
                        </div>
                        <h3>Custom Server Commands</h3>
                        <p>Browse custom text triggers and slash info commands configured by server staff.</p>
                        <div className="sapphire-bento-footer">
                          <button
                            type="button"
                            className="sapphire-blue-btn sapphire-3d-btn"
                            onClick={() => selectTab('commands')}
                          >
                            Browse commands
                          </button>
                        </div>
                      </article>

                      <article className="sapphire-bento-card" style={{ '--stagger': 4 }}>
                        <div className="sapphire-bento-card-top">
                          <span className="sapphire-bento-icon tone-blue">
                            <FileText size={19} />
                          </span>
                          <span className="sapphire-bento-meta">{transcripts.length} saved logs</span>
                        </div>
                        <h3>My Ticket Transcripts</h3>
                        <p>Read or download full HTML and text transcripts of your closed support tickets.</p>
                        <div className="sapphire-bento-footer">
                          <button
                            type="button"
                            className="sapphire-blue-btn sapphire-3d-btn"
                            onClick={() => selectTab('transcripts')}
                          >
                            View transcripts
                          </button>
                        </div>
                      </article>
                    </div>
                  </div>
                )}

                {tab === 'leaderboards' && (
                  <div className="dash-content">
                    <ModuleHeader
                      icon={Trophy}
                      title="Server Leaderboards"
                      description={`Top members in ${server.name} ranked by chat XP and total economy wealth.`}
                    />

                    <SegmentedTabs
                      activeTab={boardTab}
                      onChange={setBoardTab}
                      tabs={[
                        { key: 'xp', label: 'XP Levels', icon: Trophy, badge: xpLeaderboard.length },
                        { key: 'economy', label: 'Economy', icon: Coins, badge: economyLeaderboard.length },
                      ]}
                    />

                    <div className="fa-stack">
                      <SettingsCard
                        title={boardTab === 'xp' ? 'Top XP Members' : 'Top Economy Balances'}
                        description={
                          boardTab === 'xp'
                            ? 'Earned from active text messages across allowed channels.'
                            : 'Combined Wallet + Bank balance across all server members.'
                        }
                      >
                        <div style={{ padding: '18px 24px' }}>
                          <div className="fa-table-list">
                            {boardTab === 'xp' ? (
                              xpLeaderboard.length === 0 ? (
                                <p className="fa-muted">No XP entries recorded yet.</p>
                              ) : (
                                xpLeaderboard.map((u) => (
                                  <div key={u.userId} className="fa-list-row">
                                    <span>
                                      <b className={u.rank <= 3 ? 'sapphire-rank-gold' : ''}>#{u.rank}</b>{' '}
                                      {u.username || u.userId} · Level {u.level}
                                    </span>
                                    <span className="fa-mono">
                                      <OdometerNumber value={u.totalXp || 0} suffix=" XP" />
                                    </span>
                                  </div>
                                ))
                              )
                            ) : economyLeaderboard.length === 0 ? (
                              <p className="fa-muted">No economy entries recorded yet.</p>
                            ) : (
                              economyLeaderboard.map((u) => (
                                <div key={u.userId} className="fa-list-row">
                                  <span>
                                    <b className={u.rank <= 3 ? 'sapphire-rank-gold' : ''}>#{u.rank}</b> {u.userId}
                                  </span>
                                  <span className="fa-mono">
                                    <OdometerNumber prefix="$" value={u.netWorth || 0} />
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </SettingsCard>
                    </div>
                  </div>
                )}

                {tab === 'events' && (
                  <div className="dash-content">
                    <ModuleHeader
                      icon={Gift}
                      title="Giveaways & Birthdays"
                      description="Active server giveaways and member birthdays registered in this server."
                    />

                    <div className="fa-stack">
                      <SettingsCard
                        title={`Active Giveaways (${giveaways.length})`}
                        description="Click the Join Giveaway button in the listed Discord channel to enter."
                      >
                        <div style={{ padding: '18px 24px' }}>
                          <div className="fa-table-list">
                            {giveaways.length === 0 ? (
                              <p className="fa-muted">No active giveaways right now.</p>
                            ) : (
                              giveaways.map((g) => (
                                <div key={g.messageId || g.id} className="fa-list-row">
                                  <div>
                                    <strong>
                                      <Gift size={14} style={{ color: '#F5C418' }} /> {g.prize}
                                    </strong>
                                    <small>
                                      {g.winners || 1} winner(s) · Ends{' '}
                                      {g.endsAt ? new Date(g.endsAt).toLocaleString() : 'soon'}
                                    </small>
                                  </div>
                                  <span className="sapphire-portal-rank-chip">Active</span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </SettingsCard>

                      <SettingsCard
                        title={`Registered Birthdays (${birthdays.length})`}
                        description="Members celebrated automatically on their birthday."
                      >
                        <div style={{ padding: '18px 24px' }}>
                          <div className="fa-table-list">
                            {birthdays.length === 0 ? (
                              <p className="fa-muted">No birthdays registered yet. Use /birthday set in Discord!</p>
                            ) : (
                              birthdays.map(([uid, info]) => (
                                <div key={uid} className="fa-list-row">
                                  <span>
                                    <Cake size={14} style={{ color: '#F5C418' }} /> Member {uid}
                                  </span>
                                  <span className="fa-mono">
                                    {info?.month}/{info?.day}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </SettingsCard>
                    </div>
                  </div>
                )}

                {tab === 'commands' && (
                  <div className="dash-content">
                    <ModuleHeader
                      icon={Sparkles}
                      title="Custom Server Commands"
                      description="Run these server-specific prefix triggers or /customcmd commands inside Discord."
                    />

                    <div className="fa-stack">
                      <SettingsCard
                        title={`Available Custom Commands (${customCommands.length})`}
                        description="Configured by server administrators."
                      >
                        <div style={{ padding: '18px 24px' }}>
                          <div className="fa-table-list">
                            {customCommands.length === 0 ? (
                              <p className="fa-muted">No custom commands configured on this server yet.</p>
                            ) : (
                              customCommands.map((c) => (
                                <div key={c.name} className="fa-list-row">
                                  <div>
                                    <strong>!{c.name} / /customcmd {c.name}</strong>
                                    <small>{(c.response || '').slice(0, 140)}</small>
                                  </div>
                                  {c.embed && <span className="sapphire-portal-rank-chip tone-blue">Embed</span>}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </SettingsCard>
                    </div>
                  </div>
                )}

                {tab === 'transcripts' && (
                  <div className="dash-content">
                    <ModuleHeader
                      icon={FileText}
                      title="My Ticket Transcripts"
                      description="Archived support conversations you opened in this server."
                    />

                    <div className="fa-stack">
                      <SettingsCard
                        title={`Saved Transcripts (${transcripts.length})`}
                        description="Inspect the full message log or download it as HTML or plain text."
                      >
                        <div style={{ padding: '18px 24px' }}>
                          <div className="fa-table-list">
                            {transcripts.length === 0 ? (
                              <p className="fa-muted">You have no closed ticket transcripts in this server.</p>
                            ) : (
                              transcripts.map((t) => (
                                <div key={t.channel_id} className="fa-list-row">
                                  <div>
                                    <strong>#{t.channel_name || t.channel_id}</strong>
                                    <small>
                                      {t.message_count} messages · Saved{' '}
                                      {new Date(t.created_at).toLocaleString()}
                                    </small>
                                  </div>
                                  <button
                                    type="button"
                                    className="sapphire-blue-btn sapphire-3d-btn"
                                    style={{ height: 38 }}
                                    onClick={() => openTranscript(t.channel_id)}
                                  >
                                    View Transcript
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </SettingsCard>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      <WebsiteSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        syncing={refreshing}
        onRefreshCache={() => loadPortal(true)}
        onLogout={onLogout}
      />

      <TranscriptModal transcript={activeTranscript} onClose={() => setActiveTranscript(null)} />
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
