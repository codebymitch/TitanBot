import React, { useMemo, useState } from 'react';
import { BarChart3, LayoutGrid, Mic, Plus, RefreshCw, Trash2 } from 'lucide-react';
import OneClickSetupBanner from '../OneClickSetupBanner';
import {
  ChannelSelect,
  CustomSelect,
  InlinePillPicker,
  ModuleHeader,
  SettingRow,
  SettingsCard,
  SquashToggle,
  UnsavedChangesBar,
} from '../UiPrimitives';

const CHANNEL_LOCK_SLOTS = [
  { key: 'welcomeChannelId', label: 'Welcome Channel', desc: 'Dedicated channel for member welcome greetings.' },
  { key: 'rulesChannelId', label: 'Rules Channel', desc: 'Channel where server rules embeds are kept.' },
  { key: 'boostsChannelId', label: 'Boosts Channel', desc: 'Channel for server boost thank-you messages.' },
  { key: 'levelChannelId', label: 'Level & Rank Channel', desc: 'Commands like /rank and /leaderboard stay in this channel.' },
  { key: 'selfrolesChannelId', label: 'Self-Roles Channel', desc: 'Reaction role menus and self-assignable role panels.' },
  { key: 'birthdaysChannelId', label: 'Birthdays Channel', desc: 'Automated daily birthday celebrations.' },
  { key: 'economyChannelId', label: 'Economy Channel', desc: 'Currency commands such as /balance, /daily, and /work.' },
  { key: 'crimeChannelId', label: 'Crime & Bail Channel', desc: 'Crime, heist, and jail bail commands.' },
  { key: 'casinoChannelId', label: 'Casino Floor Channel', desc: 'Blackjack, roulette, slots, and casino games.' },
  { key: 'gamesChannelId', label: 'Mini-Games Channel', desc: 'Mini-games and community duel commands.' },
  { key: 'puzzleChannelId', label: 'Puzzle Arena Channel', desc: 'Wordle, trivia, and puzzle challenges.' },
  { key: 'partyChannelId', label: 'Party & Trivia Channel', desc: 'Group party games and voice trivia.' },
  { key: 'eventsChannelId', label: 'Events & Polls Channel', desc: 'Community polls and event signups.' },
  { key: 'giveawaysChannelId', label: 'Giveaways Channel', desc: 'Active giveaway announcements and draws.' },
  { key: 'ticketChannelId', label: 'Ticket Panel Channel', desc: 'Channel hosting the Open Ticket button.' },
  { key: 'transcriptsChannelId', label: 'Transcripts Channel', desc: 'Archive channel for closed ticket logs.' },
  { key: 'staffChannelId', label: 'Staff / Mod Channel', desc: 'Private staff notifications and reports.' },
  { key: 'modLogsChannelId', label: 'Moderation Logs Channel', desc: 'Record of warnings, timeouts, kicks, and bans.' },
  { key: 'memberLogsChannelId', label: 'Member Logs Channel', desc: 'Member joins, leaves, and role updates.' },
  { key: 'musicChannelId', label: 'Music Commands Channel', desc: 'Dedicated text channel for music queue controls.' },
];

