import React, { useMemo, useState } from 'react';
import { Plus, Sparkles, Users } from 'lucide-react';
import {
  InlinePillPicker,
  ModuleHeader,
  RoleSelect,
  SettingRow,
  SettingsCard,
  UnsavedChangesBar,
} from '../UiPrimitives';

const LEVEL_TIERS = [
  { level: '2', label: 'Level 2+ — 🌱・Shy' },
  { level: '5', label: 'Level 5+ — 💬・Chatter' },
  { level: '10', label: 'Level 10+ — ✨・Engager' },
  { level: '15', label: 'Level 15+ — 🔥・Regular' },
  { level: '25', label: 'Level 25+ — ⚡・Yapper' },
  { level: '40', label: 'Level 40+ — 👑・Server Legend' },
];

const HABIT_ACHIEVEMENTS = [
  { key: 'gambler', label: '🎰・Gambler', hint: '25+ casino rounds' },
  { key: 'investor', label: '📈・Investor', hint: '25,000+ bank balance' },
  { key: 'miner', label: '⛏️・Miner', hint: '20+ /mine or /work shifts' },
  { key: 'puzzle_master', label: '🧩・Puzzle Master', hint: '15+ puzzle or Wordle wins' },
  { key: 'dedicated', label: '🔥・Dedicated', hint: '7-day /daily streak' },
];

