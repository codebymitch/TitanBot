import React, { useCallback, useEffect, useState } from 'react';
import { Award, Coins, FileText, LogOut, Shield, Trophy, ArrowLeft } from 'lucide-react';
import { apiRequest } from '../api';
import { DashboardSkeleton, ErrorBanner, TranscriptModal } from './UiPrimitives';

export default function MemberPortal({ server, user, onBackToServers, onSwitchToAdmin, onLogout }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [boardTab, setBoardTab] = useState('xp');
  const [activeTranscript, setActiveTranscript] = useState(null);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest(`/api/guilds/${server.id}/member-portal`);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  async function openTranscript(channelId) {
    try {
      const res = await apiRequest(`/api/guilds/${server.id}/member-transcripts/${channelId}`);
      if (res.transcript) {
        setActiveTranscript(res.transcript);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  const rank = data?.rank || {};
  const economy = data?.economy || {};
  const xpPct = rank.xpToNextLevel > 0 ? Math.min(100, Math.round(((rank.xp || 0) / rank.xpToNextLevel) * 100)) : 0;

  return (
    <div className="dashboard-shell">
      <aside className="dash-sidebar">
        <div className="dash-brand">
          <span>F</span>
          <div>
            <b>FALLENANGEL</b>
            <small>MEMBER PORTAL</small>
          </div>
        </div>
        <div className="selected-server">
          <div className="server-avatar small">{server?.name?.slice(0, 1)}</div>
          <div>
            <small>SERVER</small>
            <strong>{server?.name}</strong>
          </div>
        </div>
        <nav>
          <button type="button" className="nav-active">
            <Trophy size={17} /> Profile & Leaderboards
          </button>
          {server?.canManage && (
            <button type="button" onClick={onSwitchToAdmin}>
              <Shield size={17} /> Admin Control Panel
            </button>
          )}
        </nav>
        <div className="dash-bottom">
          <button type="button" onClick={onBackToServers}>
            <ArrowLeft size={17} /> Switch Server
          </button>
          <button type="button" className="logout" onClick={onLogout}>
            <LogOut size={17} /> Sign out
          </button>
        </div>
      </aside>

      <main className="dash-main">
        <header className="dash-header">
          <span>FALLENANGEL / MEMBER PORTAL</span>
          <div>
            <span className="online-dot" /> {user?.global_name || user?.username}
          </div>
        </header>

        <ErrorBanner error={error} onRetry={loadPortal} />

        {loading && !data ? (
          <DashboardSkeleton />
        ) : (
          <div className="dash-content">
            <div className="dash-hero">
              <div>
                <div className="eyebrow">MEMBER PROFILE</div>
                <h2>
                  {data?.member?.displayName || user?.username}
                  <br />
                  <em>in {server?.name}.</em>
                </h2>
                <p>Track your server XP level, economy wallet, community rankings, and personal ticket transcripts.</p>
              </div>
            </div>

            <div className="metrics">
              <div className="metric">
                <small><Award size={12} /> LEVEL & RANK</small>
                <b>Level {rank.level ?? 0}</b>
                <span>
                  {rank.leaderboardPosition ? `Rank #${rank.leaderboardPosition}` : 'Unranked'} · {(rank.totalXp ?? 0).toLocaleString()} Total XP
                </span>
                <div className="fa-xp-bar">
                  <div className="fa-xp-fill" style={{ width: `${xpPct}%` }} />
                </div>
                <small>{rank.xp ?? 0} / {rank.xpToNextLevel ?? 100} XP to next level</small>
              </div>

              <div className="metric">
                <small><Coins size={12} /> ECONOMY WALLET</small>
                <b>{economy.currencySymbol}{Number(economy.wallet || 0).toLocaleString()}</b>
                <span>{economy.currencyName} in cash</span>
              </div>

              <div className="metric">
                <small><Coins size={12} /> BANK VAULT</small>
                <b>{economy.currencySymbol}{Number(economy.bank || 0).toLocaleString()}</b>
                <span>Capacity: {economy.currencySymbol}{Number(economy.maxBank || 0).toLocaleString()}</span>
              </div>
            </div>

            <div className="fa-split-grid">
              <section className="fa-card">
                <div className="fa-card-head">
                  <div>
                    <div className="eyebrow">LEADERBOARD</div>
                    <h3>Server Rankings</h3>
                  </div>
                  <div className="fa-tabs">
                    <button type="button" className={boardTab === 'xp' ? 'active' : ''} onClick={() => setBoardTab('xp')}>
                      XP Levels
                    </button>
                    <button type="button" className={boardTab === 'economy' ? 'active' : ''} onClick={() => setBoardTab('economy')}>
                      Economy
                    </button>
                  </div>
                </div>

                <div className="fa-table-list">
                  {boardTab === 'xp' ? (
                    (data?.xpLeaderboard || []).length === 0 ? (
                      <p className="fa-muted">No XP entries recorded yet.</p>
                    ) : (
                      (data?.xpLeaderboard || []).map((entry) => (
                        <div key={entry.userId} className="fa-list-row">
                          <div className="fa-row-left">
                            <span className="fa-rank-badge">#{entry.rank}</span>
                            <div>
                              <strong>{entry.username || entry.userId}</strong>
                              <small>Level {entry.level}</small>
                            </div>
                          </div>
                          <span className="fa-mono">{Number(entry.totalXp || 0).toLocaleString()} XP</span>
                        </div>
                      ))
                    )
                  ) : (data?.economyLeaderboard || []).length === 0 ? (
                    <p className="fa-muted">No economy entries recorded yet.</p>
                  ) : (
                    (data?.economyLeaderboard || []).map((entry) => (
                      <div key={entry.userId} className="fa-list-row">
                        <div className="fa-row-left">
                          <span className="fa-rank-badge">#{entry.rank}</span>
                          <div>
                            <strong>{entry.userId === user?.id ? `${user.username} (You)` : entry.userId}</strong>
                            <small>Wallet {economy.currencySymbol}{Number(entry.wallet || 0).toLocaleString()}</small>
                          </div>
                        </div>
                        <span className="fa-mono">{economy.currencySymbol}{Number(entry.netWorth || 0).toLocaleString()}</span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="fa-card">
                <div className="fa-card-head">
                  <div>
                    <div className="eyebrow">SUPPORT HISTORY</div>
                    <h3>My Ticket Transcripts</h3>
                  </div>
                </div>
                <div className="fa-table-list">
                  {(data?.transcripts || []).length === 0 ? (
                    <p className="fa-muted">You have no saved ticket transcripts in this server.</p>
                  ) : (
                    (data?.transcripts || []).map((tr) => (
                      <div key={tr.channel_id} className="fa-list-row">
                        <div>
                          <strong>#{tr.channel_name || tr.channel_id}</strong>
                          <small>{tr.message_count} messages · {new Date(tr.created_at).toLocaleDateString()}</small>
                        </div>
                        <button type="button" className="fa-pill-btn" onClick={() => openTranscript(tr.channel_id)}>
                          <FileText size={13} /> View
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      <TranscriptModal transcript={activeTranscript} onClose={() => setActiveTranscript(null)} />
    </div>
  );
}
