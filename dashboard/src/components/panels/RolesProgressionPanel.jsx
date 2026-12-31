import React, { useState } from 'react';
import { Award, Save, Sparkles, Trophy, Users } from 'lucide-react';
import { MultiEntityPicker, RoleSelect } from '../UiPrimitives';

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

  const [roleIds, setRoleIds] = useState(welcome.roleIds || []);
  const [botRoleIds, setBotRoleIds] = useState(welcome.botRoleIds || []);
  const [autoRoleDelay, setAutoRoleDelay] = useState(Number(welcome.autoRoleDelay || 0));

  const [tierRoles, setTierRoles] = useState(() => ({
    '2': locks.levelTierRoles?.['2'] || null,
    '5': locks.levelTierRoles?.['5'] || null,
    '10': locks.levelTierRoles?.['10'] || null,
    '15': locks.levelTierRoles?.['15'] || null,
    '25': locks.levelTierRoles?.['25'] || null,
    '40': locks.levelTierRoles?.['40'] || null,
  }));

  const [achRoles, setAchRoles] = useState(() => ({
    gambler: locks.achievementRoles?.gambler || null,
    investor: locks.achievementRoles?.investor || null,
    miner: locks.achievementRoles?.miner || null,
    puzzle_master: locks.achievementRoles?.puzzle_master || null,
    dedicated: locks.achievementRoles?.dedicated || null,
  }));

  async function saveJoinRoles() {
    await runAction(
      'update-welcome',
      { roleIds, botRoleIds, autoRoleDelay },
      'Auto-join roles saved'
    );
    reloadBundle?.();
  }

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
      createMissing ? 'Created & synced missing progression roles in Discord!' : 'Progression & achievement roles saved'
    );
    if (res?.result?.levelTierRoles) {
      setTierRoles((prev) => ({ ...prev, ...res.result.levelTierRoles }));
    }
    if (res?.result?.achievementRoles) {
      setAchRoles((prev) => ({ ...prev, ...res.result.achievementRoles }));
    }
    reloadBundle?.();
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">JOIN &amp; GRIND ROLES</div>
        <h2>Role greetings &amp; <em>progression.</em></h2>
        <p>
          Configure hierarchy-safe auto-join roles for humans and bots, plus Fallen Angel&apos;s 6 level-tier roles and
          5 economy habit achievement badges.
        </p>
      </div>

      <div className="fa-stack">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">JOIN ASSIGNMENT</div>
              <h3><Users size={15} /> Auto-Join Roles</h3>
            </div>
            <div className="fa-inline-group">
              <label style={{ fontSize: 12, color: '#9CA3AF' }}>Delay (sec)</label>
              <input
                type="number"
                min={0}
                max={300}
                className="fa-input small"
                style={{ width: 84 }}
                value={autoRoleDelay}
                onChange={(e) => setAutoRoleDelay(Math.max(0, Math.min(300, Number(e.target.value) || 0)))}
              />
            </div>
          </div>

          <div className="fa-form-grid">
            <div className="fa-field">
              <label>Human Member Auto-Roles</label>
              <MultiEntityPicker
                items={meta.roles || []}
                selectedIds={roleIds}
                type="role"
                onlySafeRoles
                maxItems={10}
                placeholder="Search safe member roles..."
                onChange={setRoleIds}
              />
            </div>
            <div className="fa-field">
              <label>Bot Auto-Roles</label>
              <MultiEntityPicker
                items={meta.roles || []}
                selectedIds={botRoleIds}
                type="role"
                onlySafeRoles
                maxItems={10}
                placeholder="Search bot roles..."
                onChange={setBotRoleIds}
              />
            </div>
          </div>

          <div className="fa-row-actions" style={{ marginTop: 12 }}>
            <button type="button" className="sapphire-blue-btn" onClick={saveJoinRoles}>
              <Save size={14} /> Save Auto-Join Roles
            </button>
          </div>
        </section>

        <div className="fa-split-grid">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">CHAT PROGRESSION</div>
                <h3><Award size={15} /> 6 Level-Tier Roles</h3>
              </div>
              <button type="button" className="fa-pill-btn" onClick={() => saveProgression(true)}>
                <Sparkles size={13} /> Auto-Create Missing
              </button>
            </div>

            <div className="fa-form-grid">
              {LEVEL_TIERS.map((tier) => (
                <div key={tier.level} className="fa-field">
                  <label>{tier.label}</label>
                  <RoleSelect
                    roles={meta.roles || []}
                    onlySafe
                    value={tierRoles[tier.level]}
                    placeholder="Not assigned"
                    onChange={(rid) => setTierRoles((prev) => ({ ...prev, [tier.level]: rid }))}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">LIFESTYLE BADGES</div>
                <h3><Trophy size={15} /> 5 Economy Habit Roles</h3>
              </div>
            </div>

            <div className="fa-form-grid">
              {HABIT_ACHIEVEMENTS.map((ach) => (
                <div key={ach.key} className="fa-field">
                  <label>
                    {ach.label} <span className="fa-muted" style={{ fontWeight: 400 }}>({ach.hint})</span>
                  </label>
                  <RoleSelect
                    roles={meta.roles || []}
                    onlySafe
                    value={achRoles[ach.key]}
                    placeholder="Not assigned"
                    onChange={(rid) => setAchRoles((prev) => ({ ...prev, [ach.key]: rid }))}
                  />
                </div>
              ))}
            </div>
          </section>
        </div>

        <div>
          <button type="button" className="sapphire-blue-btn" onClick={() => saveProgression(false)}>
            <Save size={14} /> Save Progression &amp; Habit Roles
          </button>
        </div>
      </div>
    </div>
  );
}
