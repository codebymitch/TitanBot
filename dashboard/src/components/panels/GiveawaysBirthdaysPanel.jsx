import React, { useState } from 'react';
import { Cake, Gift, Plus, Trash2 } from 'lucide-react';
import {
  ChannelSelect,
  ModuleHeader,
  RoleSelect,
  SegmentedTabs,
  SettingRow,
  SettingsCard,
} from '../UiPrimitives';

export default function GiveawaysBirthdaysPanel({ bundle, patchConfig, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const giveaways = bundle?.giveaways || [];
  const birthdays = bundle?.birthdays || {};

  const [subTab, setSubTab] = useState('giveaways');
  const [formErr, setFormErr] = useState('');

  const [gwForm, setGwForm] = useState({
    channelId: '',
    prize: '',
    duration: '1h',
    winners: 1,
  });

  const [bdayForm, setBdayForm] = useState({
    userId: '',
    month: 1,
    day: 1,
  });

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
      `Giveaway launched for "${gwForm.prize.trim()}"`
    );
    setGwForm((f) => ({ ...f, prize: '' }));
    reloadBundle?.();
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
    reloadBundle?.();
  }

  const birthdayEntries = Object.entries(birthdays || {});

  const isPro = Boolean(bundle?.entitlement?.isPro);
  const activeGiveawaysCount = giveaways.filter((g) => !g.ended && (!g.endsAt || Number(g.endsAt) > Date.now())).length;

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Gift}
        title="Giveaways & Birthdays"
        docsSlug="events-community"
        description="Launch interactive giveaways, reroll winners, and automate birthday announcements."
        helpText="Giveaways post directly to Discord with an interactive Join button. Birthdays celebrate members automatically each morning."
        rightSlot={
          <span className={`fa-plan-cap-pill ${isPro ? 'is-pro' : ''}`}>
            {isPro ? 'Pro • Unlimited Active Giveaways' : `Free Plan: ${activeGiveawaysCount} / 3 active giveaways`}
          </span>
        }
      />

      <SegmentedTabs
        activeTab={subTab}
        onChange={(next) => {
          setFormErr('');
          setSubTab(next);
        }}
        tabs={[
          { key: 'giveaways', label: 'Giveaways', icon: Gift, badge: giveaways.length },
          { key: 'birthdays', label: 'Birthdays', icon: Cake, badge: birthdayEntries.length },
        ]}
      />

      {formErr && <p className="fa-field-error fa-shake-error" style={{ marginBottom: 14 }}>{formErr}</p>}

      {subTab === 'giveaways' && (
        <div className="fa-stack">
          <SettingsCard title="Start a Giveaway" description="Create and post a live giveaway embed with an Enter button.">
            <form onSubmit={submitGiveaway}>
              <SettingRow title="Giveaway Channel" description="Text channel where members can enter.">
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={gwForm.channelId}
                  onChange={(id) => {
                    setGwForm((f) => ({ ...f, channelId: id || '' }));
                    setFormErr('');
                  }}
                />
              </SettingRow>

              <SettingRow title="Prize" description="Reward description shown on the giveaway card.">
                <input
                  type="text"
                  className="fa-input sapphire-compact-input"
                  maxLength={256}
                  placeholder="Nitro Monthly, Game Key..."
                  value={gwForm.prize}
                  onChange={(e) => {
                    setGwForm((f) => ({ ...f, prize: e.target.value }));
                    setFormErr('');
                  }}
                />
              </SettingRow>

              <SettingRow title="Duration & Winners" description="Duration (e.g. 30m, 2h, 3d) and number of winners (1–10).">
                <div className="sapphire-inline-controls">
                  <input
                    type="text"
                    className="fa-input sapphire-number-input"
                    maxLength={16}
                    value={gwForm.duration}
                    onChange={(e) => setGwForm((f) => ({ ...f, duration: e.target.value }))}
                  />
                  <input
                    type="number"
                    className="fa-input sapphire-number-input"
                    min={1}
                    max={10}
                    value={gwForm.winners}
                    onChange={(e) => setGwForm((f) => ({ ...f, winners: Number(e.target.value) }))}
                  />
                  <button type="submit" className="sapphire-blue-btn sapphire-3d-btn">
                    <Gift size={14} /> Launch Giveaway
                  </button>
                </div>
              </SettingRow>
            </form>
          </SettingsCard>

          <SettingsCard title={`Active & Recent Giveaways (${giveaways.length})`} description="End, reroll, or delete tracked giveaways.">
            <div style={{ padding: '20px 24px' }}>
              {giveaways.length === 0 ? (
                <p className="fa-muted" style={{ fontSize: 14 }}>No giveaways tracked yet.</p>
              ) : (
                <div className="fa-list">
                  {giveaways.map((gw) => {
                    const chName = (meta.channels || []).find((c) => c.id === gw.channelId)?.name || gw.channelId;
                    return (
                      <div key={gw.messageId} className="fa-list-row">
                        <div>
                          <strong>{gw.prize}</strong>{' '}
                          <span className={`fa-badge ${gw.ended ? '' : 'on'}`}>{gw.ended ? 'Ended' : 'Live'}</span>
                          <div className="fa-muted" style={{ fontSize: 12.5 }}>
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
                                reloadBundle?.();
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
                                await runAction('control-giveaway', { action: 'reroll', messageId: gw.messageId }, 'Giveaway winners rerolled');
                                reloadBundle?.();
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
                              reloadBundle?.();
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
            </div>
          </SettingsCard>
        </div>
      )}

      {subTab === 'birthdays' && (
        <div className="fa-stack">
          <SettingsCard title="Birthday Announcements" description="Pick where birthday shoutouts are posted and which role to grant for the day.">
            <SettingRow title="Birthday Channel" description="Channel for daily birthday celebrations.">
              <ChannelSelect
                channels={meta.channels || []}
                filter="text"
                value={guildConfig.birthdayChannelId}
                onChange={(channelId) => patchConfig('birthdays', { birthdayChannelId: channelId }, 'Birthday channel updated')}
              />
            </SettingRow>

            <SettingRow title="Birthday Role" description="Temporary celebratory role given on a member's birthday.">
              <RoleSelect
                roles={meta.roles || []}
                onlySafe
                value={guildConfig.birthdayRoleId}
                onChange={(roleId) => patchConfig('birthdays', { birthdayRoleId: roleId }, 'Birthday role updated')}
              />
            </SettingRow>
          </SettingsCard>

          <SettingsCard title={`Member Birthdays (${birthdayEntries.length})`} description="Add or remove stored member birthday dates.">
            <form onSubmit={submitBirthday}>
              <SettingRow title="Register Birthday" description="Enter a member's Discord User ID, Month (1–12), and Day (1–31).">
                <div className="sapphire-inline-controls">
                  <input
                    type="text"
                    className="fa-input sapphire-compact-input"
                    style={{ width: 170 }}
                    maxLength={20}
                    placeholder="Discord User ID"
                    value={bdayForm.userId}
                    onChange={(e) => setBdayForm((f) => ({ ...f, userId: e.target.value }))}
                  />
                  <input
                    type="number"
                    className="fa-input sapphire-number-input"
                    style={{ width: 72 }}
                    min={1}
                    max={12}
                    value={bdayForm.month}
                    onChange={(e) => setBdayForm((f) => ({ ...f, month: Number(e.target.value) }))}
                  />
                  <input
                    type="number"
                    className="fa-input sapphire-number-input"
                    style={{ width: 72 }}
                    min={1}
                    max={31}
                    value={bdayForm.day}
                    onChange={(e) => setBdayForm((f) => ({ ...f, day: Number(e.target.value) }))}
                  />
                  <button type="submit" className="sapphire-blue-btn sapphire-3d-btn">
                    <Plus size={14} /> Save
                  </button>
                </div>
              </SettingRow>
            </form>

            <div style={{ padding: '18px 24px' }}>
              {birthdayEntries.length === 0 ? (
                <p className="fa-muted" style={{ fontSize: 14 }}>No birthdays registered in this server.</p>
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
                          reloadBundle?.();
                        }}
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SettingsCard>
        </div>
      )}
    </div>
  );
}
