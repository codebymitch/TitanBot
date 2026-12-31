import React, { useState } from 'react';
import { Send, Sparkles, Trash2 } from 'lucide-react';
import { ChannelSelect, MultiEntityPicker } from '../UiPrimitives';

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
    await runAction('deploy-reaction-role', rrForm, 'Reaction Role panel published to Discord');
    setRrForm((f) => ({ ...f, roleIds: [] }));
    reloadBundle?.();
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">REACTION ROLES</div>
        <h2>Self-assignable <em>role menus.</em></h2>
        <p>Publish hierarchy-safe Discord select-menu panels so members can claim cosmetic or ping roles instantly.</p>
      </div>

      <div className="fa-stack">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">PUBLISH TO DISCORD</div>
              <h3><Sparkles size={15} /> Create Reaction Role Panel</h3>
            </div>
          </div>

          <form onSubmit={submitReactionRole} className="fa-form-grid">
            <div className="fa-field">
              <label>Target Channel</label>
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={rrForm.channelId}
                onChange={(id) => setRrForm((f) => ({ ...f, channelId: id || '' }))}
              />
            </div>
            <div className="fa-field">
              <label>Embed Accent Color</label>
              <input
                type="color"
                className="fa-input"
                value={rrForm.color}
                onChange={(e) => setRrForm((f) => ({ ...f, color: e.target.value }))}
              />
            </div>
            <div className="fa-field full">
              <label>Panel Title</label>
              <input
                type="text"
                className="fa-input"
                maxLength={256}
                value={rrForm.title}
                onChange={(e) => setRrForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>
            <div className="fa-field full">
              <label>Description</label>
              <textarea
                className="fa-textarea"
                rows={3}
                maxLength={2000}
                value={rrForm.description}
                onChange={(e) => setRrForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
            <div className="fa-field full">
              <label>Self-Assignable Roles (hierarchy-safe)</label>
              <MultiEntityPicker
                type="role"
                onlySafeRoles
                items={meta.roles || []}
                selectedIds={rrForm.roleIds}
                onChange={(ids) => setRrForm((f) => ({ ...f, roleIds: ids }))}
                placeholder="Search safe roles..."
              />
            </div>
            {formErr && <p className="fa-field-error full">{formErr}</p>}
            <div className="fa-field full">
              <button type="submit" className="sapphire-blue-btn">
                <Send size={14} /> Deploy Reaction Role Panel
              </button>
            </div>
          </form>
        </section>

        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">ACTIVE PANELS</div>
              <h3>Published Panels ({reactionRoles.length})</h3>
            </div>
          </div>
          {reactionRoles.length === 0 ? (
            <p className="fa-muted" style={{ fontSize: 13 }}>No active reaction role panels found for this server.</p>
          ) : (
            <div className="fa-list">
              {reactionRoles.map((panel) => {
                const chName = (meta.channels || []).find((c) => c.id === panel.channelId)?.name || panel.channelId;
                const roleList = Array.isArray(panel.roles) ? panel.roles : Object.values(panel.roles || {});
                return (
                  <div key={panel.messageId} className="fa-list-row">
                    <div>
                      <strong>#{chName}</strong> · <span className="fa-muted">{roleList.length} roles bound</span>
                      <div className="fa-muted" style={{ fontSize: 12 }}>Message ID: {panel.messageId}</div>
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
        </section>
      </div>
    </div>
  );
}
