import React, { useState } from 'react';
import { ExternalLink, FileText, Lock, Send, Ticket, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api';
import { ChannelSelect, RoleSelect, ToggleSwitch, TranscriptModal } from '../UiPrimitives';

export default function TicketsPanel({ serverId, bundle, patchConfig, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const tickets = bundle?.tickets || [];
  const transcripts = bundle?.transcripts || [];
  const panelInfo = meta.panels?.ticket || {};

  const [panelForm, setPanelForm] = useState({
    channelId: guildConfig.ticketPanelChannelId || '',
    panelTitle: 'Support Tickets',
    panelMessage: guildConfig.ticketPanelMessage || 'Click the button below to create a support ticket.',
    buttonLabel: guildConfig.ticketButtonLabel || 'Create Ticket',
  });
  const [formErr, setFormErr] = useState('');
  const [activeTranscript, setActiveTranscript] = useState(null);

  async function deployPanel(updateExisting = false) {
    if (!panelForm.channelId) {
      setFormErr('Please choose a text channel to deploy the Ticket Panel.');
      return;
    }
    setFormErr('');
    await runAction('deploy-ticket-panel', {
      ...panelForm,
      updateExisting,
    }, updateExisting ? 'Updated live Ticket Panel in Discord' : 'Deployed Ticket Panel to Discord');
  }

  async function openTranscript(channelId) {
    const res = await apiRequest(`/api/guilds/${serverId}/transcripts/${channelId}`);
    if (res.transcript) setActiveTranscript(res.transcript);
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">TICKET SYSTEM</div>
        <h2>Support tickets &amp; <em>transcripts.</em></h2>
        <p>Configure ticket categories, staff roles, deploy interactive panels to Discord, and inspect transcripts.</p>
      </div>

      <section className="fa-card">
        <div className="fa-card-head">
          <div>
            <div className="eyebrow">LIVE PANEL DEPLOYMENT</div>
            <h3>Deploy or Update Ticket Panel</h3>
          </div>
          {panelInfo.exists && panelInfo.messageUrl && (
            <a href={panelInfo.messageUrl} target="_blank" rel="noreferrer" className="fa-pill-btn">
              Active in Discord <ExternalLink size={12} />
            </a>
          )}
        </div>

        <div className="fa-form-grid">
          <div className="fa-field">
            <label>Target Panel Channel</label>
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={panelForm.channelId}
              onChange={(channelId) => setPanelForm((f) => ({ ...f, channelId: channelId || '' }))}
            />
          </div>
          <div className="fa-field">
            <label>Button Label</label>
            <input
              type="text"
              className="fa-input"
              maxLength={80}
              value={panelForm.buttonLabel}
              onChange={(e) => setPanelForm((f) => ({ ...f, buttonLabel: e.target.value }))}
            />
          </div>
          <div className="fa-field">
            <label>Panel Title</label>
            <input
              type="text"
              className="fa-input"
              maxLength={256}
              value={panelForm.panelTitle}
              onChange={(e) => setPanelForm((f) => ({ ...f, panelTitle: e.target.value }))}
            />
          </div>
          <div className="fa-field full">
            <label>Panel Description</label>
            <textarea
              className="fa-textarea"
              maxLength={2000}
              rows={3}
              value={panelForm.panelMessage}
              onChange={(e) => setPanelForm((f) => ({ ...f, panelMessage: e.target.value }))}
            />
          </div>
          {formErr && <p className="fa-field-error full">{formErr}</p>}
          <div className="full fa-row-actions">
            <button type="button" className="blue-button" onClick={() => deployPanel(false)}>
              <Send size={14} /> Deploy Ticket Panel
            </button>
            {panelInfo.exists && (
              <button type="button" className="fa-pill-btn" onClick={() => deployPanel(true)}>
                Update Existing Panel
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="fa-card" style={{ marginTop: 22 }}>
        <div className="fa-card-head">
          <div>
            <div className="eyebrow">ROUTING &amp; PERMISSIONS</div>
            <h3>Categories, Staff &amp; Behavior</h3>
          </div>
        </div>
        <div className="fa-form-grid">
          <div className="fa-field">
            <label>Open Tickets Category</label>
            <ChannelSelect
              channels={meta.channels || []}
              filter="category"
              value={guildConfig.ticketCategoryId}
              placeholder="Auto-create 'Tickets' category"
              onChange={(id) => patchConfig('tickets', { ticketCategoryId: id }, 'Open ticket category updated')}
            />
          </div>
          <div className="fa-field">
            <label>Closed Tickets Category</label>
            <ChannelSelect
              channels={meta.channels || []}
              filter="category"
              value={guildConfig.ticketClosedCategoryId}
              placeholder="Keep in place on close"
              onChange={(id) => patchConfig('tickets', { ticketClosedCategoryId: id }, 'Closed ticket category updated')}
            />
          </div>
          <div className="fa-field">
            <label>Support Staff Role</label>
            <RoleSelect
              roles={meta.roles || []}
              value={guildConfig.ticketStaffRoleId}
              placeholder="Select staff role..."
              onChange={(id) => patchConfig('tickets', { ticketStaffRoleId: id }, 'Ticket staff role updated')}
            />
          </div>
          <div className="fa-field">
            <label>Ticket Lifecycle Logs Channel</label>
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={guildConfig.ticketLogsChannelId}
              placeholder="Disabled"
              onChange={(id) => patchConfig('tickets', { ticketLogsChannelId: id }, 'Ticket logs channel updated')}
            />
          </div>
          <div className="fa-field">
            <label>Transcript Channel (Discord export)</label>
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={guildConfig.ticketTranscriptChannelId}
              placeholder="Web viewer only"
              onChange={(id) => patchConfig('tickets', { ticketTranscriptChannelId: id }, 'Transcript channel updated')}
            />
          </div>
          <div className="fa-field">
            <label>Max Open Tickets Per User</label>
            <input
              type="number"
              min={1}
              max={50}
              className="fa-input"
              value={guildConfig.maxTicketsPerUser ?? 3}
              onChange={(e) => patchConfig('tickets', { maxTicketsPerUser: Math.max(1, Math.min(50, Number(e.target.value) || 3)) }, 'Max tickets updated')}
            />
          </div>
        </div>

        <div className="settings-list" style={{ marginTop: 18 }}>
          <div className="setting">
            <div>
              <b>DM User on Ticket Close</b>
              <p>Send a closure summary and feedback survey via DM when a ticket closes.</p>
            </div>
            <ToggleSwitch
              label="DM on close"
              checked={guildConfig.dmOnClose !== false}
              onChange={(val) => patchConfig('tickets', { dmOnClose: val }, `DM on close ${val ? 'enabled' : 'disabled'}`)}
            />
          </div>
          <div className="setting">
            <div>
              <b>Priority Control Buttons</b>
              <p>Show Low/High priority buttons inside newly opened tickets.</p>
            </div>
            <ToggleSwitch
              label="Priority buttons"
              checked={Boolean(guildConfig.tickets?.enablePriority)}
              onChange={(val) => patchConfig('tickets', { tickets: { enablePriority: val } }, `Priority buttons ${val ? 'enabled' : 'disabled'}`)}
            />
          </div>
        </div>
      </section>

      <div className="fa-split-grid" style={{ marginTop: 22 }}>
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">ACTIVE CHANNELS</div>
              <h3>Tickets ({tickets.length})</h3>
            </div>
          </div>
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
                          await runAction('manage-ticket', { channelId: t.channelId || t.id, action: 'delete' }, 'Ticket deleting & archiving transcript');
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
        </section>

        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">ARCHIVED</div>
              <h3>Saved Transcripts ({transcripts.length})</h3>
            </div>
          </div>
          <div className="fa-table-list">
            {transcripts.length === 0 ? (
              <p className="fa-muted">Transcripts are automatically saved whenever a ticket is closed or deleted.</p>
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
        </section>
      </div>

      <TranscriptModal transcript={activeTranscript} onClose={() => setActiveTranscript(null)} />
    </div>
  );
}
