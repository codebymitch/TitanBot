import React, { useMemo, useState } from 'react';
import { Send, Sparkles, UserCheck } from 'lucide-react';
import OneClickSetupBanner from '../OneClickSetupBanner';
import { DEFAULT_WELCOME_TEMPLATE } from '../../utils/botDefaults';
import {
  ChannelSelect,
  ColorPickerField,
  InlinePillPicker,
  ModuleHeader,
  SettingRow,
  SettingsCard,
  SquashToggle,
  UnsavedChangesBar,
} from '../UiPrimitives';

export default function WelcomePanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const initial = bundle?.welcomeConfig || {};

  const initialState = useMemo(
    () => ({
      enabled: Boolean(initial.enabled),
      channelId: initial.channelId || null,
      welcomeMessage: initial.welcomeMessage || DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
      welcomePing: Boolean(initial.welcomePing),
      welcomeImage: initial.welcomeImage || '',
      welcomeEmbed: {
        title: initial.welcomeEmbed?.title || DEFAULT_WELCOME_TEMPLATE.welcomeEmbed.title,
        color: initial.welcomeEmbed?.color || DEFAULT_WELCOME_TEMPLATE.welcomeEmbed.color,
        footer: initial.welcomeEmbed?.footer || DEFAULT_WELCOME_TEMPLATE.welcomeEmbed.footer,
        thumbnail: initial.welcomeEmbed?.thumbnail !== false,
      },
      goodbyeEnabled: Boolean(initial.goodbyeEnabled),
      goodbyeChannelId: initial.goodbyeChannelId || null,
      leaveMessage: initial.leaveMessage || DEFAULT_WELCOME_TEMPLATE.leaveMessage,
      goodbyePing: Boolean(initial.goodbyePing),
      leaveEmbed: {
        title: initial.leaveEmbed?.title || DEFAULT_WELCOME_TEMPLATE.leaveEmbed.title,
        color: initial.leaveEmbed?.color || DEFAULT_WELCOME_TEMPLATE.leaveEmbed.color,
        footer: initial.leaveEmbed?.footer || DEFAULT_WELCOME_TEMPLATE.leaveEmbed.footer,
        thumbnail: initial.leaveEmbed?.thumbnail !== false,
      },
      boostEnabled: Boolean(initial.boostEnabled),
      boostChannelId: initial.boostChannelId || bundle?.guildConfig?.templates?.boostChannelId || null,
      boostMessage:
        initial.boostMessage ||
        bundle?.guildConfig?.templates?.boostMessage ||
        DEFAULT_WELCOME_TEMPLATE.boostMessage,
      roleIds: initial.roleIds || [],
      botRoleIds: initial.botRoleIds || [],
      autoRoleDelay: initial.autoRoleDelay || 0,
    }),
    [initial, bundle?.guildConfig?.templates?.boostChannelId, bundle?.guildConfig?.templates?.boostMessage]
  );

  const [form, setForm] = useState(initialState);
  const [saving, setSaving] = useState(false);

  const dirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialState),
    [form, initialState]
  );

  async function saveWelcome(nextState = form) {
    setSaving(true);
    try {
      await runAction(
        'update-welcome',
        {
          ...nextState,
          welcomeImage: nextState.welcomeImage || null,
        },
        'Welcome & boost settings saved'
      );
    } finally {
      setSaving(false);
    }
  }

  function updateField(patch) {
    setForm((prev) => ({ ...prev, ...patch }));
  }

  const previewText = (form.welcomeMessage || '')
    .replace(/\{user\}/g, '@Member')
    .replace(/\{username\}/g, 'Member')
    .replace(/\{server\}/g, meta.guild?.name || 'Your Server')
    .replace(/\{memberCount\}/g, String(meta.guild?.memberCount || 128));

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={UserCheck}
        title="Welcome & Boosts"
        description="Customize welcome greetings, goodbye messages, server boost thank-yous, and auto-join roles."
        helpText="Use {user}, {username}, {server}, and {memberCount} in templates. Click Save Changes at the bottom to update."
      />

      <OneClickSetupBanner
        scope="welcome"
        runAction={runAction}
        reloadBundle={reloadBundle}
        onApplied={() =>
          setForm((prev) => ({
            ...prev,
            welcomeMessage: DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
            welcomeEmbed: { ...DEFAULT_WELCOME_TEMPLATE.welcomeEmbed },
            leaveMessage: DEFAULT_WELCOME_TEMPLATE.leaveMessage,
            leaveEmbed: { ...DEFAULT_WELCOME_TEMPLATE.leaveEmbed },
            boostMessage: DEFAULT_WELCOME_TEMPLATE.boostMessage,
          }))
        }
      />

      <div className="fa-stack">
        <SettingsCard
          title="Welcome Greeting"
          description="Send a customized welcome embed when a new member joins."
          action={
            <div className="sapphire-inline-controls">
              <button
                type="button"
                className="sapphire-ghost-btn"
                onClick={async () => {
                  await saveWelcome(form);
                  await runAction('test-welcome', { channelId: form.channelId }, 'Test welcome message sent');
                }}
              >
                <Send size={13} /> Send Test Preview
              </button>
              <SquashToggle
                label="Welcome Enabled"
                checked={form.enabled}
                onChange={(val) => {
                  const next = { ...form, enabled: val };
                  setForm(next);
                  saveWelcome(next);
                }}
              />
            </div>
          }
        >
          <SettingRow title="Welcome Channel" description="Text channel where welcome cards are posted.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={form.channelId}
              onChange={(id) => updateField({ channelId: id })}
            />
          </SettingRow>

          <SettingRow title="Ping Member Above Embed" description="Mention the new member right above the embed card.">
            <SquashToggle
              label="Ping on welcome"
              checked={form.welcomePing}
              onChange={(val) => updateField({ welcomePing: val })}
            />
          </SettingRow>

          <SettingRow title="Embed Title & Accent Color" description="Title text and left accent stripe color.">
            <div className="sapphire-inline-controls">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                maxLength={256}
                value={form.welcomeEmbed.title}
                onChange={(e) => updateField({ welcomeEmbed: { ...form.welcomeEmbed, title: e.target.value } })}
              />
              <ColorPickerField
                label="Welcome embed color"
                value={form.welcomeEmbed.color}
                onChange={(hex) => updateField({ welcomeEmbed: { ...form.welcomeEmbed, color: hex } })}
              />
            </div>
          </SettingRow>

          <SettingRow title="Banner Image URL" description="Optional banner image displayed inside the welcome card.">
            <input
              type="url"
              className="fa-input sapphire-compact-input"
              placeholder="https://..."
              value={form.welcomeImage}
              onChange={(e) => updateField({ welcomeImage: e.target.value })}
            />
          </SettingRow>

          <SettingRow
            title="Welcome Message Body"
            description="Variables: {user}, {username}, {server}, {memberCount}"
            stack
          >
            <textarea
              className="fa-textarea"
              rows={3}
              maxLength={2000}
              value={form.welcomeMessage}
              onChange={(e) => updateField({ welcomeMessage: e.target.value })}
            />
            <div className="fa-discord-preview" style={{ borderLeftColor: form.welcomeEmbed.color, marginTop: 14, width: '100%' }}>
              {form.welcomePing && <div className="fa-discord-ping">@Member</div>}
              <div className="fa-discord-embed">
                <strong><Sparkles size={13} style={{ marginRight: 6, verticalAlign: 'middle' }} />{form.welcomeEmbed.title}</strong>
                <p>{previewText}</p>
                {form.welcomeImage && <img src={form.welcomeImage} alt="Welcome banner" className="fa-discord-img" />}
                <footer>{form.welcomeEmbed.footer.replace(/\{server\}/g, meta.guild?.name || 'Your Server')}</footer>
              </div>
            </div>
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Goodbye Message"
          description="Send a farewell note when a member leaves the server."
          action={
            <div className="sapphire-inline-controls">
              <button
                type="button"
                className="sapphire-ghost-btn"
                onClick={async () => {
                  await saveWelcome(form);
                  await runAction('test-goodbye', { channelId: form.goodbyeChannelId }, 'Test goodbye message sent');
                }}
              >
                <Send size={13} /> Send Test Preview
              </button>
              <SquashToggle
                label="Goodbye Enabled"
                checked={form.goodbyeEnabled}
                onChange={(val) => updateField({ goodbyeEnabled: val })}
              />
            </div>
          }
        >
          <SettingRow title="Goodbye Channel" description="Channel for leave messages.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={form.goodbyeChannelId}
              onChange={(id) => updateField({ goodbyeChannelId: id })}
            />
          </SettingRow>

          <SettingRow title="Leave Message" description="Supports {user.tag} and {server}." stack>
            <input
              type="text"
              className="fa-input"
              value={form.leaveMessage}
              onChange={(e) => updateField({ leaveMessage: e.target.value })}
            />
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Server Boost Thank-You"
          description="Celebrate members when they boost your Discord server."
          action={
            <SquashToggle
              label="Boost Announcements"
              checked={form.boostEnabled}
              onChange={(val) => updateField({ boostEnabled: val })}
            />
          }
        >
          <SettingRow title="Boost Channel" description="Channel where boost celebrations are posted.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={form.boostChannelId}
              onChange={(id) => updateField({ boostChannelId: id })}
            />
          </SettingRow>

          <SettingRow title="Boost Message" description="Supports {user} and {server}." stack>
            <input
              type="text"
              className="fa-input"
              maxLength={2000}
              value={form.boostMessage}
              onChange={(e) => updateField({ boostMessage: e.target.value })}
            />
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Auto-Join Roles"
          description="Automatically assign safe roles to humans or bots right after they join."
        >
          <SettingRow title="Assignment Delay (seconds)" description="Optional delay before assigning join roles (0–300s).">
            <input
              type="number"
              min={0}
              max={300}
              className="fa-input sapphire-number-input"
              value={form.autoRoleDelay}
              onChange={(e) =>
                updateField({ autoRoleDelay: Math.max(0, Math.min(300, Number(e.target.value) || 0)) })
              }
            />
          </SettingRow>

          <SettingRow title="Human Member Auto-Roles" description="Assigned automatically to new human members." stack>
            <InlinePillPicker
              items={meta.roles || []}
              selectedIds={form.roleIds}
              type="role"
              onlySafeRoles
              maxItems={10}
              placeholder="Search safe roles..."
              emptyText="No member auto-roles"
              onChange={(ids) => updateField({ roleIds: ids })}
            />
          </SettingRow>

          <SettingRow title="Bot Auto-Roles" description="Assigned automatically to newly invited bots." stack>
            <InlinePillPicker
              items={meta.roles || []}
              selectedIds={form.botRoleIds}
              type="role"
              onlySafeRoles
              maxItems={10}
              placeholder="Search bot roles..."
              emptyText="No bot auto-roles"
              onChange={(ids) => updateField({ botRoleIds: ids })}
            />
          </SettingRow>
        </SettingsCard>
      </div>

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        onReset={() => setForm(initialState)}
        onSave={() => saveWelcome(form)}
      />
    </div>
  );
}
