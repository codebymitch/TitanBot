import React, { useState } from 'react';
import { BookOpen, Check, MessageSquare, Send, Shield, Ticket } from 'lucide-react';
import { ChannelSelect } from '../UiPrimitives';

const TEMPLATE_TYPES = [
  { key: 'rules', label: 'Server Rules', icon: Shield },
  { key: 'ticket', label: 'Ticket Panel', icon: Ticket },
  { key: 'info_guide', label: 'Info Guide', icon: BookOpen },
  { key: 'custom_embed', label: 'Custom Embed', icon: MessageSquare },
];

export default function MessagesPanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const channelLocks = bundle?.channelLocks || {};
  const templates = guildConfig.templates || {};

  const [templateKey, setTemplateKey] = useState('rules');
  const [savedFlash, setSavedFlash] = useState(false);

  const initialRule = templates.rulesEmbeds?.[0] || {};
  const initialTicket = templates.ticketPanel || {};
  const initialGuide = templates.infoGuides?.[0] || {};

  const [drafts, setDrafts] = useState({
    rules: {
      channelId: initialRule.channelId || channelLocks.rulesChannelId || '',
      messageId: initialRule.messageId || channelLocks.rulesMessageId || '',
      title: initialRule.title || '📜 Server Rules & Guidelines',
      description:
        initialRule.description ||
        '1. Treat every member with respect.\n2. No spam, self-promotion, or NSFW content.\n3. Follow Discord Terms of Service and staff instructions.',
      footer: initialRule.footer || `${meta.guild?.name || 'Server'} • Official Rules`,
      color: initialRule.color || '#2563EB',
      buttonLabel: '',
    },
    ticket: {
      channelId: guildConfig.ticketPanelChannelId || channelLocks.ticketChannelId || '',
      messageId: guildConfig.ticketPanelMessageId || channelLocks.ticketPanelMessageId || '',
      title: initialTicket.title || '🎫 Support Tickets',
      description:
        initialTicket.description ||
        guildConfig.ticketPanelMessage ||
        'Need help from staff? Click the button below to open a private support ticket.',
      footer: initialTicket.footer || 'Fallen Angel Support',
      color: '#2563EB',
      buttonLabel: initialTicket.buttonLabel || guildConfig.ticketButtonLabel || 'Create Ticket',
    },
    info_guide: {
      channelId: initialGuide.channelId || channelLocks.activityInfoChannelId || '',
      messageId: initialGuide.messageId || '',
      title: initialGuide.title || '📘 Server Guide & Commands',
      description:
        initialGuide.description ||
        'Welcome! Use `/help` to browse commands, `/rank` to check XP levels, and `/daily` to claim coins.',
      footer: initialGuide.footer || 'Fallen Angel Guide',
      color: initialGuide.color || '#F5C418',
      buttonLabel: '',
    },
    custom_embed: {
      channelId: '',
      messageId: '',
      title: '✨ Announcement',
      description: 'Write your custom embed content here. Supports Discord Markdown!',
      footer: `${meta.guild?.name || 'Fallen Angel'}`,
      color: '#2563EB',
      buttonLabel: '',
    },
  });

  const [err, setErr] = useState('');
  const current = drafts[templateKey];

  function updateCurrent(patch) {
    setDrafts((prev) => ({
      ...prev,
      [templateKey]: { ...prev[templateKey], ...patch },
    }));
  }

  async function saveTemplate(publishNow = true) {
    if (!current.title.trim() || !current.description.trim()) {
      setErr('Title and description are required.');
      return;
    }
    if (publishNow && !current.channelId) {
      setErr('Select a target text channel to post or update this embed in Discord.');
      return;
    }
    setErr('');

    const res = await runAction(
      'save-message-template',
      {
        templateKey,
        channelId: current.channelId || null,
        messageId: current.messageId || null,
        title: current.title.trim(),
        description: current.description.trim(),
        footer: current.footer?.trim() || '',
        color: current.color || '#2563EB',
        buttonLabel: current.buttonLabel?.trim() || undefined,
        publishNow,
      },
      publishNow ? 'Embed published & template saved!' : 'Template saved to database!'
    );

    if (res?.result?.messageId) {
      updateCurrent({ messageId: res.result.messageId });
    }
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
    reloadBundle?.();
  }

  const savedEmbedsList = [
    ...(templates.rulesEmbeds || []).map((e) => ({ ...e, kind: 'Rules' })),
    ...(templates.infoGuides || []).map((e) => ({ ...e, kind: 'Info Guide' })),
    ...(templates.customEmbeds || []).map((e) => ({ ...e, kind: 'Custom Embed' })),
  ];

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">MESSAGES &amp; AUTO-PANELS</div>
        <h2>Custom messages &amp; <em>live embeds.</em></h2>
        <p>
          Create and edit your Server Rules, Ticket panel, Info guides, and custom embeds. Saving publishes or updates
          them directly inside Discord via REST API.
        </p>
      </div>

      <div className="fa-subtabs">
        {TEMPLATE_TYPES.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              className={templateKey === t.key ? 'active' : ''}
              onClick={() => {
                setErr('');
                setTemplateKey(t.key);
              }}
            >
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      <div className="fa-split-grid">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">TEMPLATE EDITOR</div>
              <h3>{TEMPLATE_TYPES.find((t) => t.key === templateKey)?.label}</h3>
            </div>
          </div>

          <div className="fa-form-grid">
            <div className="fa-field">
              <label>Target Channel</label>
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={current.channelId}
                onChange={(id) => updateCurrent({ channelId: id || '' })}
              />
            </div>

            <div className="fa-field">
              <label>Embed Accent Color</label>
              <input
                type="color"
                className="fa-input"
                value={current.color}
                onChange={(e) => updateCurrent({ color: e.target.value })}
              />
            </div>

            <div className="fa-field full">
              <label>Embed Title</label>
              <input
                type="text"
                className="fa-input"
                maxLength={256}
                value={current.title}
                onChange={(e) => updateCurrent({ title: e.target.value })}
              />
            </div>

            <div className="fa-field full">
              <label>Embed Description (Discord Markdown supported)</label>
              <textarea
                className="fa-textarea"
                rows={6}
                maxLength={4000}
                value={current.description}
                onChange={(e) => updateCurrent({ description: e.target.value })}
              />
            </div>

            <div className="fa-field">
              <label>Footer Text</label>
              <input
                type="text"
                className="fa-input"
                maxLength={500}
                value={current.footer}
                onChange={(e) => updateCurrent({ footer: e.target.value })}
              />
            </div>

            {templateKey === 'ticket' ? (
              <div className="fa-field">
                <label>Ticket Button Label</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={80}
                  value={current.buttonLabel}
                  onChange={(e) => updateCurrent({ buttonLabel: e.target.value })}
                />
              </div>
            ) : (
              <div className="fa-field">
                <label>Existing Message ID (optional — edits in place)</label>
                <input
                  type="text"
                  className="fa-input"
                  placeholder="Leave blank to post new message"
                  value={current.messageId || ''}
                  onChange={(e) => updateCurrent({ messageId: e.target.value })}
                />
              </div>
            )}

            {err && <p className="fa-field-error full">{err}</p>}

            <div className="full fa-row-actions">
              <button type="button" className="sapphire-blue-btn" onClick={() => saveTemplate(true)}>
                {savedFlash ? <Check size={14} /> : <Send size={14} />}
                <span>{current.messageId ? 'Save & Update Live Embed' : 'Save & Post to Discord'}</span>
              </button>
              <button type="button" className="fa-pill-btn" onClick={() => saveTemplate(false)}>
                Save Draft Only
              </button>
            </div>
          </div>
        </section>

        <div className="fa-stack">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">LIVE DISCORD PREVIEW</div>
                <h3>Embed Preview</h3>
              </div>
            </div>
            <div className="fa-discord-preview">
              <div className="fa-discord-bar" style={{ background: current.color || '#2563EB' }} />
              <div className="fa-discord-body">
                <strong>{current.title || 'Embed Title'}</strong>
                <p>{current.description || 'Embed description preview...'}</p>
                {current.footer && <small>{current.footer}</small>}
                {templateKey === 'ticket' && (
                  <div style={{ marginTop: 10 }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        background: '#5865F2',
                        color: '#fff',
                        padding: '6px 12px',
                        borderRadius: 4,
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      📩 {current.buttonLabel || 'Create Ticket'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">SAVED TEMPLATES</div>
                <h3>Recent Templates ({savedEmbedsList.length})</h3>
              </div>
            </div>
            {savedEmbedsList.length === 0 ? (
              <p className="fa-muted" style={{ fontSize: 13 }}>
                No custom templates saved yet. Publish your first embed on the left.
              </p>
            ) : (
              <div className="fa-list">
                {savedEmbedsList.slice(0, 8).map((item, idx) => (
                  <div key={`${item.kind}-${idx}`} className="fa-list-row">
                    <div>
                      <strong>{item.title}</strong>{' '}
                      <span className="fa-badge gold">{item.kind}</span>
                      <div className="fa-muted" style={{ fontSize: 12 }}>
                        {item.channelId ? `Channel ${item.channelId}` : 'Draft'}
                        {item.messageId ? ` · Msg ${item.messageId}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
