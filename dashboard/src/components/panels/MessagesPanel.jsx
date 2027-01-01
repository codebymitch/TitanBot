import React, { useState } from 'react';
import { BookOpen, Check, Link2, MessageSquare, Plus, Send, Shield, Ticket, Trash2 } from 'lucide-react';
import {
  ChannelSelect,
  ColorPickerField,
  ModuleHeader,
  SegmentedTabs,
  SettingRow,
  SettingsCard,
  SwapContent,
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
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [newChForm, setNewChForm] = useState({ name: '', parentId: '' });
  const [creatingCh, setCreatingCh] = useState(false);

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
      imageUrl: initialRule.imageUrl || '',
      thumbnailUrl: initialRule.thumbnailUrl || '',
      linkButtons: Array.isArray(initialRule.linkButtons) ? initialRule.linkButtons : [],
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
      imageUrl: initialTicket.imageUrl || '',
      thumbnailUrl: initialTicket.thumbnailUrl || '',
      linkButtons: [],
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
      imageUrl: initialGuide.imageUrl || '',
      thumbnailUrl: initialGuide.thumbnailUrl || '',
      linkButtons: Array.isArray(initialGuide.linkButtons) ? initialGuide.linkButtons : [],
      buttonLabel: '',
    },
    custom_embed: {
      channelId: '',
      messageId: '',
      title: '✨ Announcement',
      description: 'Write your custom embed content here. Supports Discord Markdown!',
      footer: `${meta.guild?.name || 'Fallen Angel'}`,
      color: '#2563EB',
      imageUrl: '',
      thumbnailUrl: '',
      linkButtons: [],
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

  async function handleCreateChannel(e) {
    e.preventDefault();
    if (!newChForm.name.trim()) return setErr('Enter a channel name to create.');
    setErr('');
    setCreatingCh(true);
    try {
      const res = await runAction(
        'create-channel',
        {
          name: newChForm.name.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 100),
          type: 'text',
          parentId: newChForm.parentId || null,
        },
        `Created channel #${newChForm.name.trim()}`
      );
      if (res?.result?.id) {
        updateCurrent({ channelId: res.result.id });
      }
      setNewChForm({ name: '', parentId: '' });
      setShowNewChannel(false);
      await reloadBundle?.();
    } finally {
      setCreatingCh(false);
    }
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
    const cleanLinks = (current.linkButtons || [])
      .filter((b) => b.label?.trim() && /^https?:\/\//i.test(b.url?.trim() || ''))
      .slice(0, 5)
      .map((b) => ({ label: b.label.trim(), url: b.url.trim() }));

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
        imageUrl: current.imageUrl?.trim() || null,
        thumbnailUrl: current.thumbnailUrl?.trim() || null,
        linkButtons: cleanLinks,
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
        description="Create and edit your Server Rules, Ticket panel, Info guides, and custom Discord embeds in any channel."
        helpText="Pick any existing server channel or create a brand-new channel, add images/thumbnails or link buttons, and publish live."
      />

      <SegmentedTabs
        activeTab={templateKey}
        onChange={(next) => {
          setErr('');
          setTemplateKey(next);
        }}
        tabs={TEMPLATE_TYPES}
      />

      <div className="fa-stack">
        <SettingsCard
          title={TEMPLATE_TYPES.find((t) => t.key === templateKey)?.label || 'Embed Editor'}
          description="Pick any server channel (user-made or bot-made), style your embed, and preview it before posting."
        >
          <SettingRow
            title="Target Channel"
            description="Text channel where the embed will be published, or create a new channel inline."
            stack={showNewChannel}
          >
            <div className="sapphire-inline-controls" style={{ width: showNewChannel ? '100%' : 'auto' }}>
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={current.channelId}
                onChange={(id) => {
                  updateCurrent({ channelId: id || '' });
                  setErr('');
                }}
              />
              <button
                type="button"
                className="sapphire-ghost-btn"
                onClick={() => setShowNewChannel((v) => !v)}
              >
                <Plus size={14} strokeWidth={2} /> {showNewChannel ? 'Cancel' : 'New Channel'}
              </button>
            </div>
            {showNewChannel && (
              <form onSubmit={handleCreateChannel} className="sapphire-inline-create-box">
                <input
                  type="text"
                  className="fa-input sapphire-compact-input"
                  placeholder="new-channel-name"
                  maxLength={100}
                  value={newChForm.name}
                  onChange={(e) => setNewChForm((f) => ({ ...f, name: e.target.value }))}
                />
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="category"
                  value={newChForm.parentId}
                  placeholder="No category"
                  onChange={(id) => setNewChForm((f) => ({ ...f, parentId: id || '' }))}
                />
                <button type="submit" className="sapphire-blue-btn sapphire-3d-btn" disabled={creatingCh}>
                  {creatingCh ? 'Creating...' : 'Create Channel'}
                </button>
              </form>
            )}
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
              <ColorPickerField
                label="Embed accent color"
                value={current.color}
                onChange={(hex) => updateCurrent({ color: hex })}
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
            title="Images & Banners"
            description="Optional banner image URL and corner thumbnail URL (https://...)."
          >
            <div className="sapphire-inline-controls">
              <input
                type="url"
                className="fa-input sapphire-compact-input"
                placeholder="Banner image URL"
                maxLength={500}
                value={current.imageUrl || ''}
                onChange={(e) => updateCurrent({ imageUrl: e.target.value })}
              />
              <input
                type="url"
                className="fa-input sapphire-compact-input"
                placeholder="Thumbnail URL"
                maxLength={500}
                value={current.thumbnailUrl || ''}
                onChange={(e) => updateCurrent({ thumbnailUrl: e.target.value })}
              />
            </div>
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

          {templateKey !== 'ticket' && (
            <SettingRow
              title="Link Buttons"
              description="Attach up to 5 clickable URL buttons under your embed."
              stack
            >
              <div className="fa-stack" style={{ width: '100%', gap: 10 }}>
                {(current.linkButtons || []).map((btn, idx) => (
                  <div key={idx} className="sapphire-inline-controls">
                    <input
                      type="text"
                      className="fa-input sapphire-compact-input"
                      placeholder="Button label"
                      maxLength={80}
                      value={btn.label || ''}
                      onChange={(e) => {
                        const next = [...(current.linkButtons || [])];
                        next[idx] = { ...next[idx], label: e.target.value };
                        updateCurrent({ linkButtons: next });
                      }}
                    />
                    <input
                      type="url"
                      className="fa-input"
                      style={{ flex: 1, minWidth: 220 }}
                      placeholder="https://example.com"
                      maxLength={500}
                      value={btn.url || ''}
                      onChange={(e) => {
                        const next = [...(current.linkButtons || [])];
                        next[idx] = { ...next[idx], url: e.target.value };
                        updateCurrent({ linkButtons: next });
                      }}
                    />
                    <button
                      type="button"
                      className="fa-pill-btn danger"
                      onClick={() => {
                        const next = (current.linkButtons || []).filter((_, i) => i !== idx);
                        updateCurrent({ linkButtons: next });
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
                {(current.linkButtons || []).length < 5 && (
                  <div>
                    <button
                      type="button"
                      className="sapphire-ghost-btn"
                      onClick={() =>
                        updateCurrent({
                          linkButtons: [...(current.linkButtons || []), { label: '', url: 'https://' }],
                        })
                      }
                    >
                      <Link2 size={14} /> Add Link Button
                    </button>
                  </div>
                )}
              </div>
            </SettingRow>
          )}

          <SettingRow title="Live Discord Preview" description="Preview how your embed will look inside Discord." stack>
            <div className="fa-discord-preview" style={{ width: '100%' }}>
              <div className="fa-discord-bar" style={{ background: current.color || '#2563EB' }} />
              <div className="fa-discord-body">
                <strong>{current.title || 'Embed Title'}</strong>
                <p>{current.description || 'Embed description preview...'}</p>
                {current.imageUrl && (
                  <img
                    src={current.imageUrl}
                    alt=""
                    style={{ maxWidth: '100%', maxHeight: 160, borderRadius: 6, marginTop: 8, objectFit: 'cover' }}
                  />
                )}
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
                {templateKey !== 'ticket' && (current.linkButtons || []).some((b) => b.label?.trim()) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                    {(current.linkButtons || [])
                      .filter((b) => b.label?.trim())
                      .map((b, i) => (
                        <span
                          key={i}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            background: '#2b2d31',
                            color: '#fff',
                            padding: '6px 12px',
                            borderRadius: 4,
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          <Link2 size={12} /> {b.label}
                        </span>
                      ))}
                  </div>
                )}
              </div>
            </div>

            {err && <p className="fa-field-error fa-shake-error" style={{ marginTop: 12 }}>{err}</p>}

            <div className="fa-row-actions" style={{ marginTop: 14 }}>
              <button type="button" className="sapphire-blue-btn sapphire-3d-btn" onClick={() => saveTemplate(true)}>
                <SwapContent swapKey={savedFlash ? 'saved' : 'send'}>
                  {savedFlash ? <Check size={14} /> : <Send size={14} />}
                </SwapContent>
                <span>{current.messageId ? 'Save & Update Live Embed' : 'Save & Post to Discord'}</span>
              </button>
              <button type="button" className="sapphire-ghost-btn" onClick={() => saveTemplate(false)}>
                Save Draft Only
              </button>
              {(templateKey === 'rules' || templateKey === 'ticket') && (
                <button
                  type="button"
                  className="sapphire-ghost-btn"
                  onClick={async () => {
                    if (!current.channelId) {
                      setErr('Select a target text channel to send a test preview.');
                      return;
                    }
                    setErr('');
                    if (templateKey === 'ticket') {
                      await runAction(
                        'test-ticket',
                        {
                          channelId: current.channelId,
                          panelTitle: current.title,
                          panelMessage: current.description,
                          buttonLabel: current.buttonLabel || 'Create Ticket',
                        },
                        'Ticket preview sent to Discord'
                      );
                    } else {
                      await runAction(
                        'test-rules',
                        {
                          channelId: current.channelId,
                          title: current.title,
                          description: current.description,
                          color: current.color,
                          footer: current.footer,
                        },
                        'Rules test preview sent to Discord'
                      );
                    }
                  }}
                >
                  <Send size={13} /> Send Test Preview
                </button>
              )}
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
