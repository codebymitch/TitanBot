import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Coins,
  LogOut,
  Music,
  RefreshCw,
  Shield,
  Sparkles,
  Terminal,
  Ticket,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiRequest, newIdempotencyKey } from '../api';
import { DashboardSkeleton, ErrorBanner, ToastContainer } from './UiPrimitives';
import OverviewPanel from './panels/OverviewPanel';
import ModerationPanel from './panels/ModerationPanel';
import TicketsPanel from './panels/TicketsPanel';
import WelcomePanel from './panels/WelcomePanel';
import LevelingEconomyPanel from './panels/LevelingEconomyPanel';
import EngagementPanel from './panels/EngagementPanel';
import MusicPanel from './panels/MusicPanel';
import CommandsPanel from './panels/CommandsPanel';

const NAV_ITEMS = [
  { key: 'overview', label: 'Overview', icon: Activity },
  { key: 'moderation', label: 'Moderation & Auto-Mod', icon: Shield },
  { key: 'tickets', label: 'Tickets & Transcripts', icon: Ticket },
  { key: 'welcome', label: 'Welcome & Auto-Roles', icon: Users },
  { key: 'leveling', label: 'Leveling & Economy', icon: Coins },
  { key: 'engagement', label: 'Panels & Automation', icon: Sparkles },
  { key: 'music', label: 'Music & DJ Rules', icon: Music },
  { key: 'commands', label: 'Command Toggles', icon: Terminal },
];