export default function LayoutSetupPanel({ bundle, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const locks = bundle?.channelLocks || {};
  const counters = bundle?.counters || [];
  const jtcConfig = bundle?.jtcConfig || {};

  const initialLocks = useMemo(() => {
    const init = { enforceChannels: locks.enforceChannels !== false };
    for (const s of CHANNEL_LOCK_SLOTS) {
      init[s.key] = locks[s.key] || null;
    }
    return init;
  }, [locks]);

  const initialJtc = useMemo(
    () => ({
      enabled: Boolean(jtcConfig.enabled),
      channelNameTemplate: jtcConfig.channelNameTemplate || "{user}'s Channel",
      userLimit: Number(jtcConfig.userLimit ?? 0),
      bitrate: Number(jtcConfig.bitrate ?? 64000),
      triggerChannels: jtcConfig.triggerChannels || [],
    }),
    [jtcConfig]
  );

  const [lockDraft, setLockDraft] = useState(initialLocks);
  const [jtcForm, setJtcForm] = useState(initialJtc);
  const [saving, setSaving] = useState(false);

  const [counterForm, setCounterForm] = useState({
    type: 'members',
    channelType: 'voice',
    categoryId: '',
  });
  const [newChannelForm, setNewChannelForm] = useState({
    name: '',
    type: 'text',
    parentId: '',
  });
  const [creatingChannel, setCreatingChannel] = useState(false);

  const locksDirty = useMemo(
    () => JSON.stringify(lockDraft) !== JSON.stringify(initialLocks),
    [lockDraft, initialLocks]
  );
  const jtcDirty = useMemo(
    () => JSON.stringify(jtcForm) !== JSON.stringify(initialJtc),
    [jtcForm, initialJtc]
  );
  const dirty = locksDirty || jtcDirty;

  async function saveLocks(next = lockDraft) {
    await runAction('update-channel-locks', next, 'Channel layout settings saved');
    reloadBundle?.();
  }

  async function saveJtc(next = jtcForm) {
    await runAction(
      'update-jtc',
      {
        enabled: next.enabled,
        channelNameTemplate: next.channelNameTemplate.trim() || "{user}'s Channel",
        userLimit: Number(next.userLimit) || 0,
        bitrate: Number(next.bitrate) || 64000,
        triggerChannels: next.triggerChannels,
      },
      'Join-to-Create voice channel updated'
    );
    reloadBundle?.();
  }

  async function handleSaveAll() {
    setSaving(true);
    try {
      if (locksDirty) await saveLocks(lockDraft);
      if (jtcDirty) await saveJtc(jtcForm);
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setLockDraft(initialLocks);
    setJtcForm(initialJtc);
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
      'Live counter channel created'
    );
    reloadBundle?.();
  }

  async function createNewChannel(e) {
    e.preventDefault();
    if (!newChannelForm.name.trim()) return;
    setCreatingChannel(true);
    try {
      await runAction(
        'create-channel',
        {
          name: newChannelForm.name.trim().slice(0, 100),
          type: newChannelForm.type,
          parentId: newChannelForm.type === 'category' ? null : newChannelForm.parentId || null,
        },
        `Created ${newChannelForm.type} channel "${newChannelForm.name.trim()}"`
      );
      setNewChannelForm({ name: '', type: 'text', parentId: '' });
      reloadBundle?.();
    } finally {
      setCreatingChannel(false);
    }
  }

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={LayoutGrid}
        title="Layout & 1-Click Setup"
        description="Map any user-made or bot-made channel, create new channels or categories, and configure Join-to-Create voice rooms."
        helpText="Map each feature to any existing server channel or create brand-new channels directly from here."
      />

      <OneClickSetupBanner scope="all" runAction={runAction} reloadBundle={reloadBundle} />

      <div className="fa-stack">
        <SettingsCard
          title="Create Channel or Category"
          description="Spin up a new text channel, voice lounge, or category directly in your Discord server."
        >
          <SettingRow
            title="New Channel Details"
            description="Choose a name, channel type, and optional parent category."
            stack
          >
            <form onSubmit={createNewChannel} className="sapphire-inline-create-box">
              <input
                type="text"
                className="fa-input sapphire-compact-input"
                placeholder="channel-name"
                maxLength={100}
                value={newChannelForm.name}
                onChange={(e) => setNewChannelForm((f) => ({ ...f, name: e.target.value }))}
              />
              <CustomSelect
                value={newChannelForm.type}
                onChange={(val) => setNewChannelForm((f) => ({ ...f, type: val || 'text' }))}
                options={[
                  { value: 'text', label: 'Text Channel', prefix: '#' },
                  { value: 'voice', label: 'Voice Channel', prefix: '🔊' },
                  { value: 'category', label: 'Category', prefix: '📁' },
                ]}
              />
              {newChannelForm.type !== 'category' && (
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="category"
                  value={newChannelForm.parentId}
                  placeholder="Top of server"
                  onChange={(id) => setNewChannelForm((f) => ({ ...f, parentId: id || '' }))}
                />
              )}
              <button type="submit" className="sapphire-blue-btn sapphire-3d-btn" disabled={creatingChannel}>
                <Plus size={14} /> {creatingChannel ? 'Creating...' : 'Create'}
              </button>
            </form>
          </SettingRow>
        </SettingsCard>
        <SettingsCard
          title="Join-to-Create Voice Lounges"
          description="Automatically spin up private temporary voice channels when members join a trigger channel."
          action={
            <SquashToggle
              label="Enable Join-to-Create"
              checked={jtcForm.enabled}
              onChange={(val) => {
                const next = { ...jtcForm, enabled: val };
                setJtcForm(next);
                saveJtc(next);
              }}
            />
          }
        >
          <SettingRow
            title="Channel Name Template"
            description="Supports {user} for the creator's display name."
          >
            <input
              type="text"
              className="fa-input sapphire-compact-input"
              maxLength={100}
              value={jtcForm.channelNameTemplate}
              onChange={(e) => setJtcForm((f) => ({ ...f, channelNameTemplate: e.target.value }))}
            />
          </SettingRow>

          <SettingRow
            title="User Limit"
            description="Maximum members allowed per temporary room (0 = unlimited)."
          >
            <input
              type="number"
              className="fa-input sapphire-number-input"
              min={0}
              max={99}
              value={jtcForm.userLimit}
              onChange={(e) => setJtcForm((f) => ({ ...f, userLimit: Number(e.target.value) }))}
            />
          </SettingRow>

          <SettingRow
            title="Voice Bitrate (bps)"
            description="Audio quality for created channels (e.g. 64000 or 96000)."
          >
            <input
              type="number"
              className="fa-input sapphire-number-input"
              min={8000}
              max={384000}
              step={1000}
              value={jtcForm.bitrate}
              onChange={(e) => setJtcForm((f) => ({ ...f, bitrate: Number(e.target.value) }))}
            />
          </SettingRow>

          <SettingRow
            title="Trigger Voice Channels"
            description="Members joining any selected voice channel get moved into their own temporary room."
            stack
          >
            <InlinePillPicker
              type="channel"
              items={(meta.channels || []).filter((c) => c.isVoice)}
              selectedIds={jtcForm.triggerChannels}
              maxItems={10}
              placeholder="Search voice channels..."
              emptyText="No trigger voice channels selected"
              onChange={(ids) => setJtcForm((f) => ({ ...f, triggerChannels: ids }))}
            />
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Live Stat Counter Channels"
          description="Show live member and bot counts directly in your server channel list."
          action={
            <button
              type="button"
              className="sapphire-ghost-btn"
              onClick={async () => {
                await runAction('manage-counter', { action: 'refresh' }, 'Stat counter channels refreshed');
                reloadBundle?.();
              }}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          }
        >
          <SettingRow
            title="Metric to Display"
            description="Choose whether the channel displays total members, humans, or bots."
          >
            <CustomSelect
              value={counterForm.type}
              onChange={(val) => setCounterForm((f) => ({ ...f, type: val || 'members' }))}
              options={[
                { value: 'members', label: 'Total Members' },
                { value: 'members_only', label: 'Human Members' },
                { value: 'bots', label: 'Bot Count' },
              ]}
            />
          </SettingRow>

          <SettingRow
            title="Channel Style & Category"
            description="Locked voice channels are recommended for clean read-only counters."
          >
            <div className="sapphire-inline-controls">
              <CustomSelect
                value={counterForm.channelType}
                onChange={(val) => setCounterForm((f) => ({ ...f, channelType: val || 'voice' }))}
                options={[
                  { value: 'voice', label: 'Voice Channel', prefix: '🔊' },
                  { value: 'text', label: 'Text Channel', prefix: '#' },
                ]}
              />
              <ChannelSelect
                channels={meta.channels || []}
                filter="category"
                value={counterForm.categoryId}
                placeholder="Top of server"
                onChange={(id) => setCounterForm((f) => ({ ...f, categoryId: id || '' }))}
              />
              <button
                type="button"
                className="sapphire-blue-btn sapphire-3d-btn"
                onClick={createCounter}
              >
                <Plus size={14} strokeWidth={2} /> Create
              </button>
            </div>
          </SettingRow>

          {counters.length > 0 && (
            <SettingRow
              title="Active Counter Channels"
              description="Remove any stat counter channel you no longer need."
              stack
            >
              <div className="fa-list" style={{ width: '100%' }}>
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
                          await runAction('manage-counter', { action: 'delete', counterId: c.id }, 'Counter channel deleted');
                          reloadBundle?.();
                        }}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </div>
                  );
                })}
              </div>
            </SettingRow>
          )}
        </SettingsCard>

        <SettingsCard
          title="Channel Locks & Feature Routing"
          description="Keep games, economy, tickets, and logs confined to their dedicated channels."
          action={
            <SquashToggle
              label="Enforce Dedicated Channels"
              checked={lockDraft.enforceChannels}
              onChange={(val) => {
                const next = { ...lockDraft, enforceChannels: val };
                setLockDraft(next);
                saveLocks(next);
              }}
            />
          }
        >
          {CHANNEL_LOCK_SLOTS.map((slot) => (
            <SettingRow key={slot.key} title={slot.label} description={slot.desc}>
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={lockDraft[slot.key]}
                placeholder="Not locked"
                onChange={(id) => setLockDraft((prev) => ({ ...prev, [slot.key]: id }))}
              />
            </SettingRow>
          ))}
        </SettingsCard>
      </div>

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        onReset={handleReset}
        onSave={handleSaveAll}
      />
    </div>
  );
}
