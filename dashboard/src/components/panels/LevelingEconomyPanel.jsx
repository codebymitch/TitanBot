import React, { useState } from 'react';
import { BarChart3, Coins, Plus, Trash2, Trophy } from 'lucide-react';
import { ChannelSelect, MultiEntityPicker, RoleSelect, ToggleSwitch } from '../UiPrimitives';

export default function LevelingEconomyPanel({ bundle, patchConfig }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const leveling = guildConfig.leveling || {};
  const economy = guildConfig.economySettings || {};
  const xpLeaderboard = bundle?.xpLeaderboard || [];
  const economyLeaderboard = bundle?.economyLeaderboard || [];

  const [newRewardLevel, setNewRewardLevel] = useState(5);
  const [newRewardRoleId, setNewRewardRoleId] = useState('');
  const [boardTab, setBoardTab] = useState('xp');

  function updateLeveling(partial, msg) {
    patchConfig('leveling', { leveling: { ...leveling, ...partial } }, msg);
  }

  function updateEconomy(partial, msg) {
    patchConfig('economy', { economySettings: { ...economy, ...partial } }, msg);
  }

  function addRoleReward(e) {
    e.preventDefault();
    const lvl = Math.max(1, Math.min(1000, Number(newRewardLevel) || 1));
    if (!newRewardRoleId) return;
    const nextRewards = { ...(leveling.roleRewards || {}), [String(lvl)]: newRewardRoleId };
    updateLeveling({ roleRewards: nextRewards }, `Added Level ${lvl} role reward`);
    setNewRewardRoleId('');
  }

  function removeRoleReward(lvlKey) {
    const nextRewards = { ...(leveling.roleRewards || {}) };
    delete nextRewards[lvlKey];
    updateLeveling({ roleRewards: nextRewards }, `Removed Level ${lvlKey} reward`);
  }

  const roleRewardsEntries = Object.entries(leveling.roleRewards || {}).sort(
    ([a], [b]) => Number(a) - Number(b)
  );

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">LEVELING &amp; ECONOMY</div>
        <h2>Reward active <em>communities.</em></h2>
        <p>Configure live message XP rates, role rewards, economy currency settings, and server leaderboards.</p>
      </div>

      <div className="fa-split-grid">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">XP &amp; RANKING</div>
              <h3><BarChart3 size={15} /> Leveling System</h3>
            </div>
            <ToggleSwitch
              label="Leveling Enabled"
              checked={leveling.enabled !== false}
              onChange={(val) => updateLeveling({ enabled: val }, `Leveling ${val ? 'enabled' : 'disabled'}`)}
            />
          </div>

          <div className="fa-form-grid">
            <div className="fa-field">
              <label>XP Multiplier</label>
              <input
                type="number"
                step="0.1"
                min={0.1}
                max={10}
                className="fa-input"
                value={leveling.xpMultiplier ?? 1}
                onChange={(e) => updateLeveling({ xpMultiplier: Math.max(0.1, Math.min(10, Number(e.target.value) || 1)) }, 'XP multiplier updated')}
              />
            </div>
            <div className="fa-field">
              <label>XP Cooldown (seconds)</label>
              <input
                type="number"
                min={0}
                max={3600}
                className="fa-input"
                value={leveling.xpCooldown ?? 20}
                onChange={(e) => updateLeveling({ xpCooldown: Math.max(0, Number(e.target.value) || 0) }, 'XP cooldown updated')}
              />
            </div>
            <div className="fa-field">
              <label>Min XP / Message</label>
              <input
                type="number"
                min={1}
                max={500}
                className="fa-input"
                value={leveling.xpPerMessage?.min ?? 15}
                onChange={(e) => updateLeveling({
                  xpPerMessage: {
                    min: Math.max(1, Number(e.target.value) || 1),
                    max: Math.max(Number(e.target.value) || 1, leveling.xpPerMessage?.max ?? 25),
                  },
                }, 'Min XP updated')}
              />
            </div>
            <div className="fa-field">
              <label>Max XP / Message</label>
              <input
                type="number"
                min={1}
                max={1000}
                className="fa-input"
                value={leveling.xpPerMessage?.max ?? 25}
                onChange={(e) => updateLeveling({
                  xpPerMessage: {
                    min: leveling.xpPerMessage?.min ?? 15,
                    max: Math.max(leveling.xpPerMessage?.min ?? 15, Number(e.target.value) || 25),
                  },
                }, 'Max XP updated')}
              />
            </div>
            <div className="fa-field">
              <label>Announce Level-Ups</label>
              <ToggleSwitch
                label="Announce level-ups"
                checked={leveling.announceLevelUp !== false}
                onChange={(val) => updateLeveling({ announceLevelUp: val }, `Level-up announcements ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>
            <div className="fa-field">
              <label>Level-Up Channel</label>
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={leveling.levelUpChannel}
                placeholder="System / current channel"
                onChange={(id) => updateLeveling({ levelUpChannel: id }, 'Level-up channel updated')}
              />
            </div>
            <div className="fa-field full">
              <label>Level-Up Message ({'{user}'}, {'{level}'}, {'{xp}'})</label>
              <input
                type="text"
                className="fa-input"
                maxLength={500}
                value={leveling.levelUpMessage || '{user} has leveled up to level {level}!'}
                onChange={(e) => updateLeveling({ levelUpMessage: e.target.value }, 'Level-up message updated')}
              />
            </div>
          </div>

          <div className="fa-form-grid" style={{ marginTop: 18 }}>
            <div className="fa-field">
              <label>Ignored Channels</label>
              <MultiEntityPicker
                items={(meta.channels || []).filter((c) => c.isText)}
                selectedIds={leveling.ignoredChannels || []}
                type="channel"
                onChange={(ids) => updateLeveling({ ignoredChannels: ids }, 'Ignored XP channels updated')}
              />
            </div>
            <div className="fa-field">
              <label>Ignored Roles</label>
              <MultiEntityPicker
                items={meta.roles || []}
                selectedIds={leveling.ignoredRoles || []}
                type="role"
                onChange={(ids) => updateLeveling({ ignoredRoles: ids }, 'Ignored XP roles updated')}
              />
            </div>
          </div>
        </section>

        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">MILESTONE ROLES</div>
              <h3>Level Role Rewards</h3>
            </div>
          </div>

          <form onSubmit={addRoleReward} className="fa-inline-group" style={{ marginBottom: 14 }}>
            <input
              type="number"
              min={1}
              max={1000}
              className="fa-input small"
              style={{ width: 90 }}
              value={newRewardLevel}
              onChange={(e) => setNewRewardLevel(e.target.value)}
            />
            <div style={{ flex: 1 }}>
              <RoleSelect
                roles={meta.roles || []}
                onlySafe
                value={newRewardRoleId}
                placeholder="Choose reward role..."
                onChange={(id) => setNewRewardRoleId(id || '')}
              />
            </div>
            <button type="submit" className="blue-button small">
              <Plus size={14} /> Add
            </button>
          </form>

          <div className="fa-table-list">
            {roleRewardsEntries.length === 0 ? (
              <p className="fa-muted">No level role rewards configured yet.</p>
            ) : (
              roleRewardsEntries.map(([lvl, roleId]) => {
                const role = (meta.roles || []).find((r) => r.id === roleId);
                return (
                  <div key={lvl} className="fa-list-row">
                    <span>Level <b>{lvl}</b> → @{role?.name || roleId}</span>
                    <button type="button" className="fa-pill-btn danger" onClick={() => removeRoleReward(lvl)}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <hr className="fa-divider" />

          <div className="fa-card-head">
            <div>
              <div className="eyebrow">VIRTUAL CURRENCY</div>
              <h3><Coins size={15} /> Economy Settings</h3>
            </div>
            <ToggleSwitch
              label="Economy Enabled"
              checked={economy.enabled !== false}
              onChange={(val) => updateEconomy({ enabled: val }, `Economy ${val ? 'enabled' : 'disabled'}`)}
            />
          </div>

          <div className="fa-form-grid">
            <div className="fa-field">
              <label>Currency Name</label>
              <input
                type="text"
                className="fa-input"
                maxLength={32}
                value={economy.currencyName || 'coins'}
                onChange={(e) => updateEconomy({ currencyName: e.target.value }, 'Currency name updated')}
              />
            </div>
            <div className="fa-field">
              <label>Currency Symbol</label>
              <input
                type="text"
                className="fa-input"
                maxLength={8}
                value={economy.currencySymbol || '$'}
                onChange={(e) => updateEconomy({ currencySymbol: e.target.value }, 'Currency symbol updated')}
              />
            </div>
            <div className="fa-field">
              <label>Daily Reward Amount</label>
              <input
                type="number"
                min={0}
                className="fa-input"
                value={economy.dailyAmount ?? 100}
                onChange={(e) => updateEconomy({ dailyAmount: Math.max(0, Number(e.target.value) || 0) }, 'Daily reward updated')}
              />
            </div>
            <div className="fa-field">
              <label>Starting Balance</label>
              <input
                type="number"
                min={0}
                className="fa-input"
                value={economy.startingBalance ?? 0}
                onChange={(e) => updateEconomy({ startingBalance: Math.max(0, Number(e.target.value) || 0) }, 'Starting balance updated')}
              />
            </div>
            <div className="fa-field">
              <label>Work Min Payout</label>
              <input
                type="number"
                min={0}
                className="fa-input"
                value={economy.workMin ?? 10}
                onChange={(e) => updateEconomy({ workMin: Math.max(0, Number(e.target.value) || 0) }, 'Work min payout updated')}
              />
            </div>
            <div className="fa-field">
              <label>Work Max Payout</label>
              <input
                type="number"
                min={0}
                className="fa-input"
                value={economy.workMax ?? 100}
                onChange={(e) => updateEconomy({ workMax: Math.max(0, Number(e.target.value) || 0) }, 'Work max payout updated')}
              />
            </div>
            <div className="fa-field">
              <label>Crime Bail Multiplier</label>
              <input
                type="number"
                step="0.05"
                min={0.1}
                max={10}
                className="fa-input"
                value={economy.bailMultiplier ?? 0.75}
                onChange={(e) => updateEconomy({ bailMultiplier: Math.max(0.1, Math.min(10, Number(e.target.value) || 0.75)) }, 'Bail multiplier updated')}
              />
            </div>
            <div className="fa-field">
              <label>Casino Minimum Bet</label>
              <input
                type="number"
                min={1}
                className="fa-input"
                value={economy.minBet ?? 10}
                onChange={(e) => updateEconomy({ minBet: Math.max(1, Number(e.target.value) || 10) }, 'Casino min bet updated')}
              />
            </div>
            <div className="fa-field">
              <label>Casino Default Bet</label>
              <input
                type="number"
                min={1}
                className="fa-input"
                value={economy.defaultBet ?? 100}
                onChange={(e) => updateEconomy({ defaultBet: Math.max(1, Number(e.target.value) || 100) }, 'Casino default bet updated')}
              />
            </div>
            <div className="fa-field">
              <label>Casino Games Enabled</label>
              <ToggleSwitch
                label="Casino Games Enabled"
                checked={economy.casinoEnabled !== false}
                onChange={(val) => updateEconomy({ casinoEnabled: val }, `Casino games ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>
          </div>
        </section>
      </div>

      <section className="fa-card" style={{ marginTop: 22 }}>
        <div className="fa-card-head">
          <div>
            <div className="eyebrow">LIVE DATABASE RANKINGS</div>
            <h3><Trophy size={15} /> Server Leaderboards</h3>
          </div>
          <div className="fa-tabs">
            <button type="button" className={boardTab === 'xp' ? 'active' : ''} onClick={() => setBoardTab('xp')}>XP Levels</button>
            <button type="button" className={boardTab === 'economy' ? 'active' : ''} onClick={() => setBoardTab('economy')}>Economy</button>
          </div>
        </div>

        <div className="fa-table-list">
          {boardTab === 'xp' ? (
            xpLeaderboard.length === 0 ? (
              <p className="fa-muted">No XP data recorded yet.</p>
            ) : (
              xpLeaderboard.map((u) => (
                <div key={u.userId} className="fa-list-row">
                  <span><b>#{u.rank}</b> {u.username || u.userId} · Level {u.level}</span>
                  <span className="fa-mono">{Number(u.totalXp || 0).toLocaleString()} XP</span>
                </div>
              ))
            )
          ) : economyLeaderboard.length === 0 ? (
            <p className="fa-muted">No economy balances recorded yet.</p>
          ) : (
            economyLeaderboard.map((u) => (
              <div key={u.userId} className="fa-list-row">
                <span><b>#{u.rank}</b> {u.userId}</span>
                <span className="fa-mono">{economy.currencySymbol || '$'}{Number(u.netWorth || 0).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
