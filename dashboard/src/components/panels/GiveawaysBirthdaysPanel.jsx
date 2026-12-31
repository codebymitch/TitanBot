import React, { useState } from 'react';
import { Cake, Gift, Plus, Trash2 } from 'lucide-react';
import { ChannelSelect, RoleSelect } from '../UiPrimitives';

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
      `Launched giveaway for "${gwForm.prize.trim()}"`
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

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">GIVEAWAYS &amp; BIRTHDAYS</div>
        <h2>Community drops &amp; <em>celebrations.</em></h2>
        <p>Launch Discord giveaways, reroll or end active drops, and configure automated member birthday announcements.</p>
      </div>

      <div className="fa-subtabs">
        <button type="button" className={subTab === 'giveaways' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('giveaways'); }}>
          <Gift size={13} /> Giveaways ({giveaways.length})
        </button>
        <button type="button" className={subTab === 'birthdays' ? 'active' : ''} onClick={() => { setFormErr(''); setSubTab('birthdays'); }}>
          <Cake size={13} /> Birthdays ({birthdayEntries.length})
        </button>
      </div>

      {formErr && <p className="fa-field-error" style={{ marginBottom: 14 }}>{formErr}</p>}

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
                <button type="submit" className="sapphire-blue-btn">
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
              <p className="fa-muted" style={{ fontSize: 13 }}>No giveaways tracked yet.</p>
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
                              await runAction('control-giveaway', { action: 'reroll', messageId: gw.messageId }, 'Rerolled giveaway winners');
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
                <label>Birthday Role</label>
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
                <button type="submit" className="sapphire-blue-btn">
                  <Plus size={14} /> Save Birthday
                </button>
              </div>
            </form>

            {birthdayEntries.length === 0 ? (
              <p className="fa-muted" style={{ fontSize: 13 }}>No birthdays registered in this server.</p>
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
          </section>
        </div>
      )}
    </div>
  );
}
