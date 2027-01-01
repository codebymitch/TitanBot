import React, { useMemo, useState } from 'react';
import { ExternalLink, FileText, Lock, Send, Ticket, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api';
import OneClickSetupBanner from '../OneClickSetupBanner';
import { DEFAULT_TICKET_PANEL } from '../../utils/botDefaults';
import {
  BOT_DEFAULT_TEMPLATES,
  LEGACY_STUB_STRINGS,
  coalesceBotField,
} from '../../config/botDefaultTemplates';
import {
  ChannelSelect,
  ColorPickerField,
  ModuleHeader,
  ProBadge,
  ProFeatureLock,
  RoleSelect,
  SettingRow,
  SettingsCard,
  SquashToggle,
  TranscriptModal,
  UnsavedChangesBar,
} from '../UiPrimitives';

export default function TicketsPanel({ serverId, bundle, patchConfig, runAction, reloadBundle, onRequestUnlock }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const tickets = bundle?.tickets || [];
  const transcripts = bundle?.transcripts || [];
  const panelInfo = meta.panels?.ticket || {};
  const savedTicketTpl = guildConfig.templates?.ticketPanel || {};
  const channelLocks = bundle?.channelLocks || {};

  const [panelForm, setPanelForm] = useState({
    channelId: guildConfig.ticketPanelChannelId || channelLocks.ticketChannelId || '',
    panelTitle: coalesceBotField(
      savedTicketTpl.title,
      LEGACY_STUB_STRINGS.ticketTitle,
      BOT_DEFAULT_TEMPLATES.tickets.title
    ),
    panelMessage: coalesceBotField(
      guildConfig.ticketPanelMessage || savedTicketTpl.description,
      LEGACY_STUB_STRINGS.ticketDescription,
      BOT_DEFAULT_TEMPLATES.tickets.description
    ),
    buttonLabel: coalesceBotField(
      guildConfig.ticketButtonLabel || savedTicketTpl.buttonLabel,
      LEGACY_STUB_STRINGS.ticketButton,
      BOT_DEFAULT_TEMPLATES.tickets.buttonLabel
    ),
    color: savedTicketTpl.color || BOT_DEFAULT_TEMPLATES.tickets.color,
    footer: coalesceBotField(
      savedTicketTpl.footer,
      LEGACY_STUB_STRINGS.ticketFooter,
      BOT_DEFAULT_TEMPLATES.tickets.footer
    ),
  });
  const [maxTicketsDraft, setMaxTicketsDraft] = useState(guildConfig.maxTicketsPerUser ?? 3);
  const [savingMax, setSavingMax] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [activeTranscript, setActiveTranscript] = useState(null);

  const dirty = useMemo(
    () => Number(maxTicketsDraft) !== Number(guildConfig.maxTicketsPerUser ?? 3),
    [maxTicketsDraft, guildConfig.maxTicketsPerUser]
  );

  async function saveMaxTickets() {
    setSavingMax(true);
    try {
      await patchConfig(
        'tickets',
        { maxTicketsPerUser: Math.max(1, Math.min(50, Number(maxTicketsDraft) || 3)) },
        'Ticket settings saved'
      );
    } finally {
      setSavingMax(false);
    }
  }

  async function deployPanel(updateExisting = false) {
    if (!panelForm.channelId) {
      setFormErr('Please choose a text channel to deploy the Ticket Panel.');
      return;
    }
    setFormErr('');
    const ch = (meta.channels || []).find((c) => c.id === panelForm.channelId);
    await runAction(
      'deploy-ticket-panel',
      { ...panelForm, updateExisting },
      updateExisting
        ? 'Ticket panel updated in Discord'
        : ch
          ? `Ticket panel deployed to #${ch.name}`
          : 'Ticket panel deployed'
    );
  }

  async function openTranscript(channelId) {
    const res = await apiRequest(`/api/guilds/${serverId}/transcripts/${channelId}`);
    if (res.transcript) setActiveTranscript(res.transcript);
  }

  const isPro = Boolean(bundle?.entitlement?.isPro);

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Ticket}
        title="Tickets & Transcripts"
        description="Deploy support panels, assign Support Staff roles, and inspect saved ticket transcripts."
        helpText="Configure open/closed categories and staff permissions, then click Deploy Ticket Panel to post the button."
        rightSlot={
          <span className={`fa-plan-cap-pill ${isPro ? 'is-pro' : ''}`}>
            {isPro ? 'Pro • Permanent Transcripts' : 'Free Plan: 30-Day Transcripts'}
          </span>
        }
      />

      <OneClickSetupBanner
        scope="tickets"
        runAction={runAction}
        reloadBundle={reloadBundle}
        onApplied={() =>
          setPanelForm((f) => ({
            ...f,
            panelTitle: DEFAULT_TICKET_PANEL.title,
            panelMessage: DEFAULT_TICKET_PANEL.description,
            buttonLabel: DEFAULT_TICKET_PANEL.buttonLabel,
            color: DEFAULT_TICKET_PANEL.color,
            footer: DEFAULT_TICKET_PANEL.footer,
          }))
        }
      />

      <div className="fa-stack">
        <SettingsCard
          title="Ticket Panel Deployment"
          description="Post or update the interactive Submit a ticket button inside a Discord channel."
          action={
            panelInfo.exists ? (
              <div className="sapphire-inline-controls">
                <span className="fa-sync-pill is-synced">
                  <span className="fa-sync-dot" aria-hidden="true" />
                  <span>Active in Discord</span>
                </span>
                {panelInfo.messageUrl && (
                  <a href={panelInfo.messageUrl} target="_blank" rel="noreferrer" className="fa-pill-btn">
                    View Message <ExternalLink size={12} />
                  </a>
                )}
              </div>
            ) : null
          }
        >
          <SettingRow title="Panel Channel" description="Text channel where the ticket creation panel will live.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={panelForm.channelId}
              onChange={(channelId) => {
                setPanelForm((f) => ({ ...f, channelId: channelId || '' }));
                setFormErr('');
              }}
            />
          </SettingRow>

          <SettingRow title="Panel Title, Accent & Button" description="Embed headline, border color, and Submit a ticket button label.">
            <div className="sapphire-inline-controls">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                maxLength={256}
                value={panelForm.panelTitle}
                onChange={(e) => setPanelForm((f) => ({ ...f, panelTitle: e.target.value }))}
              />
              <ColorPickerField
                label="Ticket embed color"
                value={panelForm.color}
                onChange={(hex) => setPanelForm((f) => ({ ...f, color: hex }))}
              />
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                style={{ width: 160 }}
                maxLength={80}
                value={panelForm.buttonLabel}
                onChange={(e) => setPanelForm((f) => ({ ...f, buttonLabel: e.target.value }))}
              />
            </div>
          </SettingRow>

          <SettingRow title="Panel Description" description="Instructions displayed above the Submit a ticket button (#🎟️・support_ticket)." stack>
            <textarea
              className="fa-textarea"
              maxLength={2000}
              rows={4}
              value={panelForm.panelMessage}
              onChange={(e) => setPanelForm((f) => ({ ...f, panelMessage: e.target.value }))}
            />
            <div className="fa-discord-preview" style={{ borderLeftColor: panelForm.color || '#2ECC71', marginTop: 12, width: '100%' }}>
              <div className="fa-discord-embed" style={{ width: '100%' }}>
                <strong>{panelForm.panelTitle || BOT_DEFAULT_TEMPLATES.tickets.title}</strong>
                <p style={{ whiteSpace: 'pre-line' }}>
                  {panelForm.panelMessage || BOT_DEFAULT_TEMPLATES.tickets.description}
                </p>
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
                    🎟️ {panelForm.buttonLabel || BOT_DEFAULT_TEMPLATES.tickets.buttonLabel}
                  </span>
                </div>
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
                <footer style={{ marginTop: 8 }}>{panelForm.footer || BOT_DEFAULT_TEMPLATES.tickets.footer}</footer>
              </div>
            </div>
            {formErr && <p className="fa-field-error fa-shake-error">{formErr}</p>}
            <div className="fa-row-actions" style={{ marginTop: 12 }}>
              <button type="button" className="sapphire-blue-btn sapphire-3d-btn" onClick={() => deployPanel(false)}>
                <Send size={14} /> Deploy Ticket Panel
              </button>
              {panelInfo.exists && (
                <button type="button" className="sapphire-ghost-btn" onClick={() => deployPanel(true)}>
                  Update Existing Panel
                </button>
              )}
              <button
                type="button"
                className="sapphire-ghost-btn"
                onClick={async () => {
                  if (!panelForm.channelId) {
                    setFormErr('Select a target channel before sending a test preview.');
                    return;
                  }
                  setFormErr('');
                  await runAction(
                    'test-ticket',
                    {
                      channelId: panelForm.channelId,
                      panelTitle: panelForm.panelTitle,
                      panelMessage: panelForm.panelMessage,
                      buttonLabel: panelForm.buttonLabel,
                      color: panelForm.color,
                      footer: panelForm.footer,
                    },
                    'Ticket panel test preview posted to Discord'
                  );
                }}
              >
                <Send size={13} /> Send Test Preview
              </button>
            </div>
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Routing, Staff & Behavior"
          description="Set ticket categories, staff access, and automatic DM summaries."
        >
          <SettingRow title="Open Tickets Category" description="New ticket channels are created under this category.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="category"
              value={guildConfig.ticketCategoryId}
              placeholder="Auto-create 'Tickets' category"
              onChange={(id) => patchConfig('tickets', { ticketCategoryId: id }, 'Open ticket category updated')}
            />
          </SettingRow>

          <SettingRow title="Closed Tickets Category" description="Optional category to move closed tickets into.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="category"
              value={guildConfig.ticketClosedCategoryId}
              placeholder="Keep in place on close"
              onChange={(id) => patchConfig('tickets', { ticketClosedCategoryId: id }, 'Closed ticket category updated')}
            />
          </SettingRow>

          <SettingRow title="Support Staff Role" description="Role granted view and reply access inside every new ticket.">
            <RoleSelect
              roles={meta.roles || []}
              value={guildConfig.ticketStaffRoleId}
              placeholder="Select staff role..."
              onChange={(id) => patchConfig('tickets', { ticketStaffRoleId: id }, 'Ticket staff role updated')}
            />
          </SettingRow>

          <SettingRow title="Ticket Logs Channel" description="Channel receiving ticket open, claim, and close events.">
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={guildConfig.ticketLogsChannelId}
              placeholder="Disabled"
              onChange={(id) => patchConfig('tickets', { ticketLogsChannelId: id }, 'Ticket logs channel updated')}
            />
          </SettingRow>

          <SettingRow title="Transcript Export Channel" description="Automatic destination for closed ticket transcripts (#📮・transcripts).">
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={guildConfig.ticketTranscriptChannelId || channelLocks.transcriptsChannelId}
              placeholder="Auto-route to #📮・transcripts / Web viewer"
              onChange={(id) => patchConfig('tickets', { ticketTranscriptChannelId: id }, 'Transcript channel updated')}
            />
          </SettingRow>

          <SettingRow title="Max Open Tickets Per User" description="Maximum simultaneous open tickets per member.">
            <input
              type="number"
              min={1}
              max={50}
              className="fa-input sapphire-number-input"
              value={maxTicketsDraft}
              onChange={(e) => setMaxTicketsDraft(e.target.value)}
            />
          </SettingRow>

          <SettingRow title="DM User on Ticket Close" description="Send a closure summary and feedback prompt via DM.">
            <SquashToggle
              label="DM on close"
              checked={guildConfig.dmOnClose !== false}
              onChange={(val) => patchConfig('tickets', { dmOnClose: val }, `DM on close ${val ? 'enabled' : 'disabled'}`)}
            />
          </SettingRow>

          <SettingRow title="Priority Control Buttons" description="Show Low/High priority buttons inside newly opened tickets.">
            <SquashToggle
              label="Priority buttons"
              checked={Boolean(guildConfig.tickets?.enablePriority)}
              onChange={(val) =>
                patchConfig('tickets', { tickets: { enablePriority: val } }, `Priority buttons ${val ? 'enabled' : 'disabled'}`)
              }
            />
          </SettingRow>
        </SettingsCard>

        <ProFeatureLock
          isPro={isPro}
          featureName="Ticket Auto-Helper & Permanent Transcripts"
          description="Instant FAQ auto-replies inside support tickets plus unlimited transcript retention with 1-click HTML & PDF export."
          onRequestUnlock={onRequestUnlock}
        >
          <SettingsCard
            title="Ticket Auto-Helper & Permanent Transcripts"
            description="Instant FAQ assistance for members + unlimited transcript retention."
            action={<ProBadge />}
          >
            <SettingRow
              title="Ticket Auto-Helper Bot"
              description="Automatically answer common billing, verify, and support FAQs inside open tickets."
            >
              <SquashToggle
                label="Ticket Auto-Helper"
                checked={Boolean(guildConfig.tickets?.autoHelperEnabled)}
                onChange={(val) =>
                  patchConfig('tickets', { tickets: { autoHelperEnabled: val } }, `Ticket Auto-Helper ${val ? 'enabled' : 'disabled'}`)
                }
              />
            </SettingRow>
            <SettingRow
              title="Permanent Transcript Retention"
              description="Retain unlimited HTML/PDF transcripts forever (Free plan retains 30 days)."
            >
              <SquashToggle
                label="Permanent Transcripts"
                checked={Boolean(guildConfig.tickets?.permanentTranscripts)}
                onChange={(val) =>
                  patchConfig('tickets', { tickets: { permanentTranscripts: val } }, `Permanent transcripts ${val ? 'enabled' : 'disabled'}`)
                }
              />
            </SettingRow>
          </SettingsCard>
        </ProFeatureLock>

        <SettingsCard title={`Active Tickets (${tickets.length})`} description="Open or recently active support ticket channels.">
          <div style={{ padding: '20px 24px' }}>
            <div className="fa-table-list">
              {tickets.length === 0 ? (
                <p className="fa-muted">No tickets recorded yet.</p>
              ) : (
                tickets.map((t) => (
                  <div key={t.channelId || t.id} className="fa-list-row">
                    <div>
                      <strong><Ticket size={13} /> {t.channelId} · {t.status}</strong>
                      <small>Owner: {t.userId} · Priority: {t.priority || 'none'}</small>
                    </div>
                    <div className="fa-row-actions">
                      {t.status === 'open' && (
                        <button
                          type="button"
                          className="fa-pill-btn"
                          onClick={async () => {
                            await runAction('manage-ticket', { channelId: t.channelId || t.id, action: 'close' }, 'Ticket closed');
                            reloadBundle();
                          }}
                        >
                          <Lock size={12} /> Close
                        </button>
                      )}
                      {t.status !== 'deleted' && (
                        <button
                          type="button"
                          className="fa-pill-btn danger"
                          onClick={async () => {
                            await runAction('manage-ticket', { channelId: t.channelId || t.id, action: 'delete' }, 'Ticket archived & deleted');
                            reloadBundle();
                          }}
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </SettingsCard>

        <SettingsCard title={`Saved Transcripts (${transcripts.length})`} description="Readable archives saved automatically whenever a ticket is closed.">
          <div style={{ padding: '20px 24px' }}>
            <div className="fa-table-list">
              {transcripts.length === 0 ? (
                <p className="fa-muted">Transcripts appear here automatically when a ticket is closed or deleted.</p>
              ) : (
                transcripts.map((tr) => (
                  <div key={tr.channel_id} className="fa-list-row">
                    <div>
                      <strong>#{tr.channel_name || tr.channel_id}</strong>
                      <small>User: {tr.owner_user_id || '—'} · {tr.message_count} msgs</small>
                    </div>
                    <button type="button" className="fa-pill-btn" onClick={() => openTranscript(tr.channel_id)}>
                      <FileText size={13} /> Inspect
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </SettingsCard>
      </div>

      <UnsavedChangesBar
        dirty={dirty}
        saving={savingMax}
        onReset={() => setMaxTicketsDraft(guildConfig.maxTicketsPerUser ?? 3)}
        onSave={saveMaxTickets}
      />

      <TranscriptModal transcript={activeTranscript} onClose={() => setActiveTranscript(null)} />
    </div>
  );
}
