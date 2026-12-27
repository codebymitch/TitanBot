import React, { useMemo, useState } from 'react';
import { RefreshCw, Search, Shield, UserCheck, Plus, ArrowRight } from 'lucide-react';
import { useDebouncedValue } from './UiPrimitives';

export default function ServerSelector({
  user,
  guilds = [],
  installingId,
  refreshing,
  onRefresh,
  onBack,
  onSelectAdmin,
  onSelectMember,
  onInstall,
  onLogout,
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'manageable' | 'member'
  const debouncedSearch = useDebouncedValue(search, 300);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return guilds
      .filter((g) => {
        if (filter === 'manageable') return g.canManage;
        if (filter === 'member') return g.installed;
        return g.canManage || g.installed;
      })
      .filter((g) => (!q ? true : g.name.toLowerCase().includes(q)))
      .sort((a, b) => {
        if (a.canManage !== b.canManage) return a.canManage ? -1 : 1;
        if (a.installed !== b.installed) return a.installed ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [guilds, filter, debouncedSearch]);

  return (
    <main className="server-page">
      <div className="server-header">
        <button type="button" className="auth-back" onClick={onBack} style={{ position: 'static' }}>
          ← Back
        </button>

        <div className="fa-header-actions">
          <button
            type="button"
            className="logout-button"
            disabled={refreshing}
            onClick={onRefresh}
          >
            <RefreshCw size={13} className={refreshing ? 'fa-spin' : ''} /> Refresh
          </button>
          <button
            type="button"
            className="server-action add"
            onClick={() => {
              window.location.href = '/auth/install?return_to=dashboard';
            }}
          >
            <Plus size={14} />
            <span>Add to Server</span>
          </button>
          <button type="button" className="logout-button" onClick={onLogout}>
            Log out
          </button>
        </div>
      </div>

      <section className="server-selector">
        <div className="server-selector-heading">
          <p className="eyebrow">FALLENANGEL</p>
          <h1>Select a server</h1>
          <p>
            Manage servers where you hold Admin/Manage Server permissions, invite FallenAngel with 1 click,
            or open your Member Portal for leaderboards and ticket transcripts.
          </p>
        </div>

        <div className="discord-user">
          <div className="discord-user-avatar">
            {user?.avatar ? (
              <img
                src={`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`}
                alt=""
              />
            ) : (
              user?.username?.charAt(0)?.toUpperCase()
            )}
          </div>
          <div>
            <strong>{user?.global_name || user?.username}</strong>
            <span>Signed in via Discord OAuth2</span>
          </div>
        </div>

        <div className="fa-selector-toolbar">
          <div className="fa-search-input-wrap grow">
            <Search size={14} />
            <input
              type="text"
              className="fa-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your Discord servers..."
            />
          </div>
          <div className="fa-tabs">
            <button
              type="button"
              className={filter === 'all' ? 'active' : ''}
              onClick={() => setFilter('all')}
            >
              All
            </button>
            <button
              type="button"
              className={filter === 'manageable' ? 'active' : ''}
              onClick={() => setFilter('manageable')}
            >
              <Shield size={12} /> Admin
            </button>
            <button
              type="button"
              className={filter === 'member' ? 'active' : ''}
              onClick={() => setFilter('member')}
            >
              <UserCheck size={12} /> Member
            </button>
          </div>
        </div>

        <div className="server-list">
          {filtered.length === 0 ? (
            <div className="empty-servers">
              <h3>No matching servers</h3>
              <p>
                No servers matched your filter, or you do not share any servers with FallenAngel yet.
              </p>
              <button
                type="button"
                className="server-action add"
                onClick={() => {
                  window.location.href = '/auth/install?return_to=dashboard';
                }}
              >
                <Plus size={14} />
                <span>Add FallenAngel to Discord</span>
              </button>
            </div>
          ) : (
            filtered.map((server) => {
              const installing = installingId === server.id;
              return (
                <div className="server-row" key={server.id}>
                  <div className="server-identity">
                    <div className="server-avatar">
                      {server.icon ? (
                        <img
                          src={`https://cdn.discordapp.com/icons/${server.id}/${server.icon}.png?size=128`}
                          alt=""
                        />
                      ) : (
                        server.name.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="server-info">
                      <strong>{server.name}</strong>
                      <span>
                        {server.canManage ? 'Server Admin' : 'Member'} ·{' '}
                        {server.installed ? 'FallenAngel active' : 'Not invited yet'}
                      </span>
                    </div>
                  </div>

                  <div className="fa-row-actions">
                    {server.installed && (
                      <button
                        type="button"
                        className="fa-pill-btn"
                        onClick={() => onSelectMember(server)}
                      >
                        Member View
                      </button>
                    )}

                    {server.canManage ? (
                      server.installed ? (
                        <button
                          type="button"
                          className="server-action installed"
                          onClick={() => onSelectAdmin(server)}
                        >
                          <span>Manage</span>
                          <ArrowRight size={14} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="server-action add"
                          disabled={installing}
                          onClick={() => onInstall(server)}
                        >
                          {installing ? (
                            <>
                              <span className="spinner" />
                              <span>Waiting...</span>
                            </>
                          ) : (
                            <>
                              <Plus size={14} />
                              <span>Add FallenAngel</span>
                            </>
                          )}
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        className="server-action installed"
                        onClick={() => onSelectMember(server)}
                      >
                        <span>Open Portal</span>
                        <ArrowRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <p className="server-footer">
          Admin Control Panels require Administrator or Manage Server permission in Discord.
        </p>
      </section>
    </main>
  );
}
