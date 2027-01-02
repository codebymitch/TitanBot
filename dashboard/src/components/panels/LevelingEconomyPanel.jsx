import React, { useMemo, useState } from 'react';
import { Coins, Plus, Send, Trash2, Trophy } from 'lucide-react';
import {
  ChannelSelect,
  InlinePillPicker,
  ModuleHeader,
  ProBadge,
  ProFeatureLock,
  RoleSelect,
  SegmentedTabs,
  SettingRow,
  SettingsCard,
  SquashToggle,
  UnsavedChangesBar,
} from '../UiPrimitives';

export default function LevelingEconomyPanel({ bundle, patchConfig, runAction, onRequestUnlock }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const isPro = Boolean(bundle?.entitlement?.isPro);
  const leveling = guildConfig.leveling || {};
  const economy = guildConfig.economySettings || {};
  const xpLeaderboard = bundle?.xpLeaderboard || [];
  const economyLeaderboard = bundle?.economyLeaderboard || [];

  const initialLevelingDraft = useMemo(
    () => ({
      xpMultiplier: leveling.xpMultiplier ?? 1,
      xpCooldown: leveling.xpCooldown ?? 20,
      xpMin: leveling.xpPerMessage?.min ?? 15,
      xpMax: leveling.xpPerMessage?.max ?? 25,
      levelUpMessage: leveling.levelUpMessage || '{user} has leveled up to level {level}!',
    }),
    [leveling]
  );

  const initialEconomyDraft = useMemo(
    () => ({
      currencyName: economy.currencyName || 'coins',
      currencySymbol: economy.currencySymbol || '$',
      dailyAmount: economy.dailyAmount ?? 100,
      startingBalance: economy.startingBalance ?? 0,
      workMin: economy.workMin ?? 10,
      workMax: economy.workMax ?? 100,
      bailMultiplier: economy.bailMultiplier ?? 0.75,
      minBet: economy.minBet ?? 10,
      defaultBet: economy.defaultBet ?? 100,
    }),
    [economy]
  );

  const [lvlDraft, setLvlDraft] = useState(initialLevelingDraft);
  const [ecoDraft, setEcoDraft] = useState(initialEconomyDraft);
  const [saving, setSaving] = useState(false);

  const [newRewardLevel, setNewRewardLevel] = useState(5);
  const [newRewardRoleId, setNewRewardRoleId] = useState('');
  const [boardTab, setBoardTab] = useState('xp');

  const lvlDirty = useMemo(
    () => JSON.stringify(lvlDraft) !== JSON.stringify(initialLevelingDraft),
    [lvlDraft, initialLevelingDraft]
  );
  const ecoDirty = useMemo(
    () => JSON.stringify(ecoDraft) !== JSON.stringify(initialEconomyDraft),
    [ecoDraft, initialEconomyDraft]
  );
  const dirty = lvlDirty || ecoDirty;

  function updateLeveling(partial, msg) {
    patchConfig('leveling', { leveling: partial }, msg);
  }

  function updateEconomy(partial, msg) {
    patchConfig('economy', { economySettings: partial }, msg);
  }

  async function saveUnsaved() {
    setSaving(true);
    try {
      const patch = {};
      if (lvlDirty) {
        const minXp = Math.max(1, Number(lvlDraft.xpMin) || 1);
        const maxXp = Math.max(minXp, Number(lvlDraft.xpMax) || minXp);
        patch.leveling = {
          xpMultiplier: Math.max(0.1, Math.min(10, Number(lvlDraft.xpMultiplier) || 1)),
          xpCooldown: Math.max(0, Number(lvlDraft.xpCooldown) || 0),
          xpPerMessage: { min: minXp, max: maxXp },
          levelUpMessage: lvlDraft.levelUpMessage.trim() || '{user} has leveled up to level {level}!',
        };
      }
      if (ecoDirty) {
        patch.economySettings = {
          currencyName: ecoDraft.currencyName.trim() || 'coins',
          currencySymbol: ecoDraft.currencySymbol.trim() || '$',
          dailyAmount: Math.max(0, Number(ecoDraft.dailyAmount) || 0),
          startingBalance: Math.max(0, Number(ecoDraft.startingBalance) || 0),
          workMin: Math.max(0, Number(ecoDraft.workMin) || 0),
          workMax: Math.max(0, Number(ecoDraft.workMax) || 0),
          bailMultiplier: Math.max(0.1, Math.min(10, Number(ecoDraft.bailMultiplier) || 0.75)),
          minBet: Math.max(1, Number(ecoDraft.minBet) || 10),
          defaultBet: Math.max(1, Number(ecoDraft.defaultBet) || 100),
        };
      }
      await patchConfig('economy', patch, 'Economy & leveling settings saved');
    } finally {
      setSaving(false);
    }
  }

  function resetDrafts() {
    setLvlDraft(initialLevelingDraft);
    setEcoDraft(initialEconomyDraft);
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
      <ModuleHeader
        icon={Coins}
        title="Economy & Casino"
        description="Customize currency names, daily payouts, bail multipliers, casino bets, XP rates, and role rewards."
        helpText="Toggles and pill selections apply right away. Number and text changes can be saved with the bottom bar."
      />

      <div className="fa-stack">
        <SettingsCard
          title="Leveling & XP System"
          description="Reward active members with XP per message and automatic level-up announcements."
          action={
            <SquashToggle
              label="Leveling Enabled"
              checked={leveling.enabled !== false}
              onChange={(val) => updateLeveling({ enabled: val }, `Leveling ${val ? 'enabled' : 'disabled'}`)}
            />
          }
        >
          <SettingRow
            title="Announce Level-Ups"
            description="Post a congratulatory message when a member reaches a new level."
          >
            <SquashToggle
              label="Announce level-ups"
              checked={leveling.announceLevelUp !== false}
              onChange={(val) =>
                updateLeveling({ announceLevelUp: val }, `Level-up announcements ${val ? 'enabled' : 'disabled'}`)
              }
            />
          </SettingRow>

          <SettingRow
            title="Level-Up Channel"
            description="Where level-up notifications are sent."
          >
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={leveling.levelUpChannel}
              placeholder="Current channel"
              onChange={(id) => updateLeveling({ levelUpChannel: id }, 'Level-up channel updated')}
            />
          </SettingRow>

          <SettingRow
            title="XP Multiplier & Cooldown"
            description="Server-wide XP boost (0.1–10x) and cooldown seconds between XP drops."
          >
            <div className="sapphire-inline-controls">
              <input
                type="number"
                step="0.1"
                min={0.1}
                max={10}
                className="fa-input sapphire-number-input"
                aria-label="XP Multiplier"
                value={lvlDraft.xpMultiplier}
                onChange={(e) => setLvlDraft((d) => ({ ...d, xpMultiplier: e.target.value }))}
              />
              <span className="sapphire-input-unit">x ·</span>
              <input
                type="number"
                min={0}
                max={3600}
                className="fa-input sapphire-number-input"
                aria-label="XP Cooldown seconds"
                value={lvlDraft.xpCooldown}
                onChange={(e) => setLvlDraft((d) => ({ ...d, xpCooldown: e.target.value }))}
              />
              <span className="sapphire-input-unit">sec</span>
            </div>
          </SettingRow>

          <SettingRow
            title="XP Per Message Range"
            description="Random XP awarded per qualifying message (Min – Max)."
          >
            <div className="sapphire-inline-controls">
              <input
                type="number"
                min={1}
                max={500}
                className="fa-input sapphire-number-input"
                aria-label="Min XP"
                value={lvlDraft.xpMin}
                onChange={(e) => setLvlDraft((d) => ({ ...d, xpMin: e.target.value }))}
              />
              <span className="sapphire-input-unit">to</span>
              <input
                type="number"
                min={1}
                max={1000}
                className="fa-input sapphire-number-input"
                aria-label="Max XP"
                value={lvlDraft.xpMax}
                onChange={(e) => setLvlDraft((d) => ({ ...d, xpMax: e.target.value }))}
              />
            </div>
          </SettingRow>

          <SettingRow
            title="Level-Up Message"
            description="Supports {user}, {level}, and {xp} placeholders."
            stack
          >
            <div className="sapphire-inline-controls" style={{ width: '100%' }}>
              <input
                type="text"
                className="fa-input"
                style={{ flex: 1, minWidth: 200 }}
                maxLength={500}
                value={lvlDraft.levelUpMessage}
                onChange={(e) => setLvlDraft((d) => ({ ...d, levelUpMessage: e.target.value }))}
              />
              {runAction && (
                <button
                  type="button"
                  className="sapphire-ghost-btn"
                  onClick={async () => {
                    await runAction(
                      'test-levelup',
                      {
                        channelId: leveling.levelUpChannel || null,
                        template: lvlDraft.levelUpMessage,
                      },
                      'Level-up test preview posted to Discord'
                    );
                  }}
                >
                  <Send size={13} /> Send Test Preview
                </button>
              )}
            </div>
          </SettingRow>

          <SettingRow
            title="Ignored XP Channels"
            description="Messages sent in these channels will not earn XP."
            stack
          >
            <InlinePillPicker
              type="channel"
              items={(meta.channels || []).filter((c) => c.isText)}
              selectedIds={leveling.ignoredChannels || []}
              emptyText="No ignored channels"
              onChange={(ids) => updateLeveling({ ignoredChannels: ids }, 'Ignored XP channels updated')}
            />
          </SettingRow>

          <SettingRow
            title="Ignored XP Roles"
            description="Members holding these roles will not earn XP."
            stack
          >
            <InlinePillPicker
              type="role"
              items={meta.roles || []}
              selectedIds={leveling.ignoredRoles || []}
              emptyText="No ignored roles"
              onChange={(ids) => updateLeveling({ ignoredRoles: ids }, 'Ignored XP roles updated')}
            />
          </SettingRow>
        </SettingsCard>

        <ProFeatureLock
          isPro={isPro}
          featureName="Voice XP & 2× Pro Boost"
          description="Award XP per active minute in voice channels plus double all earned XP and Economy coins server-wide."
          onRequestUnlock={onRequestUnlock}
        >
          <SettingsCard
            title="Voice Channel XP & 2× Pro Boost"
            description="Reward active voice chat participants with XP automatically."
            action={<ProBadge />}
          >
            <SettingRow
              title="Enable Voice Channel XP"
              description="Active non-muted members in voice channels earn XP every minute."
            >
              <SquashToggle
                label="Voice XP"
                checked={Boolean(leveling.voiceXpEnabled)}
                onChange={(val) =>
                  updateLeveling({ voiceXpEnabled: val }, `Voice XP ${val ? 'enabled' : 'disabled'}`)
                }
              />
            </SettingRow>
            <SettingRow
              title="Voice XP Rate"
              description="Base XP awarded per active minute (automatically doubled with 2× Pro Boost)."
            >
              <div className="sapphire-inline-controls">
                <input
                  type="number"
                  min={1}
                  max={120}
                  className="fa-input sapphire-number-input"
                  value={leveling.voiceXpPerMinute ?? 12}
                  onChange={(e) =>
                    updateLeveling(
                      { voiceXpPerMinute: Math.max(1, Math.min(120, Number(e.target.value) || 12)) },
                      'Voice XP rate updated'
                    )
                  }
                />
                <span className="sapphire-input-unit">XP / min</span>
              </div>
            </SettingRow>
          </SettingsCard>
        </ProFeatureLock>

        <SettingsCard
          title="Level Role Rewards"
          description="Automatically grant roles when members reach a target level."
        >
          <SettingRow
            title="Add Milestone Role"
            description="Pick a level and safe role to grant when a member reaches it."
            stack
          >
            <form onSubmit={addRoleReward} className="sapphire-inline-controls" style={{ width: '100%' }}>
              <input
                type="number"
                min={1}
                max={1000}
                className="fa-input sapphire-number-input"
                value={newRewardLevel}
                onChange={(e) => setNewRewardLevel(e.target.value)}
              />
              <div style={{ flex: 1, minWidth: 200 }}>
                <RoleSelect
                  roles={meta.roles || []}
                  onlySafe
                  value={newRewardRoleId}
                  placeholder="Choose reward role..."
                  onChange={(id) => setNewRewardRoleId(id || '')}
                />
              </div>
              <button type="submit" className="sapphire-blue-btn sapphire-3d-btn">
                <Plus size={14} /> Add Reward
              </button>
            </form>

            {roleRewardsEntries.length > 0 && (
              <div className="fa-table-list" style={{ width: '100%', marginTop: 14 }}>
                {roleRewardsEntries.map(([lvl, roleId]) => {
                  const role = (meta.roles || []).find((r) => r.id === roleId);
                  return (
                    <div key={lvl} className="fa-list-row">
                      <span>Level <b>{lvl}</b> → @{role?.name || roleId}</span>
                      <button type="button" className="fa-pill-btn danger" onClick={() => removeRoleReward(lvl)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Economy, Crime & Casino"
          description="Customize currency, daily rewards, crime bail, and casino betting limits."
          action={
            <SquashToggle
              label="Economy Enabled"
              checked={economy.enabled !== false}
              onChange={(val) => updateEconomy({ enabled: val }, `Economy ${val ? 'enabled' : 'disabled'}`)}
            />
          }
        >
          <SettingRow
            title="Casino Games Enabled"
            description="Allow Blackjack, Roulette, Slots, Mines, Coinflip, and Gamble."
          >
            <SquashToggle
              label="Casino Games Enabled"
              checked={economy.casinoEnabled !== false}
              onChange={(val) => updateEconomy({ casinoEnabled: val }, `Casino games ${val ? 'enabled' : 'disabled'}`)}
            />
          </SettingRow>

          <SettingRow
            title="Currency Name & Symbol"
            description="Shown across wallet, shop, and leaderboard embeds."
          >
            <div className="sapphire-inline-controls">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                style={{ width: 150 }}
                maxLength={32}
                value={ecoDraft.currencyName}
                onChange={(e) => setEcoDraft((d) => ({ ...d, currencyName: e.target.value }))}
              />
              <input
                type="text"
                className="fa-input sapphire-number-input"
                style={{ width: 72 }}
                maxLength={8}
                value={ecoDraft.currencySymbol}
                onChange={(e) => setEcoDraft((d) => ({ ...d, currencySymbol: e.target.value }))}
              />
            </div>
          </SettingRow>

          <SettingRow
            title="Daily Reward & Starting Balance"
            description="Coins awarded from /daily and initial wallet balance for new members."
          >
            <div className="sapphire-inline-controls">
              <span className="sapphire-input-unit">Daily</span>
              <input
                type="number"
                min={0}
                className="fa-input sapphire-number-input"
                value={ecoDraft.dailyAmount}
                onChange={(e) => setEcoDraft((d) => ({ ...d, dailyAmount: e.target.value }))}
              />
              <span className="sapphire-input-unit">Start</span>
              <input
                type="number"
                min={0}
                className="fa-input sapphire-number-input"
                value={ecoDraft.startingBalance}
                onChange={(e) => setEcoDraft((d) => ({ ...d, startingBalance: e.target.value }))}
              />
            </div>
          </SettingRow>

          <SettingRow
            title="Work Payout Range"
            description="Minimum and maximum earnings per /work shift."
          >
            <div className="sapphire-inline-controls">
              <input
                type="number"
                min={0}
                className="fa-input sapphire-number-input"
                value={ecoDraft.workMin}
                onChange={(e) => setEcoDraft((d) => ({ ...d, workMin: e.target.value }))}
              />
              <span className="sapphire-input-unit">to</span>
              <input
                type="number"
                min={0}
                className="fa-input sapphire-number-input"
                value={ecoDraft.workMax}
                onChange={(e) => setEcoDraft((d) => ({ ...d, workMax: e.target.value }))}
              />
            </div>
          </SettingRow>

          <SettingRow
            title="Crime Bail Multiplier"
            description="Multiplier applied when calculating bail cost after failed crimes."
          >
            <input
              type="number"
              step="0.05"
              min={0.1}
              max={10}
              className="fa-input sapphire-number-input"
              value={ecoDraft.bailMultiplier}
              onChange={(e) => setEcoDraft((d) => ({ ...d, bailMultiplier: e.target.value }))}
            />
          </SettingRow>

          <SettingRow
            title="Casino Bet Limits"
            description="Minimum wager and default pre-filled bet for casino games."
          >
            <div className="sapphire-inline-controls">
              <span className="sapphire-input-unit">Min</span>
              <input
                type="number"
                min={1}
                className="fa-input sapphire-number-input"
                value={ecoDraft.minBet}
                onChange={(e) => setEcoDraft((d) => ({ ...d, minBet: e.target.value }))}
              />
              <span className="sapphire-input-unit">Default</span>
              <input
                type="number"
                min={1}
                className="fa-input sapphire-number-input"
                value={ecoDraft.defaultBet}
                onChange={(e) => setEcoDraft((d) => ({ ...d, defaultBet: e.target.value }))}
              />
            </div>
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Server Leaderboards"
          description="Top active members ranked by XP and net worth."
          action={
            <SegmentedTabs
              activeTab={boardTab}
              onChange={setBoardTab}
              tabs={[
                { key: 'xp', label: 'XP Levels' },
                { key: 'economy', label: 'Economy' },
              ]}
            />
          }
        >
          <div style={{ padding: '18px 24px' }}>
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
          </div>
        </SettingsCard>
      </div>

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        onReset={resetDrafts}
        onSave={saveUnsaved}
      />
    </div>
  );
}
