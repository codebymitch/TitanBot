import React, { useState } from 'react';
import {
  BarChart3,
  Cake,
  FileCode2,
  Gift,
  Mic,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ChannelSelect, ColorPickerField, CustomSelect, MultiEntityPicker, RoleSelect, ToggleSwitch } from '../UiPrimitives';

const LOG_EVENT_LABELS = [
  { key: 'messageDelete', label: 'Message Delete' },
  { key: 'messageUpdate', label: 'Message Edit' },
  { key: 'memberJoin', label: 'Member Join' },
  { key: 'memberLeave', label: 'Member Leave' },
  { key: 'memberBan', label: 'Member Ban / Unban' },
  { key: 'roleUpdate', label: 'Role Changes' },
  { key: 'channelUpdate', label: 'Channel Updates' },
  { key: 'voiceState', label: 'Voice State' },
];

export default function EngagementPanel({ bundle, patchConfig, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const reactionRoles = bundle?.reactionRoles || [];
  const giveaways = bundle?.giveaways || [];
  const counters = bundle?.counters || [];
  const jtcConfig = bundle?.jtcConfig || {};
  const birthdays = bundle?.birthdays || {};
  const customCommands = guildConfig.customCommands || [];
  const logging = guildConfig.logging || {};
  const verification = guildConfig.verification || {};

  const [subTab, setSubTab] = useState('reaction-roles');
  const [formErr, setFormErr] = useState('');

  // Reaction Roles state
  const [rrForm, setRrForm] = useState({
    channelId: '',
    title: 'Choose Your Roles',
    description: 'Click a button below to claim or remove your roles.',
    color: '#5865F2',
    roleIds: [],
  });

  // Giveaway state
  const [gwForm, setGwForm] = useState({
    channelId: '',
    prize: '',
    duration: '1h',
    winners: 1,
  });

  // Birthdays manual add state
  const [bdayForm, setBdayForm] = useState({
    userId: '',
    month: 1,
    day: 1,
  });

  // Counter creation state
  const [counterForm, setCounterForm] = useState({
    type: 'members',
    channelType: 'voice',
    categoryId: '',
  });

  // JTC state
  const [jtcForm, setJtcForm] = useState({
    enabled: Boolean(jtcConfig.enabled),
    channelNameTemplate: jtcConfig.channelNameTemplate || "{user}'s Channel",
    userLimit: Number(jtcConfig.userLimit ?? 0),
    bitrate: Number(jtcConfig.bitrate ?? 64000),
    triggerChannels: jtcConfig.triggerChannels || [],
  });

  // Custom Commands draft state
  const [cmdForm, setCmdForm] = useState({
    trigger: '',
    response: '',
    embedTitle: '',
    embedDescription: '',
    embedColor: '#5865F2',
    allowedRoles: [],
    cooldownSec: 3,
    deleteTrigger: false,
  });

  // Verification panel draft state
  const [verifyForm, setVerifyForm] = useState({
    channelId: verification.channelId || '',
    roleId: verification.roleId || '',
    message: verification.message || 'Click the button below to verify your account and unlock the server.',
    buttonText: verification.buttonText || 'Verify Me',
  });

  async function submitReactionRole(e) {
    e.preventDefault();
    if (!rrForm.channelId) return setFormErr('Select a target text channel for the Reaction Role panel.');
    if (!rrForm.title.trim() || !rrForm.description.trim()) return setFormErr('Title and description are required.');
    if (!rrForm.roleIds.length) return setFormErr('Select at least 1 safe role to attach.');
    setFormErr('');
    await runAction('deploy-reaction-role', rrForm, 'Reaction Role panel published to Discord');
    setRrForm((f) => ({ ...f, roleIds: [] }));
    reloadBundle();
  }

  async function submitGiveaway(e) {
    e.preventDefault();
    if (!gwForm.channelId) return setFormErr('Select a giveaway channel.');
    if (!gwForm.prize.trim()) return setFormErr('Giveaway prize is required.');
    if (!/^\d+[smhd]$/i.test(gwForm.duration.trim())) return setFormErr('Duration must look like 30m, 2h, or 3d.');
    setFormErr('');
    await runAction(
      'launch-giveaway',
      {
        channelId: gwForm.channelId,
        prize: gwForm.prize.trim(),
        duration: gwForm.duration.trim(),
        winners: Number(gwForm.winners) || 1,
      },
      `Launched giveaway for "${gwForm.prize.trim()}"`
    );
    setGwForm((f) => ({ ...f, prize: '' }));
    reloadBundle();
  }

  async function submitBirthday(e) {
    e.preventDefault();
    if (!/^\d{17,20}$/.test(bdayForm.userId.trim())) return setFormErr('Enter a valid Discord User ID (17–20 digits).');
    setFormErr('');
    await runAction(
      'set-birthday',
      {
        userId: bdayForm.userId.trim(),
        month: Number(bdayForm.month),
        day: Number(bdayForm.day),
      },
      'Birthday saved'
    );
    setBdayForm({ userId: '', month: 1, day: 1 });
    reloadBundle();
  }

  async function createCounter(e) {
    e.preventDefault();
    setFormErr('');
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
    reloadBundle();
  }

  async function saveJtc(e) {
    e.preventDefault();
    setFormErr('');
    await runAction(
      'update-jtc',
      {
        enabled: jtcForm.enabled,
        channelNameTemplate: jtcForm.channelNameTemplate.trim() || "{user}'s Channel",
        userLimit: Number(jtcForm.userLimit) || 0,
        bitrate: Number(jtcForm.bitrate) || 64000,
        triggerChannels: jtcForm.triggerChannels,
      },
      'Join-to-Create settings synced live'
    );
    reloadBundle();
  }

  async function addCustomCommand(e) {
    e.preventDefault();
    const trigger = cmdForm.trigger.trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(trigger)) {
      return setFormErr('Trigger must be 1–32 alphanumeric, dash, or underscore characters.');
    }
    if (!cmdForm.response.trim() && !cmdForm.embedDescription.trim() && !cmdForm.embedTitle.trim()) {
      return setFormErr('Provide a text response or embed content.');
    }
    if (customCommands.some((c) => c.trigger.toLowerCase() === trigger)) {
      return setFormErr(`Custom command "${trigger}" already exists.`);
    }
    setFormErr('');
    const nextList = [
      ...customCommands,
      {
        id: `cmd_${Date.now()}`,
        trigger,
        response: cmdForm.response.trim(),
        embedTitle: cmdForm.embedTitle.trim() || null,
        embedDescription: cmdForm.embedDescription.trim() || null,
        embedColor: cmdForm.embedColor || '#5865F2',
        allowedRoles: cmdForm.allowedRoles,
        cooldownSec: Number(cmdForm.cooldownSec) || 0,
        enabled: true,
        deleteTrigger: Boolean(cmdForm.deleteTrigger),
      },
    ];
    await patchConfig('custom_commands', { customCommands: nextList }, `Custom command "${trigger}" added`);
    setCmdForm({
      trigger: '',
      response: '',
      embedTitle: '',
      embedDescription: '',
      embedColor: '#5865F2',
      allowedRoles: [],
      cooldownSec: 3,
      deleteTrigger: false,
    });
  }

  async function deployVerification(e) {
    e.preventDefault();
    if (!verifyForm.channelId) return setFormErr('Choose a verification channel.');
    if (!verifyForm.roleId) return setFormErr('Choose a safe Verified role.');
    setFormErr('');
    await runAction(
      'deploy-verification-panel',
      {
        channelId: verifyForm.channelId,
        roleId: verifyForm.roleId,
        message: verifyForm.message.trim() || undefined,
        buttonText: verifyForm.buttonText.trim() || undefined,
      },
      'Verification panel deployed live to Discord'
    );
    reloadBundle();
  }

  const birthdayEntries = Object.entries(birthdays || {});

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">ENGAGEMENT &amp; AUTOMATION</div>
        <h2>Panels, giveaways &amp; <em>utilities.</em></h2>
        <p>Publish Reaction Roles and Giveaways, manage Birthdays, Counters, Join-to-Create, Custom Commands, Logging, and Verification.</p>
      </div>

      <div className="fa-subtabs">
        <button type="button" className={subTab === 'reaction-roles' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('reaction-roles'); }}>
          <Sparkles size={13} /> Reaction Roles ({reactionRoles.length})
        </button>
        <button type="button" className={subTab === 'giveaways' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('giveaways'); }}>
          <Gift size={13} /> Giveaways ({giveaways.length})
        </button>
        <button type="button" className={subTab === 'birthdays' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('birthdays'); }}>
          <Cake size={13} /> Birthdays ({birthdayEntries.length})
        </button>
        <button type="button" className={subTab === 'counters' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('counters'); }}>
          <BarChart3 size={13} /> Stats &amp; JTC
        </button>
        <button type="button" className={subTab === 'custom-commands' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('custom-commands'); }}>
          <FileCode2 size={13} /> Custom Cmds ({customCommands.length})
        </button>
        <button type="button" className={subTab === 'logging-verify' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('logging-verify'); }}>
          <ShieldCheck size={13} /> Logging &amp; Verify
        </button>
      </div>

      {formErr && <p className="fa-field-error" style={{ marginBottom: 14 }}>{formErr}</p>}

      {subTab === 'reaction-roles' && (
        <div className="fa-stack">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">PUBLISH TO DISCORD</div>
                <h3>Create Reaction Role Panel</h3>
              </div>
            </div>
            <form onSubmit={submitReactionRole} className="fa-form-grid">
              <div className="fa-field">
                <label>Target Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={rrForm.channelId}
                  onChange={(id) => setRrForm((f) => ({ ...f, channelId: id || '' }))}
                />
              </div>
              <div className="fa-field">
                <label>Embed Accent Color</label>
                <ColorPickerField
                  label="Embed accent color"
                  value={rrForm.color}
                  onChange={(hex) => setRrForm((f) => ({ ...f, color: hex }))}
                />
              </div>
              <div className="fa-field full">
                <label>Panel Title</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={256}
                  value={rrForm.title}
                  onChange={(e) => setRrForm((f) => ({ ...f, title: e.target.value }))}
                />
              </div>
              <div className="fa-field full">
                <label>Description</label>
                <textarea
                  className="fa-textarea"
                  rows={3}
                  maxLength={2000}
                  value={rrForm.description}
                  onChange={(e) => setRrForm((f) => ({ ...f, description: e.target.value }))}
                />
              </div>
              <div className="fa-field full">
                <label>Self-Assignable Roles (hierarchy-checked safe roles)</label>
                <MultiEntityPicker
                  type="role"
                  onlySafeRoles
                  items={meta.roles || []}
                  selectedIds={rrForm.roleIds}
                  onChange={(ids) => setRrForm((f) => ({ ...f, roleIds: ids }))}
                  placeholder="Search safe roles..."
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="blue-button">
                  <Send size={14} /> Deploy Reaction Role Panel
                </button>
              </div>
            </form>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">ACTIVE PANELS</div>
                <h3>Published Reaction Roles ({reactionRoles.length})</h3>
              </div>
            </div>
            {reactionRoles.length === 0 ? (
              <p className="fa-muted">No active reaction role panels found for this server.</p>
            ) : (
              <div className="fa-list">
                {reactionRoles.map((panel) => {
                  const chName = (meta.channels || []).find((c) => c.id === panel.channelId)?.name || panel.channelId;
                  const roleList = Array.isArray(panel.roles) ? panel.roles : Object.values(panel.roles || {});
                  return (
                    <div key={panel.messageId} className="fa-list-row">
                      <div>
                        <strong>#{chName}</strong> · <span className="fa-muted">{roleList.length} roles bound</span>
                        <div className="fa-muted" style={{ fontSize: 12 }}>Message ID: {panel.messageId}</div>
                      </div>
                      <button
                        type="button"
                        className="fa-pill-btn danger"
                        onClick={async () => {
                          await runAction('delete-reaction-role', { messageId: panel.messageId }, 'Reaction role panel removed');
                          reloadBundle();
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
        </div>
      )}

      {subTab === 'giveaways' && (
        <div className="fa-stack">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">LAUNCH LIVE GIVEAWAY</div>
                <h3>Start a Giveaway</h3>
              </div>
            </div>
            <form onSubmit={submitGiveaway} className="fa-form-grid">
              <div className="fa-field">
                <label>Giveaway Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={gwForm.channelId}
                  onChange={(id) => setGwForm((f) => ({ ...f, channelId: id || '' }))}
                />
              </div>
              <div className="fa-field">
                <label>Prize</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={256}
                  placeholder="Nitro Monthly, Steam Key..."
                  value={gwForm.prize}
                  onChange={(e) => setGwForm((f) => ({ ...f, prize: e.target.value }))}
                />
              </div>
              <div className="fa-field">
                <label>Duration (e.g. 30m, 2h, 3d)</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={16}
                  value={gwForm.duration}
                  onChange={(e) => setGwForm((f) => ({ ...f, duration: e.target.value }))}
                />
              </div>
              <div className="fa-field">
                <label>Winner Count (1–10)</label>
                <input
                  type="number"
                  className="fa-input"
                  min={1}
                  max={10}
                  value={gwForm.winners}
                  onChange={(e) => setGwForm((f) => ({ ...f, winners: Number(e.target.value) }))}
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="blue-button">
                  <Gift size={14} /> Launch Giveaway in Discord
                </button>
              </div>
            </form>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">ACTIVE &amp; RECENT</div>
                <h3>Giveaways ({giveaways.length})</h3>
              </div>
            </div>
            {giveaways.length === 0 ? (
              <p className="fa-muted">No giveaways tracked yet.</p>
            ) : (
              <div className="fa-list">
                {giveaways.map((gw) => {
                  const chName = (meta.channels || []).find((c) => c.id === gw.channelId)?.name || gw.channelId;
                  return (
                    <div key={gw.messageId} className="fa-list-row">
                      <div>
                        <strong>{gw.prize}</strong>{' '}
                        <span className={`fa-badge ${gw.ended ? '' : 'on'}`}>{gw.ended ? 'Ended' : 'Live'}</span>
                        <div className="fa-muted" style={{ fontSize: 12 }}>
                          #{chName} · {gw.winnerCount} winner(s) · {gw.participants?.length || 0} entries
                          {gw.endsAt ? ` · Ends ${new Date(gw.endsAt).toLocaleString()}` : ''}
                        </div>
                      </div>
                      <div className="fa-inline-group">
                        {!gw.ended && (
                          <button
                            type="button"
                            className="fa-pill-btn"
                            onClick={async () => {
                              await runAction('control-giveaway', { action: 'end', messageId: gw.messageId }, 'Giveaway ended');
                              reloadBundle();
                            }}
                          >
                            End Now
                          </button>
                        )}
                        {gw.ended && (
                          <button
                            type="button"
                            className="fa-pill-btn"
                            onClick={async () => {
                              await runAction('control-giveaway', { action: 'reroll', messageId: gw.messageId }, 'Rerolled giveaway winners');
                              reloadBundle();
                            }}
                          >
                            Reroll
                          </button>
                        )}
                        <button
                          type="button"
                          className="fa-pill-btn danger"
                          onClick={async () => {
                            await runAction('control-giveaway', { action: 'delete', messageId: gw.messageId }, 'Giveaway deleted');
                            reloadBundle();
                          }}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'birthdays' && (
        <div className="fa-stack">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">DAILY CELEBRATION SYNC</div>
                <h3>Birthday Announcements</h3>
              </div>
            </div>
            <div className="fa-form-grid">
              <div className="fa-field">
                <label>Birthday Announcement Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={guildConfig.birthdayChannelId}
                  onChange={(channelId) => patchConfig('birthdays', { birthdayChannelId: channelId }, 'Birthday channel updated')}
                />
              </div>
              <div className="fa-field">
                <label>Birthday Role (assigned on member birthday)</label>
                <RoleSelect
                  roles={meta.roles || []}
                  onlySafe
                  value={guildConfig.birthdayRoleId}
                  onChange={(roleId) => patchConfig('birthdays', { birthdayRoleId: roleId }, 'Birthday role updated')}
                />
              </div>
            </div>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">MEMBER BIRTHDAYS</div>
                <h3>Register or Remove Entry</h3>
              </div>
            </div>
            <form onSubmit={submitBirthday} className="fa-form-grid" style={{ marginBottom: 16 }}>
              <div className="fa-field">
                <label>Discord User ID</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={20}
                  placeholder="123456789012345678"
                  value={bdayForm.userId}
                  onChange={(e) => setBdayForm((f) => ({ ...f, userId: e.target.value }))}
                />
              </div>
              <div className="fa-field">
                <label>Month (1–12)</label>
                <input
                  type="number"
                  className="fa-input"
                  min={1}
                  max={12}
                  value={bdayForm.month}
                  onChange={(e) => setBdayForm((f) => ({ ...f, month: Number(e.target.value) }))}
                />
              </div>
              <div className="fa-field">
                <label>Day (1–31)</label>
                <input
                  type="number"
                  className="fa-input"
                  min={1}
                  max={31}
                  value={bdayForm.day}
                  onChange={(e) => setBdayForm((f) => ({ ...f, day: Number(e.target.value) }))}
                />
              </div>
              <div className="fa-field" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="blue-button">
                  <Plus size={14} /> Save Birthday
                </button>
              </div>
            </form>

            {birthdayEntries.length === 0 ? (
              <p className="fa-muted">No birthdays registered in this server.</p>
            ) : (
              <div className="fa-list">
                {birthdayEntries.slice(0, 50).map(([uid, info]) => (
                  <div key={uid} className="fa-list-row">
                    <div>
                      <strong>User {uid}</strong> · <span className="fa-muted">Month {info.month}, Day {info.day}</span>
                    </div>
                    <button
                      type="button"
                      className="fa-pill-btn danger"
                      onClick={async () => {
                        await runAction('delete-birthday', { userId: uid }, 'Birthday entry removed');
                        reloadBundle();
                      }}
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'counters' && (
        <div className="fa-split-grid">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">SERVER STATS COUNTERS</div>
                <h3>Live Channel Counters</h3>
              </div>
              <button
                type="button"
                className="fa-pill-btn"
                onClick={async () => {
                  await runAction('manage-counter', { action: 'refresh' }, 'Refreshed all stat counter channels');
                  reloadBundle();
                }}
              >
                <RefreshCw size={13} /> Refresh Now
              </button>
            </div>

            <form onSubmit={createCounter} className="fa-form-grid" style={{ marginBottom: 16 }}>
              <div className="fa-field">
                <label>Stat Metric</label>
                <CustomSelect
                  value={counterForm.type}
                  onChange={(val) => setCounterForm((f) => ({ ...f, type: val || 'members' }))}
                  options={[
                    { value: 'members', label: 'Total Members' },
                    { value: 'members_only', label: 'Human Members Only' },
                    { value: 'bots', label: 'Bot Count' },
                  ]}
                />
              </div>
              <div className="fa-field">
                <label>Channel Type</label>
                <CustomSelect
                  value={counterForm.channelType}
                  onChange={(val) => setCounterForm((f) => ({ ...f, channelType: val || 'voice' }))}
                  options={[
                    { value: 'voice', label: 'Voice Channel (Locked)', prefix: '🔊' },
                    { value: 'text', label: 'Text Channel', prefix: '#' },
                  ]}
                />
              </div>
              <div className="fa-field full">
                <label>Optional Parent Category</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="category"
                  value={counterForm.categoryId}
                  placeholder="Top of server list"
                  onChange={(id) => setCounterForm((f) => ({ ...f, categoryId: id || '' }))}
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="blue-button">
                  <Plus size={14} /> Create Live Counter Channel
                </button>
              </div>
            </form>

            {counters.length === 0 ? (
              <p className="fa-muted">No active stat counters configured.</p>
            ) : (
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
                          reloadBundle();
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
                <div className="eyebrow">DYNAMIC VOICE LOBBIES</div>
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
                <small className="fa-muted">Supports {'{user}'} and {'{username}'}</small>
              </div>
              <div className="fa-field">
                <label>Default User Limit (0 = unlimited)</label>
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
                  placeholder="Search voice channels..."
                  onChange={(ids) => setJtcForm((f) => ({ ...f, triggerChannels: ids }))}
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="blue-button">Save &amp; Sync JTC Cache</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {subTab === 'custom-commands' && (
        <div className="fa-stack">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">PREFIX TRIGGER BUILDER</div>
                <h3>Add Custom Command</h3>
              </div>
            </div>
            <form onSubmit={addCustomCommand} className="fa-form-grid">
              <div className="fa-field">
                <label>Trigger (used after {guildConfig.prefix || '!'})</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={32}
                  placeholder="rules"
                  value={cmdForm.trigger}
                  onChange={(e) => setCmdForm((f) => ({ ...f, trigger: e.target.value }))}
                />
              </div>
              <div className="fa-field">
                <label>Cooldown (seconds)</label>
                <input
                  type="number"
                  className="fa-input"
                  min={0}
                  max={3600}
                  value={cmdForm.cooldownSec}
                  onChange={(e) => setCmdForm((f) => ({ ...f, cooldownSec: Number(e.target.value) }))}
                />
              </div>
              <div className="fa-field full">
                <label>Plain Text Response (supports {'{user}'}, {'{username}'}, {'{server}'}, {'{memberCount}'})</label>
                <textarea
                  className="fa-textarea"
                  rows={2}
                  maxLength={2000}
                  value={cmdForm.response}
                  onChange={(e) => setCmdForm((f) => ({ ...f, response: e.target.value }))}
                />
              </div>
              <div className="fa-field">
                <label>Optional Embed Title</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={256}
                  value={cmdForm.embedTitle}
                  onChange={(e) => setCmdForm((f) => ({ ...f, embedTitle: e.target.value }))}
                />
              </div>
              <div className="fa-field">
                <label>Embed Color</label>
                <ColorPickerField
                  label="Custom embed color"
                  value={cmdForm.embedColor}
                  onChange={(hex) => setCmdForm((f) => ({ ...f, embedColor: hex }))}
                />
              </div>
              <div className="fa-field full">
                <label>Optional Embed Description</label>
                <textarea
                  className="fa-textarea"
                  rows={2}
                  maxLength={2000}
                  value={cmdForm.embedDescription}
                  onChange={(e) => setCmdForm((f) => ({ ...f, embedDescription: e.target.value }))}
                />
              </div>
              <div className="fa-field full">
                <label>Allowed Roles (empty = everyone)</label>
                <MultiEntityPicker
                  type="role"
                  items={meta.roles || []}
                  selectedIds={cmdForm.allowedRoles}
                  placeholder="Restrict to roles..."
                  onChange={(ids) => setCmdForm((f) => ({ ...f, allowedRoles: ids }))}
                />
              </div>
              <div className="fa-field full fa-toggle-row">
                <div>
                  <b>Delete Trigger Message</b>
                  <p>Automatically delete the user&apos;s command message after replying.</p>
                </div>
                <ToggleSwitch
                  label="Delete Trigger"
                  checked={cmdForm.deleteTrigger}
                  onChange={(val) => setCmdForm((f) => ({ ...f, deleteTrigger: val }))}
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="blue-button">
                  <Plus size={14} /> Add Custom Command
                </button>
              </div>
            </form>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">ACTIVE TRIGGERS</div>
                <h3>Server Custom Commands ({customCommands.length})</h3>
              </div>
            </div>
            {customCommands.length === 0 ? (
              <p className="fa-muted">No custom commands created yet.</p>
            ) : (
              <div className="fa-list">
                {customCommands.map((cmd) => (
                  <div key={cmd.id} className="fa-list-row">
                    <div>
                      <strong>{guildConfig.prefix || '!'}{cmd.trigger}</strong>
                      <div className="fa-muted" style={{ fontSize: 12 }}>
                        {cmd.response || cmd.embedTitle || cmd.embedDescription}
                      </div>
                    </div>
                    <div className="fa-inline-group">
                      <ToggleSwitch
                        label={`Toggle ${cmd.trigger}`}
                        checked={cmd.enabled !== false}
                        onChange={(val) => {
                          const next = customCommands.map((c) => (c.id === cmd.id ? { ...c, enabled: val } : c));
                          patchConfig('custom_commands', { customCommands: next }, `${cmd.trigger} ${val ? 'enabled' : 'disabled'}`);
                        }}
                      />
                      <button
                        type="button"
                        className="fa-pill-btn danger"
                        onClick={() => {
                          const next = customCommands.filter((c) => c.id !== cmd.id);
                          patchConfig('custom_commands', { customCommands: next }, `Deleted ${cmd.trigger}`);
                        }}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'logging-verify' && (
        <div className="fa-split-grid">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">AUDIT &amp; EVENT LOGS</div>
                <h3>Server Logging</h3>
              </div>
              <ToggleSwitch
                label="Enable Logging"
                checked={Boolean(logging.enabled)}
                onChange={(val) =>
                  patchConfig('logging', { logging: { ...logging, enabled: val } }, `Logging ${val ? 'enabled' : 'disabled'}`)
                }
              />
            </div>

            <div className="fa-form-grid">
              <div className="fa-field">
                <label>Audit Log Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={logging.channels?.audit}
                  onChange={(id) =>
                    patchConfig(
                      'logging',
                      { logging: { ...logging, channels: { ...(logging.channels || {}), audit: id } } },
                      'Audit log channel updated'
                    )
                  }
                />
              </div>
              <div className="fa-field">
                <label>Reports Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={logging.channels?.reports}
                  onChange={(id) =>
                    patchConfig(
                      'logging',
                      { logging: { ...logging, channels: { ...(logging.channels || {}), reports: id } } },
                      'Reports log channel updated'
                    )
                  }
                />
              </div>
              <div className="fa-field full">
                <label>Ignored Channels</label>
                <MultiEntityPicker
                  type="channel"
                  items={(meta.channels || []).filter((c) => c.isText)}
                  selectedIds={logging.ignore?.channels || []}
                  onChange={(ids) =>
                    patchConfig(
                      'logging',
                      { logging: { ...logging, ignore: { ...(logging.ignore || {}), channels: ids } } },
                      'Ignored log channels updated'
                    )
                  }
                />
              </div>
            </div>

            <div className="fa-list" style={{ marginTop: 14 }}>
              {LOG_EVENT_LABELS.map((ev) => {
                const enabled = logging.enabledEvents?.[ev.key] !== false;
                return (
                  <div key={ev.key} className="fa-list-row">
                    <span>{ev.label}</span>
                    <ToggleSwitch
                      label={ev.label}
                      checked={enabled}
                      onChange={(val) =>
                        patchConfig(
                          'logging',
                          {
                            logging: {
                              ...logging,
                              enabledEvents: { ...(logging.enabledEvents || {}), [ev.key]: val },
                            },
                          },
                          `${ev.label} logging ${val ? 'enabled' : 'disabled'}`
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">MEMBER VERIFICATION</div>
                <h3>Verification Gate</h3>
              </div>
              <ToggleSwitch
                label="Verification Enabled"
                checked={Boolean(verification.enabled)}
                onChange={(val) =>
                  patchConfig(
                    'verification',
                    { verification: { ...verification, enabled: val } },
                    `Verification ${val ? 'enabled' : 'disabled'}`
                  )
                }
              />
            </div>

            <form onSubmit={deployVerification} className="fa-form-grid">
              <div className="fa-field">
                <label>Verification Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={verifyForm.channelId}
                  onChange={(id) => setVerifyForm((f) => ({ ...f, channelId: id || '' }))}
                />
              </div>
              <div className="fa-field">
                <label>Verified Role (safe role)</label>
                <RoleSelect
                  roles={meta.roles || []}
                  onlySafe
                  value={verifyForm.roleId}
                  onChange={(id) => setVerifyForm((f) => ({ ...f, roleId: id || '' }))}
                />
              </div>
              <div className="fa-field">
                <label>Button Label</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={80}
                  value={verifyForm.buttonText}
                  onChange={(e) => setVerifyForm((f) => ({ ...f, buttonText: e.target.value }))}
                />
              </div>
              <div className="fa-field full">
                <label>Verification Prompt</label>
                <textarea
                  className="fa-textarea"
                  rows={3}
                  maxLength={2000}
                  value={verifyForm.message}
                  onChange={(e) => setVerifyForm((f) => ({ ...f, message: e.target.value }))}
                />
              </div>
              <div className="fa-field full">
                <button type="submit" className="blue-button">
                  <Send size={14} /> Deploy Verification Panel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
