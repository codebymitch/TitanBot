import React, { useState } from 'react';
import { BookOpen, Check, MessageSquare, Send, Shield, Ticket } from 'lucide-react';
import {
  ChannelSelect,
  ModuleHeader,
  SettingRow,
  SettingsCard,
} from '../UiPrimitives';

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

    const ch = (meta.channels || []).find((c) => c.id === current.channelId);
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
      publishNow
        ? ch
          ? `Embed published to #${ch.name}`
          : 'Embed published to Discord'
        : 'Message template saved'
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
      <ModuleHeader
        icon={MessageSquare}
        title="Messages"
        description="Create and edit your Server Rules, Ticket panel, Info guides, and custom Discord embeds."
        helpText="Saving with a target channel posts a new embed or edits the existing message ID in place."
      />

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

      <div className="fa-stack">
        <SettingsCard
          title={TEMPLATE_TYPES.find((t) => t.key === templateKey)?.label || 'Embed Editor'}
          description="Pick a channel, style your embed, and preview it before posting."
        >
          <SettingRow title="Target Channel" description="Text channel where the embed will be published.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={current.channelId}
              onChange={(id) => {
                updateCurrent({ channelId: id || '' });
                setErr('');
              }}
            />
          </SettingRow>

          <SettingRow title="Embed Title & Accent Color" description="Main headline and left border color.">
            <div className="sapphire-inline-controls">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                maxLength={256}
                value={current.title}
                onChange={(e) => updateCurrent({ title: e.target.value })}
              />
              <input
                type="color"
                className="fa-color"
                value={current.color}
                onChange={(e) => updateCurrent({ color: e.target.value })}
              />
            </div>
          </SettingRow>

          <SettingRow title="Embed Body" description="Supports Discord Markdown (bold, links, lists, mentions)." stack>
            <textarea
              className="fa-textarea"
              rows={5}
              maxLength={4000}
              value={current.description}
              onChange={(e) => updateCurrent({ description: e.target.value })}
            />
          </SettingRow>

          <SettingRow
            title={templateKey === 'ticket' ? 'Footer & Button Label' : 'Footer & Existing Message ID'}
            description={
              templateKey === 'ticket'
                ? 'Footer line and interactive ticket button label.'
                : 'Optional footer line and message ID to edit an already posted embed in place.'
            }
          >
            <div className="sapphire-inline-controls">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                maxLength={500}
                placeholder="Footer text"
                value={current.footer}
                onChange={(e) => updateCurrent({ footer: e.target.value })}
              />
              {templateKey === 'ticket' ? (
                <input
                  type="text"
                  className="fa-input sapphire-compact-input"
                  style={{ width: 160 }}
                  maxLength={80}
                  value={current.buttonLabel}
                  onChange={(e) => updateCurrent({ buttonLabel: e.target.value })}
                />
              ) : (
                <input
                  type="text"
                  className="fa-input sapphire-compact-input"
                  placeholder="Optional Message ID"
                  value={current.messageId || ''}
                  onChange={(e) => updateCurrent({ messageId: e.target.value })}
                />
              )}
            </div>
          </SettingRow>

          <SettingRow title="Live Discord Preview" description="Preview how your embed will look inside Discord." stack>
            <div className="fa-discord-preview" style={{ width: '100%' }}>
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

            {err && <p className="fa-field-error fa-shake-error" style={{ marginTop: 12 }}>{err}</p>}

            <div className="fa-row-actions" style={{ marginTop: 14 }}>
              <button type="button" className="sapphire-blue-btn sapphire-3d-btn" onClick={() => saveTemplate(true)}>
                {savedFlash ? <Check size={14} /> : <Send size={14} />}
                <span>{current.messageId ? 'Save & Update Live Embed' : 'Save & Post to Discord'}</span>
              </button>
              <button type="button" className="sapphire-ghost-btn" onClick={() => saveTemplate(false)}>
                Save Draft Only
              </button>
            </div>
          </SettingRow>
        </SettingsCard>

        <SettingsCard title={`Saved Templates (${savedEmbedsList.length})`} description="Recently saved rules, info guides, and custom embeds.">
          <div style={{ padding: '20px 24px' }}>
            {savedEmbedsList.length === 0 ? (
              <p className="fa-muted" style={{ fontSize: 14 }}>
                No custom templates saved yet. Publish your first embed above.
              </p>
            ) : (
              <div className="fa-list">
                {savedEmbedsList.slice(0, 8).map((item, idx) => (
                  <div key={`${item.kind}-${idx}`} className="fa-list-row">
                    <div>
                      <strong>{item.title}</strong>{' '}
                      <span className="fa-badge gold">{item.kind}</span>
                      <div className="fa-muted" style={{ fontSize: 12.5 }}>
                        {item.channelId ? `Channel ${item.channelId}` : 'Draft'}
                        {item.messageId ? ` · Msg ${item.messageId}` : ''}
                      </div>
                    </div>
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
