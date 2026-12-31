import React, { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { MultiEntityPicker, ToggleSwitch } from '../UiPrimitives';

export default function CustomCommandsPanel({ bundle, patchConfig, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const customCommands = guildConfig.customCommands || [];
  const slashCustomCommands = bundle?.slashCustomCommands || [];

  const [cmdForm, setCmdForm] = useState({
    trigger: '',
    response: '',
    embedTitle: '',
    embedDescription: '',
    embedColor: '#2563EB',
    allowedRoles: [],
    cooldownSec: 3,
    deleteTrigger: false,
  });
  const [err, setErr] = useState('');

  async function addCustomCommand(e) {
    e.preventDefault();
    const trigger = cmdForm.trigger.trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(trigger)) {
      return setErr('Trigger must be 1–32 alphanumeric, dash, or underscore characters.');
    }
    const textBody = cmdForm.response.trim() || cmdForm.embedDescription.trim();
    if (!textBody && !cmdForm.embedTitle.trim()) {
      return setErr('Provide a text response or embed content.');
    }
    if (customCommands.some((c) => c.trigger.toLowerCase() === trigger)) {
      return setErr(`Custom command "${trigger}" already exists.`);
    }
    setErr('');

    const nextList = [
      ...customCommands,
      {
        id: `cmd_${Date.now()}`,
        trigger,
        response: cmdForm.response.trim(),
        embedTitle: cmdForm.embedTitle.trim() || null,
        embedDescription: cmdForm.embedDescription.trim() || null,
        embedColor: cmdForm.embedColor || '#2563EB',
        allowedRoles: cmdForm.allowedRoles,
        cooldownSec: Number(cmdForm.cooldownSec) || 0,
        enabled: true,
        deleteTrigger: Boolean(cmdForm.deleteTrigger),
      },
    ];

    await patchConfig('custom_commands', { customCommands: nextList }, `Custom command "${trigger}" added`);
    // Also persist to custom_commands SQL table so /customcmd run works with it
    await runAction(
      'upsert-custom-command',
      {
        name: trigger,
        title: cmdForm.embedTitle.trim() || null,
        response: textBody || cmdForm.embedTitle.trim(),
      },
      `Synced /customcmd "${trigger}"`
    ).catch(() => {});

    setCmdForm({
      trigger: '',
      response: '',
      embedTitle: '',
      embedDescription: '',
      embedColor: '#2563EB',
      allowedRoles: [],
      cooldownSec: 3,
      deleteTrigger: false,
    });
    reloadBundle?.();
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">CUSTOM COMMANDS</div>
        <h2>Custom triggers &amp; <em>tag embeds.</em></h2>
        <p>
          Create prefix triggers (<code>{guildConfig.prefix || '!'}name</code>) and <code>/customcmd</code> tags
          stored directly in Neon PostgreSQL.
        </p>
      </div>

      <div className="fa-stack">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">BUILDER</div>
              <h3><Sparkles size={15} /> Add Custom Command</h3>
            </div>
          </div>

          <form onSubmit={addCustomCommand} className="fa-form-grid">
            <div className="fa-field">
              <label>Trigger (used after {guildConfig.prefix || '!'})</label>
              <input
                type="text"
                className="fa-input"
                maxLength={32}
                placeholder="rules"
                value={cmdForm.trigger}
                onChange={(e) => setCmdForm((f) => ({ ...f, trigger: e.target.value }))}
              />
            </div>
            <div className="fa-field">
              <label>Cooldown (seconds)</label>
              <input
                type="number"
                className="fa-input"
                min={0}
                max={3600}
                value={cmdForm.cooldownSec}
                onChange={(e) => setCmdForm((f) => ({ ...f, cooldownSec: Number(e.target.value) }))}
              />
            </div>
            <div className="fa-field full">
              <label>Plain Text Response (supports {'{user}'}, {'{server}'})</label>
              <textarea
                className="fa-textarea"
                rows={2}
                maxLength={2000}
                value={cmdForm.response}
                onChange={(e) => setCmdForm((f) => ({ ...f, response: e.target.value }))}
              />
            </div>
            <div className="fa-field">
              <label>Optional Embed Title</label>
              <input
                type="text"
                className="fa-input"
                maxLength={256}
                value={cmdForm.embedTitle}
                onChange={(e) => setCmdForm((f) => ({ ...f, embedTitle: e.target.value }))}
              />
            </div>
            <div className="fa-field">
              <label>Embed Color</label>
              <input
                type="color"
                className="fa-input"
                value={cmdForm.embedColor}
                onChange={(e) => setCmdForm((f) => ({ ...f, embedColor: e.target.value }))}
              />
            </div>
            <div className="fa-field full">
              <label>Optional Embed Description</label>
              <textarea
                className="fa-textarea"
                rows={2}
                maxLength={2000}
                value={cmdForm.embedDescription}
                onChange={(e) => setCmdForm((f) => ({ ...f, embedDescription: e.target.value }))}
              />
            </div>
            <div className="fa-field full">
              <label>Allowed Roles (empty = everyone)</label>
              <MultiEntityPicker
                type="role"
                items={meta.roles || []}
                selectedIds={cmdForm.allowedRoles}
                maxItems={25}
                placeholder="Search roles..."
                onChange={(ids) => setCmdForm((f) => ({ ...f, allowedRoles: ids }))}
              />
            </div>
            <div className="fa-field full fa-toggle-row">
              <div>
                <b>Delete User&apos;s Trigger Message</b>
                <p>Clean up the user&apos;s trigger message right after Fallen Angel responds.</p>
              </div>
              <ToggleSwitch
                label="Delete trigger message"
                checked={cmdForm.deleteTrigger}
                onChange={(val) => setCmdForm((f) => ({ ...f, deleteTrigger: val }))}
              />
            </div>
            {err && <p className="fa-field-error full">{err}</p>}
            <div className="fa-field full">
              <button type="submit" className="sapphire-blue-btn">
                <Plus size={14} /> Add Custom Command
              </button>
            </div>
          </form>
        </section>

        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">ACTIVE COMMANDS</div>
              <h3>Configured Commands ({customCommands.length})</h3>
            </div>
          </div>
          {customCommands.length === 0 && slashCustomCommands.length === 0 ? (
            <p className="fa-muted" style={{ fontSize: 13 }}>No custom commands added yet.</p>
          ) : (
            <div className="fa-list">
              {customCommands.map((cmd) => (
                <div key={cmd.id} className="fa-list-row">
                  <div>
                    <strong>{guildConfig.prefix || '!'}{cmd.trigger}</strong>{' '}
                    <span className={`fa-badge ${cmd.enabled !== false ? 'on' : ''}`}>
                      {cmd.enabled !== false ? 'Active' : 'Paused'}
                    </span>
                    <div className="fa-muted" style={{ fontSize: 12 }}>
                      {cmd.embedTitle || cmd.response || cmd.embedDescription}
                    </div>
                  </div>
                  <div className="fa-inline-group">
                    <ToggleSwitch
                      label={`Toggle ${cmd.trigger}`}
                      checked={cmd.enabled !== false}
                      onChange={(val) => {
                        const next = customCommands.map((c) => (c.id === cmd.id ? { ...c, enabled: val } : c));
                        patchConfig('custom_commands', { customCommands: next }, `${cmd.trigger} ${val ? 'enabled' : 'paused'}`);
                      }}
                    />
                    <button
                      type="button"
                      className="fa-pill-btn danger"
                      onClick={async () => {
                        const next = customCommands.filter((c) => c.id !== cmd.id);
                        await patchConfig('custom_commands', { customCommands: next }, `Deleted "${cmd.trigger}"`);
                        await runAction('delete-custom-command', { name: cmd.trigger }, `Removed /customcmd "${cmd.trigger}"`).catch(() => {});
                        reloadBundle?.();
                      }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </div>
              ))}

              {slashCustomCommands
                .filter((sc) => !customCommands.some((c) => c.trigger.toLowerCase() === sc.name.toLowerCase()))
                .map((sc) => (
                  <div key={`sql-${sc.name}`} className="fa-list-row">
                    <div>
                      <strong>/customcmd {sc.name}</strong>{' '}
                      <span className="fa-badge gold">{sc.uses || 0} uses</span>
                      <div className="fa-muted" style={{ fontSize: 12 }}>
                        {sc.title || sc.response}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="fa-pill-btn danger"
                      onClick={async () => {
                        await runAction('delete-custom-command', { name: sc.name }, `Deleted "${sc.name}"`);
                        reloadBundle?.();
                      }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
