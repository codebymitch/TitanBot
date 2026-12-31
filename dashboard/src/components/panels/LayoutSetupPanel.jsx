import React, { useState } from 'react';
import { BarChart3, Lock, Mic, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { ChannelSelect, MultiEntityPicker, ToggleSwitch } from '../UiPrimitives';

const CHANNEL_LOCK_SLOTS = [
  { key: 'welcomeChannelId', label: 'Welcome Channel' },
  { key: 'rulesChannelId', label: 'Rules Channel' },
  { key: 'boostsChannelId', label: 'Boosts Channel' },
  { key: 'levelChannelId', label: 'Level & Rank Channel' },
  { key: 'selfrolesChannelId', label: 'Self-Roles Channel' },
  { key: 'birthdaysChannelId', label: 'Birthdays Channel' },
  { key: 'economyChannelId', label: 'Economy Channel' },
  { key: 'crimeChannelId', label: 'Crime & Bail Channel' },
  { key: 'casinoChannelId', label: 'Casino Floor Channel' },
  { key: 'gamesChannelId', label: 'Mini-Games Channel' },
  { key: 'puzzleChannelId', label: 'Puzzle Arena Channel' },
  { key: 'partyChannelId', label: 'Party & Trivia Channel' },
  { key: 'eventsChannelId', label: 'Events & Polls Channel' },
  { key: 'giveawaysChannelId', label: 'Giveaways Channel' },
  { key: 'ticketChannelId', label: 'Ticket Panel Channel' },
  { key: 'transcriptsChannelId', label: 'Transcripts Channel' },
  { key: 'staffChannelId', label: 'Staff / Mod Channel' },
  { key: 'modLogsChannelId', label: 'Moderation Logs Channel' },
  { key: 'memberLogsChannelId', label: 'Member Logs Channel' },
  { key: 'musicChannelId', label: 'Music Commands Channel' },
];

export default function LayoutSetupPanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const locks = bundle?.channelLocks || {};
  const counters = bundle?.counters || [];
  const jtcConfig = bundle?.jtcConfig || {};

  const [lockDraft, setLockDraft] = useState(() => {
    const init = { enforceChannels: locks.enforceChannels !== false };
    for (const s of CHANNEL_LOCK_SLOTS) {
      init[s.key] = locks[s.key] || null;
    }
    return init;
  });

  const [counterForm, setCounterForm] = useState({
    type: 'members',
    channelType: 'voice',
    categoryId: '',
  });

  const [jtcForm, setJtcForm] = useState({
    enabled: Boolean(jtcConfig.enabled),
    channelNameTemplate: jtcConfig.channelNameTemplate || "{user}'s Channel",
    userLimit: Number(jtcConfig.userLimit ?? 0),
    bitrate: Number(jtcConfig.bitrate ?? 64000),
    triggerChannels: jtcConfig.triggerChannels || [],
  });

  async function saveLocks(next = lockDraft) {
    await runAction('update-channel-locks', next, 'Server channel layout & locks saved');
    reloadBundle?.();
  }

  async function createCounter(e) {
    e.preventDefault();
    await runAction(
      'manage-counter',
      {
        action: 'create',
        type: counterForm.type,
        channelType: counterForm.channelType,
        categoryId: counterForm.categoryId || null,
      },
      'Created live server stat counter channel'
    );
    reloadBundle?.();
  }

  async function saveJtc(e) {
    e.preventDefault();
    await runAction(
      'update-jtc',
      {
        enabled: jtcForm.enabled,
        channelNameTemplate: jtcForm.channelNameTemplate.trim() || "{user}'s Channel",
        userLimit: Number(jtcForm.userLimit) || 0,
        bitrate: Number(jtcForm.bitrate) || 64000,
        triggerChannels: jtcForm.triggerChannels,
      },
      'Join-to-Create voice lounge settings saved'
    );
    reloadBundle?.();
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">LAYOUT &amp; 1-CLICK SETUP</div>
        <h2>Channels, locks &amp; <em>voice lounges.</em></h2>
        <p>
          Configure dedicated command channels, enforce category locks, manage live member counters, and set up
          Join-to-Create voice lounges. Run <code>/setup</code> in Discord anytime for automated category provisioning.
        </p>
      </div>

      <div className="fa-stack">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">CHANNEL ENFORCEMENT</div>
              <h3><Lock size={15} /> Channel Locks &amp; Hub Routing</h3>
            </div>
            <div className="fa-inline-group">
              <span className="fa-muted" style={{ fontSize: 12 }}>
                {lockDraft.enforceChannels ? 'Strict Channel Locks ON' : 'Locks Relaxed'}
              </span>
              <ToggleSwitch
                label="Enforce Dedicated Channels"
                checked={lockDraft.enforceChannels}
                onChange={(val) => {
                  const next = { ...lockDraft, enforceChannels: val };
                  setLockDraft(next);
                  saveLocks(next);
                }}
              />
            </div>
          </div>

          <div className="fa-form-grid">
            {CHANNEL_LOCK_SLOTS.map((slot) => (
              <div key={slot.key} className="fa-field">
                <label>{slot.label}</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={lockDraft[slot.key]}
                  placeholder="Not locked"
                  onChange={(id) => setLockDraft((prev) => ({ ...prev, [slot.key]: id }))}
                />
              </div>
            ))}
          </div>

          <div className="fa-row-actions" style={{ marginTop: 14 }}>
            <button type="button" className="sapphire-blue-btn" onClick={() => saveLocks(lockDraft)}>
              <Save size={14} /> Save Layout Mapping
            </button>
          </div>
        </section>

        <div className="fa-split-grid">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">SERVER STATS</div>
                <h3><BarChart3 size={15} /> Live Counter Channels</h3>
              </div>
              <button
                type="button"
                className="fa-pill-btn"
                onClick={async () => {
                  await runAction('manage-counter', { action: 'refresh' }, 'Refreshed stat counter channels');
                  reloadBundle?.();
                }}
              >
                <RefreshCw size={13} /> Refresh
              </button>
            </div>

            <form onSubmit={createCounter} className="fa-form-grid">
              <div className="fa-field">
                <label>Metric</label>
                <select
                  className="fa-select"
                  value={counterForm.type}
                  onChange={(e) => setCounterForm((f) => ({ ...f, type: e.target.value }))}
                >
                  <option value="members">Total Members</option>
                  <option value="members_only">Human Members</option>
                  <option value="bots">Bot Count</option>
                </select>
              </div>
              <div className="fa-field">
                <label>Channel Type</label>
                <select
                  className="fa-select"
                  value={counterForm.channelType}
                  onChange={(e) => setCounterForm((f) => ({ ...f, channelType: e.target.value }))}
                >
                  <option value="voice">Voice Channel (Locked)</option>
                  <option value="text">Text Channel</option>
                </select>
              </div>
              <div className="fa-field full">
                <label>Parent Category (optional)</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="category"
                  value={counterForm.categoryId}
                  placeholder="Top of server"
                  onChange={(id) => setCounterForm((f) => ({ ...f, categoryId: id || '' }))}
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="sapphire-blue-btn">
                  <Plus size={14} /> Create Counter Channel
                </button>
              </div>
            </form>

            {counters.length > 0 && (
              <div className="fa-list">
                {counters.map((c) => {
                  const chName = (meta.channels || []).find((ch) => ch.id === c.channelId)?.name || c.channelId;
                  return (
                    <div key={c.id} className="fa-list-row">
                      <div>
                        <strong>{c.type}</strong> · <span className="fa-muted">{chName}</span>
                      </div>
                      <button
                        type="button"
                        className="fa-pill-btn danger"
                        onClick={async () => {
                          await runAction('manage-counter', { action: 'delete', counterId: c.id }, 'Counter deleted');
                          reloadBundle?.();
                        }}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">VOICE LOUNGES</div>
                <h3><Mic size={15} /> Join-to-Create</h3>
              </div>
              <ToggleSwitch
                label="Enable Join-to-Create"
                checked={jtcForm.enabled}
                onChange={(val) => setJtcForm((f) => ({ ...f, enabled: val }))}
              />
            </div>

            <form onSubmit={saveJtc} className="fa-form-grid">
              <div className="fa-field full">
                <label>Temp Channel Name Template</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={100}
                  value={jtcForm.channelNameTemplate}
                  onChange={(e) => setJtcForm((f) => ({ ...f, channelNameTemplate: e.target.value }))}
                />
              </div>
              <div className="fa-field">
                <label>User Limit (0 = unlimited)</label>
                <input
                  type="number"
                  className="fa-input"
                  min={0}
                  max={99}
                  value={jtcForm.userLimit}
                  onChange={(e) => setJtcForm((f) => ({ ...f, userLimit: Number(e.target.value) }))}
                />
              </div>
              <div className="fa-field">
                <label>Bitrate (bps)</label>
                <input
                  type="number"
                  className="fa-input"
                  min={8000}
                  max={384000}
                  step={1000}
                  value={jtcForm.bitrate}
                  onChange={(e) => setJtcForm((f) => ({ ...f, bitrate: Number(e.target.value) }))}
                />
              </div>
              <div className="fa-field full">
                <label>Trigger Voice Channels</label>
                <MultiEntityPicker
                  type="channel"
                  items={(meta.channels || []).filter((c) => c.isVoice)}
                  selectedIds={jtcForm.triggerChannels}
                  maxItems={10}
                  placeholder="Select voice channels..."
                  onChange={(ids) => setJtcForm((f) => ({ ...f, triggerChannels: ids }))}
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="sapphire-blue-btn">
                  <Save size={14} /> Save Join-to-Create
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
