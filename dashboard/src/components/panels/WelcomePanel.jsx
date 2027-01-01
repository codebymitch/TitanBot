import React, { useMemo, useState } from 'react';
import { Send, Sparkles, UserCheck } from 'lucide-react';
import OneClickSetupBanner from '../OneClickSetupBanner';
import { DEFAULT_WELCOME_TEMPLATE } from '../../utils/botDefaults';
import {
  BOT_DEFAULT_TEMPLATES,
  LEGACY_STUB_STRINGS,
  coalesceBotField,
} from '../../config/botDefaultTemplates';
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
      welcomeMessage: coalesceBotField(
        initial.welcomeMessage,
        LEGACY_STUB_STRINGS.welcomeMessage,
        BOT_DEFAULT_TEMPLATES.welcome.welcomeContent
      ),
      welcomePing: Boolean(initial.welcomePing),
      welcomeImage: initial.welcomeImage || '',
      welcomeEmbed: {
        title: coalesceBotField(
          initial.welcomeEmbed?.title,
          LEGACY_STUB_STRINGS.welcomeTitle,
          BOT_DEFAULT_TEMPLATES.welcome.welcomeTitle
        ),
        color: coalesceBotField(
          initial.welcomeEmbed?.color,
          LEGACY_STUB_STRINGS.welcomeColor,
          BOT_DEFAULT_TEMPLATES.welcome.welcomeAccent
        ),
        footer: coalesceBotField(
          initial.welcomeEmbed?.footer,
          LEGACY_STUB_STRINGS.welcomeFooter,
          BOT_DEFAULT_TEMPLATES.welcome.welcomeFooter
        ),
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
      boostMessage: coalesceBotField(
        initial.boostMessage || bundle?.guildConfig?.templates?.boostMessage,
        LEGACY_STUB_STRINGS.boostMessage,
        BOT_DEFAULT_TEMPLATES.welcome.boostMessage
      ),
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

  const serverLabel = meta.guild?.name || 'Your Server';
  const memberNum = String(meta.guild?.memberCount || 128);
  const previewText = (form.welcomeMessage || '')
    .replace(/\{user\}/g, '@Member')
    .replace(/\{username\}/g, 'Member')
    .replace(/\{server\}/g, serverLabel)
    .replace(/\{memberCount\}/g, memberNum);

  const previewTitle = (form.welcomeEmbed.title || BOT_DEFAULT_TEMPLATES.welcome.welcomeTitle)
    .replace(/\{username\}/g, 'Member')
    .replace(/\{user\}/g, 'Member')
    .replace(/\{server\}/g, serverLabel);

  const previewSubtitle = BOT_DEFAULT_TEMPLATES.welcome.welcomeSubtitle
    .replace(/\{server\}/g, serverLabel)
    .replace(/\{memberCount\}/g, memberNum);

  const previewBoost = (form.boostMessage || BOT_DEFAULT_TEMPLATES.welcome.boostMessage)
    .replace(/\{user\}/g, '@Member')
    .replace(/\{username\}/g, 'Member')
    .replace(/\{server\}/g, serverLabel);

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={UserCheck}
        title="Welcome & Boosts"
        description="Customize welcome greetings (#👋・welcome), boost thank-yous (#🚀・boosts), goodbye messages, and auto-join roles."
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
          title="Welcome Greeting (#👋・welcome)"
          description="Send Fallen Angel's dark graphic welcome card + greeting when a new member joins."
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
          <SettingRow title="Welcome Channel" description="Text channel (#👋・welcome) where welcome cards are posted.">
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

          <SettingRow title="Card Title & Accent Color" description="Graphic card headline and primary accent (#FF2E93 + #38BDF8).">
            <div className="sapphire-inline-controls">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                maxLength={256}
                value={form.welcomeEmbed.title}
                onChange={(e) => updateField({ welcomeEmbed: { ...form.welcomeEmbed, title: e.target.value } })}
              />
              <ColorPickerField
                label="Welcome accent color"
                value={form.welcomeEmbed.color}
                onChange={(hex) => updateField({ welcomeEmbed: { ...form.welcomeEmbed, color: hex } })}
              />
            </div>
          </SettingRow>

          <SettingRow title="Banner Image URL" description="Optional custom banner image URL overriding Fallen Angel's generated dark card.">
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
              <div className="fa-discord-embed" style={{ width: '100%' }}>
                <strong><Sparkles size={13} style={{ marginRight: 6, verticalAlign: 'middle' }} />{previewTitle}</strong>
                <p>{previewText}</p>
                {form.welcomeImage ? (
                  <img src={form.welcomeImage} alt="Welcome banner" className="fa-discord-img" />
                ) : (
                  <div
                    className="fa-welcome-card-graphic"
                    style={{
                      borderColor: `${form.welcomeEmbed.color || '#FF2E93'}55`,
                    }}
                  >
                    <div
                      className="fa-welcome-card-rail"
                      style={{
                        background: `linear-gradient(180deg, ${form.welcomeEmbed.color || '#FF2E93'}, ${BOT_DEFAULT_TEMPLATES.welcome.welcomeSecondaryAccent})`,
                      }}
                    />
                    <div
                      className="fa-welcome-card-avatar"
                      style={{
                        borderColor: form.welcomeEmbed.color || '#FF2E93',
                        boxShadow: `0 0 0 2px ${BOT_DEFAULT_TEMPLATES.welcome.welcomeSecondaryAccent}44`,
                      }}
                    >
                      M
                    </div>
                    <div className="fa-welcome-card-copy">
                      <span className="fa-welcome-card-tag" style={{ color: BOT_DEFAULT_TEMPLATES.welcome.welcomeSecondaryAccent }}>
                        NEW ARRIVAL
                      </span>
                      <strong>{previewTitle}</strong>
                      <span>{previewSubtitle}</span>
                    </div>
                  </div>
                )}
                <footer>{form.welcomeEmbed.footer.replace(/\{server\}/g, serverLabel)}</footer>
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
          title="Server Boost Thank-You (#🚀・boosts)"
          description="Celebrate members when they boost your Discord server (clean text & embed, no image)."
          action={
            <SquashToggle
              label="Boost Announcements"
              checked={form.boostEnabled}
              onChange={(val) => updateField({ boostEnabled: val })}
            />
          }
        >
          <SettingRow title="Boost Channel" description="Channel (#🚀・boosts) where boost celebrations are posted.">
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
            <div className="fa-discord-preview" style={{ borderLeftColor: '#FF2E93', marginTop: 12, width: '100%' }}>
              <div className="fa-discord-embed">
                <strong>🚀 Server Boost</strong>
                <p>{previewBoost}</p>
              </div>
            </div>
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
