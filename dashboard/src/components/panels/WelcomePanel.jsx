import React, { useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { ChannelSelect, MultiEntityPicker, ToggleSwitch } from '../UiPrimitives';

export default function WelcomePanel({ bundle, runAction }) {
  const meta = bundle?.metadata || {};
  const initial = bundle?.welcomeConfig || {};
  const [form, setForm] = useState({
    enabled: Boolean(initial.enabled),
    channelId: initial.channelId || null,
    welcomeMessage: initial.welcomeMessage || 'Welcome {user} to {server}!',
    welcomePing: Boolean(initial.welcomePing),
    welcomeImage: initial.welcomeImage || '',
    welcomeEmbed: {
      title: initial.welcomeEmbed?.title || '🎉 Welcome!',
      color: initial.welcomeEmbed?.color || '#57F287',
      footer: initial.welcomeEmbed?.footer || 'Welcome to {server}!',
      thumbnail: initial.welcomeEmbed?.thumbnail !== false,
    },
    goodbyeEnabled: Boolean(initial.goodbyeEnabled),
    goodbyeChannelId: initial.goodbyeChannelId || null,
    leaveMessage: initial.leaveMessage || '{user.tag} has left the server.',
    goodbyePing: Boolean(initial.goodbyePing),
    leaveEmbed: {
      title: initial.leaveEmbed?.title || '👋 Goodbye',
      color: initial.leaveEmbed?.color || '#ED4245',
      footer: initial.leaveEmbed?.footer || 'Goodbye from {server}!',
      thumbnail: initial.leaveEmbed?.thumbnail !== false,
    },
    boostEnabled: Boolean(initial.boostEnabled),
    boostChannelId: initial.boostChannelId || bundle?.guildConfig?.templates?.boostChannelId || null,
    boostMessage:
      initial.boostMessage ||
      bundle?.guildConfig?.templates?.boostMessage ||
      '💎 Thank you {user} for boosting **{server}**!',
    roleIds: initial.roleIds || [],
    botRoleIds: initial.botRoleIds || [],
    autoRoleDelay: initial.autoRoleDelay || 0,
  });

  async function saveWelcome(nextState = form) {
    await runAction('update-welcome', {
      ...nextState,
      welcomeImage: nextState.welcomeImage || null,
    }, 'Welcome & Auto-Role settings saved');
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
      <div className="module-title">
        <div className="eyebrow">WELCOME, LEAVE &amp; AUTO-ROLES</div>
        <h2>Greet members <em>with intent.</em></h2>
        <p>Design welcome/goodbye embeds, assign member &amp; bot auto-roles, and fire a live test into Discord.</p>
      </div>

      <div className="fa-split-grid">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">JOIN EMBED BUILDER</div>
              <h3>Welcome Message</h3>
            </div>
            <ToggleSwitch
              label="Welcome Enabled"
              checked={form.enabled}
              onChange={(val) => {
                const next = { ...form, enabled: val };
                setForm(next);
                saveWelcome(next);
              }}
            />
          </div>

          <div className="fa-form-grid">
            <div className="fa-field">
              <label>Welcome Channel</label>
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={form.channelId}
                onChange={(id) => updateField({ channelId: id })}
              />
            </div>
            <div className="fa-field">
              <label>Embed Accent Color</label>
              <input
                type="color"
                className="fa-color"
                value={form.welcomeEmbed.color}
                onChange={(e) => updateField({ welcomeEmbed: { ...form.welcomeEmbed, color: e.target.value } })}
              />
            </div>
            <div className="fa-field full">
              <label>Embed Title</label>
              <input
                type="text"
                className="fa-input"
                maxLength={256}
                value={form.welcomeEmbed.title}
                onChange={(e) => updateField({ welcomeEmbed: { ...form.welcomeEmbed, title: e.target.value } })}
              />
            </div>
            <div className="fa-field full">
              <label>Message Body (Variables: {'{user}'}, {'{username}'}, {'{server}'}, {'{memberCount}'})</label>
              <textarea
                className="fa-textarea"
                rows={3}
                maxLength={2000}
                value={form.welcomeMessage}
                onChange={(e) => updateField({ welcomeMessage: e.target.value })}
              />
            </div>
            <div className="fa-field full">
              <label>Banner Image URL (optional)</label>
              <input
                type="url"
                className="fa-input"
                placeholder="https://..."
                value={form.welcomeImage}
                onChange={(e) => updateField({ welcomeImage: e.target.value })}
              />
            </div>
            <div className="fa-field">
              <label>Ping Member Above Embed</label>
              <ToggleSwitch
                label="Ping on welcome"
                checked={form.welcomePing}
                onChange={(val) => updateField({ welcomePing: val })}
              />
            </div>
          </div>

          <div className="fa-row-actions" style={{ marginTop: 18 }}>
            <button type="button" className="blue-button" onClick={() => saveWelcome(form)}>
              Save Welcome &amp; Leave
            </button>
            <button
              type="button"
              className="fa-pill-btn"
              onClick={async () => {
                await saveWelcome(form);
                await runAction('test-welcome', { channelId: form.channelId }, 'Sent live Test Welcome embed to Discord!');
              }}
            >
              <Send size={13} /> Send Test Welcome
            </button>
          </div>
        </section>

        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">LIVE DISCORD PREVIEW</div>
              <h3>Embed Preview</h3>
            </div>
            <Sparkles size={16} />
          </div>
          <div className="fa-discord-preview" style={{ borderLeftColor: form.welcomeEmbed.color }}>
            {form.welcomePing && <div className="fa-discord-ping">@Member</div>}
            <div className="fa-discord-embed">
              <strong>{form.welcomeEmbed.title}</strong>
              <p>{previewText}</p>
              <div className="fa-discord-fields">
                <div><small>User</small><span>Member#0000</span></div>
                <div><small>Member Count</small><span>{meta.guild?.memberCount || 128}</span></div>
              </div>
              {form.welcomeImage && <img src={form.welcomeImage} alt="Welcome banner" className="fa-discord-img" />}
              <footer>{form.welcomeEmbed.footer.replace(/\{server\}/g, meta.guild?.name || 'Your Server')}</footer>
            </div>
          </div>

          <div style={{ marginTop: 22 }}>
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">LEAVE SYSTEM</div>
                <h3>Goodbye Message</h3>
              </div>
              <ToggleSwitch
                label="Goodbye Enabled"
                checked={form.goodbyeEnabled}
                onChange={(val) => updateField({ goodbyeEnabled: val })}
              />
            </div>
            <div className="fa-form-grid">
              <div className="fa-field">
                <label>Goodbye Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={form.goodbyeChannelId}
                  onChange={(id) => updateField({ goodbyeChannelId: id })}
                />
              </div>
              <div className="fa-field full">
                <label>Leave Message</label>
                <input
                  type="text"
                  className="fa-input"
                  value={form.leaveMessage}
                  onChange={(e) => updateField({ leaveMessage: e.target.value })}
                />
              </div>
              <div className="full">
                <button
                  type="button"
                  className="fa-pill-btn"
                  onClick={async () => {
                    await saveWelcome(form);
                    await runAction('test-goodbye', { channelId: form.goodbyeChannelId }, 'Sent Test Goodbye embed to Discord');
                  }}
                >
                  <Send size={13} /> Send Test Goodbye
                </button>
              </div>
            </div>
          </div>
          <div style={{ marginTop: 22 }}>
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">SERVER BOOSTS</div>
                <h3>Boost Thank-You Template</h3>
              </div>
              <ToggleSwitch
                label="Boost Announcements"
                checked={form.boostEnabled}
                onChange={(val) => updateField({ boostEnabled: val })}
              />
            </div>
            <div className="fa-form-grid">
              <div className="fa-field">
                <label>Boost Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={form.boostChannelId}
                  onChange={(id) => updateField({ boostChannelId: id })}
                />
              </div>
              <div className="fa-field full">
                <label>Boost Message ({'{user}'}, {'{server}'})</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={2000}
                  value={form.boostMessage}
                  onChange={(e) => updateField({ boostMessage: e.target.value })}
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="fa-card" style={{ marginTop: 22 }}>
        <div className="fa-card-head">
          <div>
            <div className="eyebrow">JOIN ROLE ASSIGNMENT</div>
            <h3>Member &amp; Bot Auto-Roles</h3>
          </div>
          <div className="fa-inline-group">
            <label style={{ fontSize: 11, color: '#8b93a1' }}>Delay (sec)</label>
            <input
              type="number"
              min={0}
              max={300}
              className="fa-input small"
              style={{ width: 90 }}
              value={form.autoRoleDelay}
              onChange={(e) => updateField({ autoRoleDelay: Math.max(0, Math.min(300, Number(e.target.value) || 0)) })}
            />
          </div>
        </div>
        <div className="fa-form-grid">
          <div className="fa-field">
            <label>Human Member Auto-Roles (hierarchy-safe)</label>
            <MultiEntityPicker
              items={meta.roles || []}
              selectedIds={form.roleIds}
              type="role"
              onlySafeRoles
              maxItems={10}
              placeholder="Search safe roles..."
              onChange={(ids) => updateField({ roleIds: ids })}
            />
          </div>
          <div className="fa-field">
            <label>Bot Auto-Roles</label>
            <MultiEntityPicker
              items={meta.roles || []}
              selectedIds={form.botRoleIds}
              type="role"
              onlySafeRoles
              maxItems={10}
              placeholder="Search bot roles..."
              onChange={(ids) => updateField({ botRoleIds: ids })}
            />
          </div>
          <div className="full">
            <button type="button" className="blue-button" onClick={() => saveWelcome(form)}>
              Save Auto-Roles
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
