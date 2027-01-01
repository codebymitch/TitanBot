import React, { useState } from 'react';
import { BookOpen, Check, Link2, MessageSquare, Plus, Send, Shield, Ticket, Trash2 } from 'lucide-react';
import OneClickSetupBanner from '../OneClickSetupBanner';
import {
  DEFAULT_INFO_GUIDE,
  DEFAULT_RULES_EMBEDS,
  DEFAULT_TICKET_PANEL,
} from '../../utils/botDefaults';
import {
  BOT_DEFAULT_TEMPLATES,
  LEGACY_STUB_STRINGS,
  coalesceBotField,
} from '../../config/botDefaultTemplates';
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
  { key: 'rules', label: 'Server Rules (4 Embeds)', icon: Shield },
  { key: 'ticket', label: 'Ticket Panel', icon: Ticket },
  { key: 'info_guide', label: 'Info Guide', icon: BookOpen },
  { key: 'custom_embed', label: 'Custom Embed', icon: MessageSquare },
];

function buildInitialRulesList(savedRules) {
  if (Array.isArray(savedRules) && savedRules.length > 0) {
    const firstTitle = String(savedRules[0]?.title || '').trim();
    const isSingleLegacyStub = savedRules.length === 1 && LEGACY_STUB_STRINGS.rulesTitle.has(firstTitle);
    if (!isSingleLegacyStub) {
      return DEFAULT_RULES_EMBEDS.map((def, idx) => {
        const item = savedRules[idx] || {};
        return {
          title: coalesceBotField(item.title, LEGACY_STUB_STRINGS.rulesTitle, def.title),
          description: item.description || def.description,
          color: item.color || def.color,
          footer: item.footer ?? def.footer ?? '',
        };
      });
    }
  }
  return DEFAULT_RULES_EMBEDS.map((e) => ({ ...e }));
}