export default function RolesProgressionPanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const welcome = bundle?.welcomeConfig || {};
  const locks = bundle?.channelLocks || {};

  const initialJoin = useMemo(
    () => ({
      roleIds: welcome.roleIds || [],
      botRoleIds: welcome.botRoleIds || [],
      autoRoleDelay: Number(welcome.autoRoleDelay || 0),
    }),
    [welcome.roleIds, welcome.botRoleIds, welcome.autoRoleDelay]
  );

  const initialTiers = useMemo(
    () => ({
      '2': locks.levelTierRoles?.['2'] || null,
      '5': locks.levelTierRoles?.['5'] || null,
      '10': locks.levelTierRoles?.['10'] || null,
      '15': locks.levelTierRoles?.['15'] || null,
      '25': locks.levelTierRoles?.['25'] || null,
      '40': locks.levelTierRoles?.['40'] || null,
    }),
    [locks.levelTierRoles]
  );

  const initialAchs = useMemo(
    () => ({
      gambler: locks.achievementRoles?.gambler || null,
      investor: locks.achievementRoles?.investor || null,
      miner: locks.achievementRoles?.miner || null,
      puzzle_master: locks.achievementRoles?.puzzle_master || null,
      dedicated: locks.achievementRoles?.dedicated || null,
    }),
    [locks.achievementRoles]
  );

  const [roleIds, setRoleIds] = useState(initialJoin.roleIds);
  const [botRoleIds, setBotRoleIds] = useState(initialJoin.botRoleIds);
  const [autoRoleDelay, setAutoRoleDelay] = useState(initialJoin.autoRoleDelay);
  const [tierRoles, setTierRoles] = useState(initialTiers);
  const [achRoles, setAchRoles] = useState(initialAchs);
  const [saving, setSaving] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({ name: '', color: '#F5C418', hoist: true });
  const [creatingRole, setCreatingRole] = useState(false);

  const joinDirty = useMemo(
    () =>
      JSON.stringify({ roleIds, botRoleIds, autoRoleDelay }) !== JSON.stringify(initialJoin),
    [roleIds, botRoleIds, autoRoleDelay, initialJoin]
  );
  const progDirty = useMemo(
    () =>
      JSON.stringify(tierRoles) !== JSON.stringify(initialTiers) ||
      JSON.stringify(achRoles) !== JSON.stringify(initialAchs),
    [tierRoles, initialTiers, achRoles, initialAchs]
  );
  const dirty = joinDirty || progDirty;

  async function saveProgression(createMissing = false) {
    const res = await runAction(
      'sync-progression-roles',
      {
        includeLevelTiers: true,
        includeAchievements: true,
        levelTierRoles: tierRoles,
        achievementRoles: achRoles,
        createMissing,
      },
      createMissing ? 'Missing progression roles created' : 'Progression & habit roles saved'
    );
    if (res?.result?.levelTierRoles) {
      setTierRoles((prev) => ({ ...prev, ...res.result.levelTierRoles }));
    }
    if (res?.result?.achievementRoles) {
      setAchRoles((prev) => ({ ...prev, ...res.result.achievementRoles }));
    }
    reloadBundle?.();
  }

  async function handleCreateRole(e) {
    e.preventDefault();
    if (!newRoleForm.name.trim()) return;
    setCreatingRole(true);
    try {
      await runAction(
        'create-role',
        {
          name: newRoleForm.name.trim().slice(0, 100),
          color: newRoleForm.color,
          hoist: newRoleForm.hoist,
        },
        `Created role @${newRoleForm.name.trim()}`
      );
      setNewRoleForm({ name: '', color: '#F5C418', hoist: true });
      reloadBundle?.();
    } finally {
      setCreatingRole(false);
    }
  }

  async function handleSaveAll() {
    setSaving(true);
    try {
      if (joinDirty) {
        await runAction(
          'update-welcome',
          { roleIds, botRoleIds, autoRoleDelay },
          'Auto-join roles saved'
        );
      }
      if (progDirty) {
        await saveProgression(false);
      } else {
        reloadBundle?.();
      }
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setRoleIds(initialJoin.roleIds);
    setBotRoleIds(initialJoin.botRoleIds);
    setAutoRoleDelay(initialJoin.autoRoleDelay);
    setTierRoles(initialTiers);
    setAchRoles(initialAchs);
  }

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Users}
        title="Join & Grind Roles"
        description="Assign any server roles or create custom Discord roles for auto-join, 6 chat level tiers, and 5 economy habit badges."
        helpText="Create brand-new Discord roles below or map any existing role on your server."
      />

      <div className="fa-stack">
        <SettingsCard
          title="Create Custom Discord Role"
          description="Create a new role directly in your server with a custom name, color, and member-list separation."
        >
          <SettingRow
            title="New Role Details"
            description="Role appears immediately in every role picker across the dashboard."
            stack
          >
            <form onSubmit={handleCreateRole} className="sapphire-inline-create-box">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                placeholder="Role name (e.g. VIP Member)"
                maxLength={100}
                value={newRoleForm.name}
                onChange={(e) => setNewRoleForm((f) => ({ ...f, name: e.target.value }))}
              />
              <input
                type="color"
                className="fa-color"
                value={newRoleForm.color}
                onChange={(e) => setNewRoleForm((f) => ({ ...f, color: e.target.value }))}
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#D4D4D8' }}>
                <input
                  type="checkbox"
                  checked={newRoleForm.hoist}
                  onChange={(e) => setNewRoleForm((f) => ({ ...f, hoist: e.target.checked }))}
                />
                <span>Display separately</span>
              </label>
              <button type="submit" className="sapphire-blue-btn sapphire-3d-btn" disabled={creatingRole}>
                <Plus size={14} /> {creatingRole ? 'Creating...' : 'Create Role'}
              </button>
            </form>
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Auto-Join Roles"
          description="Roles automatically granted right when humans or bots join."
        >
          <SettingRow title="Assignment Delay (seconds)" description="Optional wait before granting auto-join roles (0–300s).">
            <input
              type="number"
              min={0}
              max={300}
              className="fa-input sapphire-number-input"
              value={autoRoleDelay}
              onChange={(e) => setAutoRoleDelay(Math.max(0, Math.min(300, Number(e.target.value) || 0)))}
            />
          </SettingRow>

          <SettingRow title="Human Member Auto-Roles" description="Safe roles granted to new members." stack>
            <InlinePillPicker
              items={meta.roles || []}
              selectedIds={roleIds}
              type="role"
              onlySafeRoles
              maxItems={10}
              placeholder="Search safe roles..."
              emptyText="No member auto-roles"
              onChange={setRoleIds}
            />
          </SettingRow>

          <SettingRow title="Bot Auto-Roles" description="Roles granted automatically to newly invited bots." stack>
            <InlinePillPicker
              items={meta.roles || []}
              selectedIds={botRoleIds}
              type="role"
              onlySafeRoles
              maxItems={10}
              placeholder="Search bot roles..."
              emptyText="No bot auto-roles"
              onChange={setBotRoleIds}
            />
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="6 Level-Tier Roles"
          description="Automatically awarded as members level up through chatting."
          action={
            <button type="button" className="sapphire-ghost-btn" onClick={() => saveProgression(true)}>
              <Sparkles size={13} /> Auto-Create Missing
            </button>
          }
        >
          {LEVEL_TIERS.map((tier) => (
            <SettingRow key={tier.level} title={tier.label} description={`Unlocked at chat level ${tier.level}.`}>
              <RoleSelect
                roles={meta.roles || []}
                onlySafe
                value={tierRoles[tier.level]}
                placeholder="Not assigned"
                onChange={(rid) => setTierRoles((prev) => ({ ...prev, [tier.level]: rid }))}
              />
            </SettingRow>
          ))}
        </SettingsCard>

        <SettingsCard
          title="5 Economy Habit Badges"
          description="Prestige roles unlocked through casino, investing, mining, puzzle wins, and daily streaks."
        >
          {HABIT_ACHIEVEMENTS.map((ach) => (
            <SettingRow key={ach.key} title={ach.label} description={`Requirement: ${ach.hint}.`}>
              <RoleSelect
                roles={meta.roles || []}
                onlySafe
                value={achRoles[ach.key]}
                placeholder="Not assigned"
                onChange={(rid) => setAchRoles((prev) => ({ ...prev, [ach.key]: rid }))}
              />
            </SettingRow>
          ))}
        </SettingsCard>
      </div>

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        onReset={handleReset}
        onSave={handleSaveAll}
      />
    </div>
  );
}
