import React, { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  ColorPickerField,
  InlinePillPicker,
  ModuleHeader,
  SettingRow,
  SettingsCard,
  SquashToggle,
} from '../UiPrimitives';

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
      return setErr('Trigger must be 1–32 letters, numbers, dashes, or underscores.');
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
    await runAction(
      'upsert-custom-command',
      {
        name: trigger,
        title: cmdForm.embedTitle.trim() || null,
        response: textBody || cmdForm.embedTitle.trim(),
      },
      `Custom command "${trigger}" synced`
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

  const isPro = Boolean(bundle?.entitlement?.isPro);
  const totalCommands = customCommands.length + slashCustomCommands.length;

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Sparkles}
        title="Custom Commands"
        description={`Create custom prefix triggers (${guildConfig.prefix || '!'}name) and /customcmd tags with optional embeds.`}
        helpText="You can reply with plain text, a rich colored embed, or both—and restrict triggers to specific roles."
        rightSlot={
          <span className={`fa-plan-cap-pill ${isPro ? 'is-pro' : ''}`}>
            {isPro ? 'Pro • Unlimited Commands' : `Free Plan: ${totalCommands} / 25 commands`}
          </span>
        }
      />

      <div className="fa-stack">
        <SettingsCard
          title="Add Custom Command"
          description="Define a trigger word, cooldown, response, and optional embed styling."
        >
          <form onSubmit={addCustomCommand}>
            <SettingRow
              title="Trigger Name & Cooldown"
              description={`Triggered with ${guildConfig.prefix || '!'}<trigger> or /customcmd run.`}
            >
              <div className="sapphire-inline-controls">
                <input
                  type="text"
                  className={`fa-input sapphire-compact-input ${err ? 'fa-shake-error' : ''}`}
                  maxLength={32}
                  placeholder="rules"
                  value={cmdForm.trigger}
                  onChange={(e) => {
                    setCmdForm((f) => ({ ...f, trigger: e.target.value }));
                    setErr('');
                  }}
                />
                <input
                  type="number"
                  className="fa-input sapphire-number-input"
                  min={0}
                  max={3600}
                  value={cmdForm.cooldownSec}
                  onChange={(e) => setCmdForm((f) => ({ ...f, cooldownSec: Number(e.target.value) }))}
                />
                <span className="sapphire-input-unit">sec</span>
              </div>
            </SettingRow>

            <SettingRow
              title="Plain Text Response"
              description="Supports {user} and {server} placeholders."
              stack
            >
              <textarea
                className="fa-textarea"
                rows={2}
                maxLength={2000}
                value={cmdForm.response}
                onChange={(e) => setCmdForm((f) => ({ ...f, response: e.target.value }))}
              />
            </SettingRow>

            <SettingRow title="Embed Title & Color" description="Optional embed card shown alongside or instead of text.">
              <div className="sapphire-inline-controls">
                <input
                  type="text"
                  className="fa-input sapphire-compact-input"
                  maxLength={256}
                  placeholder="Optional title"
                  value={cmdForm.embedTitle}
                  onChange={(e) => setCmdForm((f) => ({ ...f, embedTitle: e.target.value }))}
                />
                <ColorPickerField
                  label="Custom embed color"
                  value={cmdForm.embedColor}
                  onChange={(hex) => setCmdForm((f) => ({ ...f, embedColor: hex }))}
                />
              </div>
            </SettingRow>

            <SettingRow title="Embed Description" description="Optional rich markdown body for the embed card." stack>
              <textarea
                className="fa-textarea"
                rows={2}
                maxLength={2000}
                value={cmdForm.embedDescription}
                onChange={(e) => setCmdForm((f) => ({ ...f, embedDescription: e.target.value }))}
              />
            </SettingRow>

            <SettingRow title="Allowed Roles" description="Leave empty so any member can use this command." stack>
              <InlinePillPicker
                type="role"
                items={meta.roles || []}
                selectedIds={cmdForm.allowedRoles}
                maxItems={25}
                placeholder="Search roles..."
                emptyText="Everyone allowed"
                onChange={(ids) => setCmdForm((f) => ({ ...f, allowedRoles: ids }))}
              />
            </SettingRow>

            <SettingRow
              title="Delete Trigger Message"
              description="Automatically remove the user's message right after Fallen Angel responds."
            >
              <SquashToggle
                label="Delete trigger message"
                checked={cmdForm.deleteTrigger}
                onChange={(val) => setCmdForm((f) => ({ ...f, deleteTrigger: val }))}
              />
            </SettingRow>

            <div style={{ padding: '18px 24px' }}>
              {err && <p className="fa-field-error fa-shake-error" style={{ marginBottom: 12 }}>{err}</p>}
              <button type="submit" className="sapphire-blue-btn sapphire-3d-btn">
                <Plus size={14} /> Add Custom Command
              </button>
            </div>
          </form>
        </SettingsCard>

        <SettingsCard
          title={`Configured Commands (${customCommands.length})`}
          description="Enable, pause, or delete active custom commands."
        >
          <div style={{ padding: '20px 24px' }}>
            {customCommands.length === 0 && slashCustomCommands.length === 0 ? (
              <p className="fa-muted" style={{ fontSize: 14 }}>No custom commands added yet.</p>
            ) : (
              <div className="fa-list">
                {customCommands.map((cmd) => (
                  <div key={cmd.id} className="fa-list-row">
                    <div>
                      <strong>{guildConfig.prefix || '!'}{cmd.trigger}</strong>{' '}
                      <span className={`fa-badge ${cmd.enabled !== false ? 'on' : ''}`}>
                        {cmd.enabled !== false ? 'Active' : 'Paused'}
                      </span>
                      <div className="fa-muted" style={{ fontSize: 12.5 }}>
                        {cmd.embedTitle || cmd.response || cmd.embedDescription}
                      </div>
                    </div>
                    <div className="fa-inline-group">
                      <SquashToggle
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
                          await runAction('delete-custom-command', { name: cmd.trigger }, `Removed "${cmd.trigger}"`).catch(() => {});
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
                        <div className="fa-muted" style={{ fontSize: 12.5 }}>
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
          </div>
        </SettingsCard>
      </div>
    </div>
  );
}
