import React, { useMemo, useState } from 'react';
import { Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import OneClickSetupBanner from '../OneClickSetupBanner';
import { DEFAULT_REACTION_ROLE } from '../../utils/botDefaults';
import {
  BOT_DEFAULT_TEMPLATES,
  LEGACY_STUB_STRINGS,
  coalesceBotField,
} from '../../config/botDefaultTemplates';
import {
  ChannelSelect,
  ColorPickerField,
  CustomSelect,
  InlinePillPicker,
  ModuleHeader,
  SettingRow,
  SettingsCard,
} from '../UiPrimitives';

const DEFAULT_PING_ROLES = BOT_DEFAULT_TEMPLATES.reactionRoles.roles;

export default function ReactionRolesPanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const channelLocks = bundle?.channelLocks || {};
  const reactionRoles = bundle?.reactionRoles || [];
  const savedPreset = guildConfig.templates?.reactionRolePreset || {};

  const initialMatched = useMemo(() => {
    const roles = meta.roles || [];
    const roleIds = [];
    const roleEmojis = {};
    for (const def of DEFAULT_PING_ROLES) {
      const found = roles.find((r) => String(r.name || '').toLowerCase() === def.name.toLowerCase());
      if (found?.id) {
        roleIds.push(found.id);
        roleEmojis[found.id] = def.emoji;
      }
    }
    return { roleIds, roleEmojis };
  }, [meta.roles]);

  const [rrForm, setRrForm] = useState({
    channelId: channelLocks.selfrolesChannelId || '',
    title: coalesceBotField(savedPreset.title, LEGACY_STUB_STRINGS.rrTitle, DEFAULT_REACTION_ROLE.title),
    description: coalesceBotField(
      savedPreset.description,
      LEGACY_STUB_STRINGS.rrDescription,
      DEFAULT_REACTION_ROLE.description
    ),
    color: savedPreset.color || DEFAULT_REACTION_ROLE.color,
    roleIds: initialMatched.roleIds,
    roleEmojis: initialMatched.roleEmojis,
  });
  const [showNewRole, setShowNewRole] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({ name: '', color: '#3B82F6', hoist: false });
  const [creatingRole, setCreatingRole] = useState(false);
  const [seedingDefaults, setSeedingDefaults] = useState(false);
  const [formErr, setFormErr] = useState('');

  async function handleSeedDefaultPingRoles() {
    if (seedingDefaults) return;
    setFormErr('');
    setSeedingDefaults(true);
    try {
      const roles = [...(meta.roles || [])];
      const nextIds = [...rrForm.roleIds];
      const nextEmojis = { ...rrForm.roleEmojis };
      let createdCount = 0;

      for (const def of DEFAULT_PING_ROLES) {
        let matched = roles.find((r) => String(r.name || '').toLowerCase() === def.name.toLowerCase());
        if (!matched) {
          const res = await runAction(
            'create-role',
            { name: def.name, color: def.color, hoist: false, mentionable: true },
            `Created @${def.name}`
          ).catch(() => null);
          if (res?.result?.id) {
            matched = { id: res.result.id, name: def.name };
            roles.push(matched);
            createdCount += 1;
          }
        }
        if (matched?.id) {
          if (!nextIds.includes(matched.id)) nextIds.push(matched.id);
          nextEmojis[matched.id] = def.emoji;
        }
      }

      setRrForm((f) => ({
        ...f,
        title: DEFAULT_REACTION_ROLE.title,
        description: DEFAULT_REACTION_ROLE.description,
        color: DEFAULT_REACTION_ROLE.color,
        roleIds: nextIds.slice(0, 25),
        roleEmojis: nextEmojis,
      }));
      if (createdCount > 0) await reloadBundle?.();
    } finally {
      setSeedingDefaults(false);
    }
  }

  async function handleCreateRole(e) {
    e.preventDefault();
    if (!newRoleForm.name.trim()) return setFormErr('Enter a role name to create.');
    setFormErr('');
    setCreatingRole(true);
    try {
      const res = await runAction(
        'create-role',
        {
          name: newRoleForm.name.trim().slice(0, 100),
          color: newRoleForm.color,
          hoist: newRoleForm.hoist,
        },
        `Created role @${newRoleForm.name.trim()}`
      );
      if (res?.result?.id) {
        setRrForm((f) => ({
          ...f,
          roleIds: [...new Set([...f.roleIds, res.result.id])].slice(0, 25),
        }));
      }
      setNewRoleForm({ name: '', color: '#3B82F6', hoist: false });
      setShowNewRole(false);
      await reloadBundle?.();
    } finally {
      setCreatingRole(false);
    }
  }

  async function submitReactionRole(e) {
    e.preventDefault();
    if (!rrForm.channelId) return setFormErr('Select a target text channel.');
    if (!rrForm.title.trim() || !rrForm.description.trim()) return setFormErr('Title and description are required.');
    if (!rrForm.roleIds.length) return setFormErr('Select at least 1 safe role (or click Load 5 Default Ping Roles above).');
    setFormErr('');
    const ch = (meta.channels || []).find((c) => c.id === rrForm.channelId);
    const cleanedEmojis = {};
    for (const rid of rrForm.roleIds) {
      if (rrForm.roleEmojis?.[rid]?.trim()) {
        cleanedEmojis[rid] = rrForm.roleEmojis[rid].trim();
      }
    }
    await runAction(
      'deploy-reaction-role',
      {
        channelId: rrForm.channelId,
        title: rrForm.title,
        description: rrForm.description,
        color: rrForm.color,
        roleIds: rrForm.roleIds,
        roleEmojis: cleanedEmojis,
      },
      ch ? `Reaction role menu posted to #${ch.name}` : 'Reaction role menu published'
    );
    setRrForm((f) => ({ ...f, roleIds: [], roleEmojis: {} }));
    reloadBundle?.();
  }

  const isPro = Boolean(bundle?.entitlement?.isPro);

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Sparkles}
        title="Reaction Roles"
        docsSlug="roles-progression"
        description="Publish self-assignable role menus (#🪸・self-roles) with custom emojis, or auto-seed Fallen Angel's 5 Ping Roles."
        helpText="Any role sitting below Fallen Angel's role can be offered in self-assignable menus with optional Unicode or custom server emojis."
        rightSlot={
          <span className={`fa-plan-cap-pill ${isPro ? 'is-pro' : ''}`}>
            {isPro ? 'Pro • Unlimited Panels (25 roles/panel)' : `Free Plan: ${reactionRoles.length} / 5 panels (max 20 roles each)`}
          </span>
        }
      />

      <OneClickSetupBanner
        scope="reaction-roles"
        runAction={runAction}
        reloadBundle={reloadBundle}
        onApplied={() =>
          setRrForm((f) => ({
            ...f,
            title: DEFAULT_REACTION_ROLE.title,
            description: DEFAULT_REACTION_ROLE.description,
            color: DEFAULT_REACTION_ROLE.color,
          }))
        }
      />

      <div className="fa-stack">
        <SettingsCard
          title="Create Reaction Role Menu (#🪸・self-roles)"
          description="Choose any channel, customize the embed, bind emojis to roles, and publish."
          action={
            <button
              type="button"
              className="sapphire-ghost-btn"
              onClick={() => setShowNewRole((v) => !v)}
            >
              <Plus size={14} strokeWidth={2} /> {showNewRole ? 'Close Role Builder' : 'New Discord Role'}
            </button>
          }
        >
          {showNewRole && (
            <SettingRow
              title="Create Brand-New Discord Role"
              description="Creates a new role directly in your Discord server and adds it to your selection."
              stack
            >
              <form onSubmit={handleCreateRole} className="sapphire-inline-create-box">
                <input
                  type="text"
                  className="fa-input sapphire-compact-input"
                  placeholder="Role name (e.g. Announcements)"
                  maxLength={100}
                  value={newRoleForm.name}
                  onChange={(e) => setNewRoleForm((f) => ({ ...f, name: e.target.value }))}
                />
                <ColorPickerField
                  label="New role color"
                  value={newRoleForm.color}
                  onChange={(hex) => setNewRoleForm((f) => ({ ...f, color: hex }))}
                />
                <button type="submit" className="sapphire-blue-btn sapphire-3d-btn" disabled={creatingRole}>
                  {creatingRole ? 'Creating...' : 'Create Role'}
                </button>
              </form>
            </SettingRow>
          )}

          <SettingRow
            title="Default 5 Ping Roles Preset"
            description="Pre-configured Fallen Angel ping roles: 📝 Codes Ping, 🎉 Giveaway Ping, 💈 Polls Ping, 🥂 Event Ping, 📹 Content Ping."
            stack
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              {DEFAULT_PING_ROLES.map((r) => (
                <span key={r.key} className="sapphire-selected-pill">
                  <span className="sapphire-pill-dot" style={{ background: r.color }} />
                  <span>{r.emoji} {r.name}</span>
                </span>
              ))}
              <button
                type="button"
                className="sapphire-ghost-btn"
                disabled={seedingDefaults}
                onClick={handleSeedDefaultPingRoles}
              >
                <Sparkles size={13} /> {seedingDefaults ? 'Syncing Ping Roles...' : 'Load / Create 5 Ping Roles'}
              </button>
            </div>
          </SettingRow>

          <form onSubmit={submitReactionRole}>
            <SettingRow title="Target Channel" description="Channel (#🪸・self-roles) where the role selection menu will be posted.">
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={rrForm.channelId}
                onChange={(id) => {
                  setRrForm((f) => ({ ...f, channelId: id || '' }));
                  setFormErr('');
                }}
              />
            </SettingRow>

            <SettingRow title="Panel Title & Accent Color" description="Header and sidebar accent color for the Discord embed.">
              <div className="sapphire-inline-controls">
                <input
                  type="text"
                  className="fa-input sapphire-compact-input"
                  maxLength={256}
                  value={rrForm.title}
                  onChange={(e) => setRrForm((f) => ({ ...f, title: e.target.value }))}
                />
                <ColorPickerField
                  label="Embed accent color"
                  value={rrForm.color}
                  onChange={(hex) => setRrForm((f) => ({ ...f, color: hex }))}
                />
              </div>
            </SettingRow>

            <SettingRow title="Description" description="Shown inside the embed above the role picker dropdown." stack>
              <textarea
                className="fa-textarea"
                rows={4}
                maxLength={2000}
                value={rrForm.description}
                onChange={(e) => setRrForm((f) => ({ ...f, description: e.target.value }))}
              />
            </SettingRow>

            <SettingRow title="Self-Assignable Roles" description="Safe roles members can toggle for themselves." stack>
              <InlinePillPicker
                type="role"
                onlySafeRoles
                items={meta.roles || []}
                selectedIds={rrForm.roleIds}
                onChange={(ids) => {
                  setRrForm((f) => ({ ...f, roleIds: ids }));
                  setFormErr('');
                }}
                placeholder="Search safe roles..."
                emptyText="No roles selected"
              />
            </SettingRow>

            {rrForm.roleIds.length > 0 && (
              <SettingRow
                title="Role Emoji Bindings"
                description="Optional Unicode (e.g. 🔥) or custom emoji for each role option."
                stack
              >
                <div className="fa-stack" style={{ width: '100%', gap: 8 }}>
                  {rrForm.roleIds.map((rid) => {
                    const roleObj = (meta.roles || []).find((r) => r.id === rid);
                    return (
                      <div key={rid} className="sapphire-inline-controls" style={{ width: '100%' }}>
                        <span className="sapphire-selected-pill" style={{ minWidth: 160 }}>
                          <span
                            className="sapphire-pill-dot"
                            style={{ background: roleObj?.color && roleObj.color !== '#000000' ? roleObj.color : '#9CA3AF' }}
                          />
                          <span>@{roleObj?.name || rid}</span>
                        </span>
                        <input
                          type="text"
                          className="fa-input sapphire-compact-input"
                          style={{ maxWidth: 180 }}
                          placeholder="Emoji (e.g. 🎮 or <:name:id>)"
                          maxLength={64}
                          value={rrForm.roleEmojis?.[rid] || ''}
                          onChange={(e) =>
                            setRrForm((f) => ({
                              ...f,
                              roleEmojis: { ...(f.roleEmojis || {}), [rid]: e.target.value },
                            }))
                          }
                        />
                        {(meta.emojis || []).length > 0 && (
                          <div style={{ minWidth: 180 }}>
                            <CustomSelect
                              placeholder="Server emojis..."
                              value=""
                              options={(meta.emojis || []).slice(0, 40).map((em) => ({
                                value: `<${em.animated ? 'a' : ''}:${em.name}:${em.id}>`,
                                label: `:${em.name}:`,
                              }))}
                              onChange={(val) => {
                                if (!val) return;
                                setRrForm((f) => ({
                                  ...f,
                                  roleEmojis: { ...(f.roleEmojis || {}), [rid]: val },
                                }));
                              }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </SettingRow>
            )}

            <SettingRow title="Deploy Panel" description="Post this interactive self-role menu to the selected channel.">
              <div>
                {formErr && <p className="fa-field-error fa-shake-error" style={{ marginBottom: 10 }}>{formErr}</p>}
                <button type="submit" className="sapphire-blue-btn sapphire-3d-btn">
                  <Send size={14} /> Deploy Reaction Role Panel
                </button>
              </div>
            </SettingRow>
          </form>
        </SettingsCard>

        <SettingsCard
          title={`Published Panels (${reactionRoles.length})`}
          description="Active role menus in this server."
          action={
            reactionRoles.length > 0 ? (
              <span className="fa-sync-pill is-synced">
                <span className="fa-sync-dot" aria-hidden="true" />
                <span>Active in Discord</span>
              </span>
            ) : null
          }
        >
          <div style={{ padding: '20px 24px' }}>
            {reactionRoles.length === 0 ? (
              <p className="fa-muted" style={{ fontSize: 14 }}>No active reaction role panels found for this server.</p>
            ) : (
              <div className="fa-list">
                {reactionRoles.map((panel) => {
                  const chName = (meta.channels || []).find((c) => c.id === panel.channelId)?.name || panel.channelId;
                  const roleList = Array.isArray(panel.roles) ? panel.roles : Object.values(panel.roles || {});
                  return (
                    <div key={panel.messageId} className="fa-list-row">
                      <div>
                        <strong>#{chName}</strong> · <span className="fa-muted">{roleList.length} roles bound</span>
                        <div className="fa-muted" style={{ fontSize: 12.5 }}>Message ID: {panel.messageId}</div>
                      </div>
                      <button
                        type="button"
                        className="fa-pill-btn danger"
                        onClick={async () => {
                          await runAction('delete-reaction-role', { messageId: panel.messageId }, 'Reaction role panel removed');
                          reloadBundle?.();
                        }}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </SettingsCard>
      </div>
    </div>
  );
}
