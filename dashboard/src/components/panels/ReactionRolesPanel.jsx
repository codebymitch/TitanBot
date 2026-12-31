import React, { useState } from 'react';
import { Send, Sparkles, Trash2 } from 'lucide-react';
import {
  ChannelSelect,
  InlinePillPicker,
  ModuleHeader,
  SettingRow,
  SettingsCard,
} from '../UiPrimitives';

export default function ReactionRolesPanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const reactionRoles = bundle?.reactionRoles || [];

  const [rrForm, setRrForm] = useState({
    channelId: '',
    title: 'Choose Your Roles',
    description: 'Select the roles you want from the menu below.',
    color: '#2563EB',
    roleIds: [],
  });
  const [formErr, setFormErr] = useState('');

  async function submitReactionRole(e) {
    e.preventDefault();
    if (!rrForm.channelId) return setFormErr('Select a target text channel.');
    if (!rrForm.title.trim() || !rrForm.description.trim()) return setFormErr('Title and description are required.');
    if (!rrForm.roleIds.length) return setFormErr('Select at least 1 safe role.');
    setFormErr('');
    const ch = (meta.channels || []).find((c) => c.id === rrForm.channelId);
    await runAction(
      'deploy-reaction-role',
      rrForm,
      ch ? `Reaction role menu posted to #${ch.name}` : 'Reaction role menu published'
    );
    setRrForm((f) => ({ ...f, roleIds: [] }));
    reloadBundle?.();
  }

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Sparkles}
        title="Reaction Roles"
        description="Publish self-assignable role menus so members can pick cosmetic or ping roles."
        helpText="Only roles sitting safely below Fallen Angel's role can be offered in self-assignable menus."
      />

      <div className="fa-stack">
        <SettingsCard
          title="Create Reaction Role Menu"
          description="Choose a channel, customize the embed, and pick safe roles to include."
        >
          <form onSubmit={submitReactionRole}>
            <SettingRow title="Target Channel" description="Channel where the role selection menu will be posted.">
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
                <input
                  type="color"
                  className="fa-color"
                  value={rrForm.color}
                  onChange={(e) => setRrForm((f) => ({ ...f, color: e.target.value }))}
                />
              </div>
            </SettingRow>

            <SettingRow title="Description" description="Shown inside the embed above the role picker dropdown." stack>
              <textarea
                className="fa-textarea"
                rows={3}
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
              {formErr && <p className="fa-field-error fa-shake-error" style={{ marginTop: 10 }}>{formErr}</p>}
              <div style={{ marginTop: 14 }}>
                <button type="submit" className="sapphire-blue-btn sapphire-3d-btn">
                  <Send size={14} /> Deploy Reaction Role Panel
                </button>
              </div>
            </SettingRow>
          </form>
        </SettingsCard>

        <SettingsCard title={`Published Panels (${reactionRoles.length})`} description="Active role menus in this server.">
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