export default function DashboardShell({
  server,
  user,
  onSwitchServer,
  onSwitchToMember,
  onLogout,
}) {
  const [tab, setTab] = useState('overview');
  const [bundle, setBundle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [wsConnected, setWsConnected] = useState(false);

  const bundleRef = useRef(null);
  bundleRef.current = bundle;

  const pushToast = useCallback((toast) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadBundle = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await apiRequest(`/api/guilds/${server.id}/bundle`);
      setBundle(data);
    } catch (err) {
      setError(err.message || 'Failed to load server dashboard.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    loadBundle();
  }, [loadBundle]);

  // Live gateway WebSocket subscription for external/multi-admin config & action events
  useEffect(() => {
    let ws = null;
    let closed = false;

    (async () => {
      try {
        const tokenInfo = await apiRequest(`/api/guilds/${server.id}/ws-token`);
        if (closed || !tokenInfo?.supported || !tokenInfo?.wsUrl) return;
        ws = new WebSocket(tokenInfo.wsUrl);
        ws.onopen = () => setWsConnected(true);
        ws.onclose = () => setWsConnected(false);
        ws.onerror = () => setWsConnected(false);
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg?.guildId === server.id && (msg.type === 'guild:configUpdated' || msg.type === 'guild:actionExecuted')) {
              loadBundle({ silent: true });
            }
          } catch {
            // ignore malformed frame
          }
        };
      } catch {
        setWsConnected(false);
      }
    })();

    return () => {
      closed = true;
      setWsConnected(false);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [server.id, loadBundle]);

  const patchConfig = useCallback(async (domain, patch, successMessage = 'Settings saved') => {
    const prevBundle = bundleRef.current;
    const prevCfg = prevBundle?.guildConfig || {};

    // Build exact rollback snapshot for undo
    const rollbackPatch = {};
    for (const key of Object.keys(patch)) {
      rollbackPatch[key] = prevCfg[key] !== undefined ? prevCfg[key] : null;
    }

    // Optimistic UI update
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

    try {
      const res = await apiRequest(`/api/guilds/${server.id}/config`, {
        method: 'PATCH',
        body: { domain, patch },
      });

      if (res?.guildConfig) {
        setBundle((curr) => (curr ? { ...curr, guildConfig: res.guildConfig } : curr));
      }

      pushToast({
        type: 'success',
        title: successMessage,
        message: 'Live bot cache refreshed',
        onUndo: async () => {
          try {
            const reverted = await apiRequest(`/api/guilds/${server.id}/config`, {
              method: 'PATCH',
              body: { domain, patch: rollbackPatch },
            });
            setBundle((curr) =>
              curr
                ? {
                    ...curr,
                    guildConfig: reverted?.guildConfig || { ...(curr.guildConfig || {}), ...rollbackPatch },
                  }
                : curr
            );
            pushToast({ type: 'info', title: 'Change undone', message: 'Previous config restored live.' });
          } catch (undoErr) {
            pushToast({ type: 'error', title: 'Undo failed', message: undoErr.message });
          }
        },
      });
      return res;
    } catch (err) {
      // Revert optimistic state on failure
      if (prevBundle) {
        setBundle((curr) => (curr ? { ...curr, guildConfig: prevCfg } : curr));
      }
      pushToast({ type: 'error', title: 'Save failed', message: err.message });
      throw err;
    }
  }, [server.id, pushToast]);

  const runAction = useCallback(async (action, payload, successMessage = 'Executed live in Discord') => {
    try {
      const res = await apiRequest(`/api/guilds/${server.id}/actions/${action}`, {
        method: 'POST',
        body: payload,
        idempotencyKey: newIdempotencyKey(),
      });
      pushToast({
        type: 'success',
        title: successMessage,
        message: (res?.deduped || res?.deduplicated) ? 'Deduplicated idempotent request' : 'Discord synced',
      });
      return res;
    } catch (err) {
      pushToast({ type: 'error', title: 'Action failed', message: err.message });
      throw err;
    }
  }, [server.id, pushToast]);

  const guildIcon = server.icon
    ? `https://cdn.discordapp.com/icons/${server.id}/${server.icon}.png?size=64`
    : null;

  return (
    <div className="dashboard-shell">
      <aside className="dash-sidebar">
        <div className="dash-brand">
          {guildIcon ? (
            <img src={guildIcon} alt="" style={{ width: 28, height: 28, borderRadius: 8 }} />
          ) : (
            <span className="brand-dot" />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {server.name}
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              {wsConnected ? '● Live Gateway' : '● HTTP Sync'}
            </div>
          </div>
        </div>

        <nav className="dash-nav" style={{ flex: 1 }}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={tab === item.key ? 'active' : ''}
                onClick={() => setTab(item.key)}
              >
                <Icon size={15} /> {item.label}
              </button>
            );
          })}
        </nav>

        <div className="dash-bottom" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button type="button" className="fa-pill-btn" onClick={() => loadBundle()}>
            <RefreshCw size={13} /> Sync Cache
          </button>
          <button type="button" className="fa-pill-btn" onClick={onSwitchToMember}>
            <UserCheck size={13} /> Member View
          </button>
          <button type="button" className="fa-pill-btn" onClick={onSwitchServer}>
            <ArrowLeft size={13} /> Switch Server
          </button>
          <button type="button" className="fa-pill-btn danger" onClick={onLogout}>
            <LogOut size={13} /> {user?.username ? `Sign out (${user.username})` : 'Sign out'}
          </button>
        </div>
      </aside>

      <main className="dash-main">
        <ErrorBanner error={error} onRetry={() => loadBundle()} />
        {loading && !bundle ? (
          <DashboardSkeleton />
        ) : bundle ? (
          <>
            {tab === 'overview' && (
              <OverviewPanel bundle={bundle} setTab={setTab} patchConfig={patchConfig} />
            )}
            {tab === 'moderation' && (
              <ModerationPanel
                serverId={server.id}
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
            {tab === 'welcome' && (
              <WelcomePanel bundle={bundle} runAction={runAction} />
            )}
            {tab === 'leveling' && (
              <LevelingEconomyPanel bundle={bundle} patchConfig={patchConfig} />
            )}
            {tab === 'engagement' && (
              <EngagementPanel
                bundle={bundle}
                patchConfig={patchConfig}
                runAction={runAction}
                reloadBundle={() => loadBundle({ silent: true })}
              />
            )}
            {tab === 'music' && (
              <MusicPanel
                bundle={bundle}
                patchConfig={patchConfig}
                runAction={runAction}
                reloadBundle={() => loadBundle({ silent: true })}
              />
            )}
            {tab === 'commands' && (
              <CommandsPanel bundle={bundle} patchConfig={patchConfig} />
            )}
          </>
        ) : null}
      </main>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