export default function MessagesPanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const channelLocks = bundle?.channelLocks || {};
  const templates = guildConfig.templates || {};

  const [templateKey, setTemplateKey] = useState('rules');
  const [activeRuleIdx, setActiveRuleIdx] = useState(0);
  const [savedFlash, setSavedFlash] = useState(false);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [newChForm, setNewChForm] = useState({ name: '', parentId: '' });
  const [creatingCh, setCreatingCh] = useState(false);

  const initialRule0 = templates.rulesEmbeds?.[0] || {};
  const initialTicket = templates.ticketPanel || {};
  const initialGuide = templates.infoGuides?.[0] || {};
  const initialRulesList = buildInitialRulesList(templates.rulesEmbeds);

  const [drafts, setDrafts] = useState({
    rules: {
      channelId: initialRule0.channelId || channelLocks.rulesChannelId || '',
      messageId: initialRule0.messageId || channelLocks.rulesMessageId || '',
      rulesEmbeds: initialRulesList,
      title: initialRulesList[0]?.title || DEFAULT_RULES_EMBEDS[0].title,
      description: initialRulesList[0]?.description || DEFAULT_RULES_EMBEDS[0].description,
      footer: initialRulesList[0]?.footer || DEFAULT_RULES_EMBEDS[0].footer || '',
      color: initialRulesList[0]?.color || DEFAULT_RULES_EMBEDS[0].color,
      imageUrl: initialRule0.imageUrl || '',
      thumbnailUrl: initialRule0.thumbnailUrl || '',
      linkButtons: Array.isArray(initialRule0.linkButtons) ? initialRule0.linkButtons : [],
      buttonLabel: '',
    },
    ticket: {
      channelId: guildConfig.ticketPanelChannelId || channelLocks.ticketChannelId || '',
      messageId: guildConfig.ticketPanelMessageId || channelLocks.ticketPanelMessageId || '',
      title: coalesceBotField(
        initialTicket.title,
        LEGACY_STUB_STRINGS.ticketTitle,
        BOT_DEFAULT_TEMPLATES.tickets.title
      ),
      description: coalesceBotField(
        initialTicket.description || guildConfig.ticketPanelMessage,
        LEGACY_STUB_STRINGS.ticketDescription,
        BOT_DEFAULT_TEMPLATES.tickets.description
      ),
      footer: coalesceBotField(
        initialTicket.footer,
        LEGACY_STUB_STRINGS.ticketFooter,
        BOT_DEFAULT_TEMPLATES.tickets.footer
      ),
      color: initialTicket.color || BOT_DEFAULT_TEMPLATES.tickets.color,
      imageUrl: initialTicket.imageUrl || '',
      thumbnailUrl: initialTicket.thumbnailUrl || '',
      linkButtons: [],
      buttonLabel: coalesceBotField(
        initialTicket.buttonLabel || guildConfig.ticketButtonLabel,
        LEGACY_STUB_STRINGS.ticketButton,
        BOT_DEFAULT_TEMPLATES.tickets.buttonLabel
      ),
    },
    info_guide: {
      channelId: initialGuide.channelId || channelLocks.activityInfoChannelId || '',
      messageId: initialGuide.messageId || '',
      title: initialGuide.title || DEFAULT_INFO_GUIDE.title,
      description: initialGuide.description || DEFAULT_INFO_GUIDE.description,
      footer: initialGuide.footer || DEFAULT_INFO_GUIDE.footer,
      color: initialGuide.color || DEFAULT_INFO_GUIDE.color,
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
  const rawCurrent = drafts[templateKey];
  const isRulesTab = templateKey === 'rules';
  const rulesEmbeds = rawCurrent.rulesEmbeds || DEFAULT_RULES_EMBEDS;
  const activeRule = rulesEmbeds[activeRuleIdx] || rulesEmbeds[0];
  const current = isRulesTab
    ? {
        ...rawCurrent,
        title: activeRule?.title || '',
        description: activeRule?.description || '',
        footer: activeRule?.footer || '',
        color: activeRule?.color || '#2563EB',
      }
    : rawCurrent;

  function updateCurrent(patch) {
    setDrafts((prev) => {
      if (templateKey === 'rules') {
        const list = [...(prev.rules.rulesEmbeds || DEFAULT_RULES_EMBEDS)];
        const idx = Math.min(activeRuleIdx, Math.max(0, list.length - 1));
        const itemPatch = {};
        if ('title' in patch) itemPatch.title = patch.title;
        if ('description' in patch) itemPatch.description = patch.description;
        if ('footer' in patch) itemPatch.footer = patch.footer;
        if ('color' in patch) itemPatch.color = patch.color;
        if (Object.keys(itemPatch).length > 0 && list[idx]) {
          list[idx] = { ...list[idx], ...itemPatch };
        }
        return {
          ...prev,
          rules: {
            ...prev.rules,
            ...patch,
            rulesEmbeds: list,
          },
        };
      }
      return {
        ...prev,
        [templateKey]: { ...prev[templateKey], ...patch },
      };
    });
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
    if (isRulesTab) {
      const invalid = rulesEmbeds.some((r) => !String(r.title || '').trim() || !String(r.description || '').trim());
      if (invalid) {
        setErr('All Server Rules embeds require a title and description.');
        return;
      }
    } else if (!current.title.trim() || !current.description.trim()) {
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
        title: (isRulesTab ? rulesEmbeds[0]?.title : current.title).trim(),
        description: (isRulesTab ? rulesEmbeds[0]?.description : current.description).trim(),
        footer: (isRulesTab ? rulesEmbeds[0]?.footer : current.footer)?.trim() || '',
        color: (isRulesTab ? rulesEmbeds[0]?.color : current.color) || '#2563EB',
        ...(isRulesTab
          ? {
              rulesEmbeds: rulesEmbeds.map((item) => ({
                title: String(item.title || '').trim(),
                description: String(item.description || '').trim(),
                color: item.color || '#2563EB',
                footer: String(item.footer || '').trim(),
              })),
            }
          : {}),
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

  const isActiveInDiscord =
    templateKey === 'ticket'
      ? Boolean(meta.panels?.ticket?.exists || current.messageId)
      : Boolean(current.messageId);

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={MessageSquare}
        title="Messages"
        description="Create and edit your 4-part Server Rules stack, Emerald Ticket panel, Info guides, and custom Discord embeds."
        helpText="Pick any existing server channel or create a brand-new channel, style each embed, and publish live."
      />

      <OneClickSetupBanner
        scope={templateKey === 'ticket' ? 'tickets' : 'rules'}
        runAction={runAction}
        reloadBundle={reloadBundle}
        onApplied={() => {
          setDrafts((prev) => ({
            ...prev,
            rules: {
              ...prev.rules,
              rulesEmbeds: DEFAULT_RULES_EMBEDS.map((e) => ({ ...e })),
            },
            ticket: {
              ...prev.ticket,
              title: DEFAULT_TICKET_PANEL.title,
              description: DEFAULT_TICKET_PANEL.description,
              color: DEFAULT_TICKET_PANEL.color,
              footer: DEFAULT_TICKET_PANEL.footer,
              buttonLabel: DEFAULT_TICKET_PANEL.buttonLabel,
            },
            info_guide: {
              ...prev.info_guide,
              title: DEFAULT_INFO_GUIDE.title,
              description: DEFAULT_INFO_GUIDE.description,
              color: DEFAULT_INFO_GUIDE.color,
              footer: DEFAULT_INFO_GUIDE.footer,
            },
          }));
        }}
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
          action={
            isActiveInDiscord ? (
              <span className="fa-sync-pill is-synced">
                <span className="fa-sync-dot" aria-hidden="true" />
                <span>Active in Discord</span>
              </span>
            ) : null
          }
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

          {isRulesTab && (
            <SettingRow
              title="Stacked Rules Embeds (4 Parts)"
              description="Fallen Angel deploys 4 stacked color-coded rules cards in one clean message. Select any card to customize it."
              stack
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {rulesEmbeds.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className={activeRuleIdx === idx ? 'sapphire-blue-btn' : 'sapphire-ghost-btn'}
                    style={{ padding: '7px 12px', fontSize: 12.5 }}
                    onClick={() => setActiveRuleIdx(idx)}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: item.color || '#2563EB',
                        display: 'inline-block',
                      }}
                    />
                    <span>{`#${idx + 1} ${String(item.title || `Embed ${idx + 1}`).replace(/^[^\w]+/, '').slice(0, 18)}`}</span>
                  </button>
                ))}
              </div>
            </SettingRow>
          )}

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
            {isRulesTab ? (
              <div className="fa-stack" style={{ width: '100%', gap: 8 }}>
                {rulesEmbeds.map((item, idx) => (
                  <div
                    key={idx}
                    className="fa-discord-preview"
                    style={{
                      width: '100%',
                      borderColor: activeRuleIdx === idx ? 'rgba(245, 196, 24, 0.35)' : undefined,
                    }}
                  >
                    <div className="fa-discord-bar" style={{ background: item.color || '#2563EB' }} />
                    <div className="fa-discord-body">
                      <strong>{item.title || `Rule Embed ${idx + 1}`}</strong>
                      <p style={{ whiteSpace: 'pre-line' }}>{item.description || 'Embed description preview...'}</p>
                      {item.footer && <small>{item.footer}</small>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="fa-discord-preview" style={{ width: '100%' }}>
                <div className="fa-discord-bar" style={{ background: current.color || '#2563EB' }} />
                <div className="fa-discord-body">
                  <strong>{current.title || 'Embed Title'}</strong>
                  <p style={{ whiteSpace: 'pre-line' }}>{current.description || 'Embed description preview...'}</p>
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
                          background: '#248046',
                          color: '#fff',
                          padding: '6px 12px',
                          borderRadius: 4,
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        🎟️ {current.buttonLabel || DEFAULT_TICKET_PANEL.buttonLabel}
                      </span>
                      <div className="fa-ticket-modal-preview">
                        <div className="fa-ticket-modal-head">
                          <span>{BOT_DEFAULT_TEMPLATES.tickets.modalTitle}</span>
                          <span className="fa-ticket-modal-tag">Auto-Transcript → #📮・transcripts</span>
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#d1d5db' }}>
                          {BOT_DEFAULT_TEMPLATES.tickets.modalFieldLabel} <span style={{ color: '#ef4444' }}>*</span>
                        </div>
                        <div className="fa-ticket-modal-input">
                          {BOT_DEFAULT_TEMPLATES.tickets.modalFieldPlaceholder}
                        </div>
                      </div>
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
            )}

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
                          buttonLabel: current.buttonLabel || DEFAULT_TICKET_PANEL.buttonLabel,
                          color: current.color || DEFAULT_TICKET_PANEL.color,
                          footer: current.footer || DEFAULT_TICKET_PANEL.footer,
                        },
                        'Ticket preview sent to Discord'
                      );
                    } else {
                      await runAction(
                        'test-rules',
                        {
                          channelId: current.channelId,
                          rulesEmbeds: rulesEmbeds.map((item) => ({
                            title: item.title,
                            description: item.description,
                            color: item.color,
                            footer: item.footer,
                          })),
                        },
                        'Rules 4-embed test preview sent to Discord'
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
