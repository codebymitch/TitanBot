import React, { useState } from 'react';
import { Activity, ArrowRight, BarChart3, Music, ShieldCheck, Terminal, Ticket, Users } from 'lucide-react';
import { RoleSelect } from '../UiPrimitives';

export default function OverviewPanel({ bundle, setTab, patchConfig }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const ticketStats = bundle?.ticketStats || {};
  const modCases = bundle?.modCases || { total: 0, items: [] };
  const cmdAccess = bundle?.commandAccess || {};
  const [prefixDraft, setPrefixDraft] = useState(guildConfig.prefix || '!');
  const [prefixErr, setPrefixErr] = useState('');

  function savePrefix(e) {
    e.preventDefault();
    const trimmed = prefixDraft.trim();
    if (!trimmed || trimmed.length > 10) {
      setPrefixErr('Prefix must be 1–10 characters.');
      return;
    }
    setPrefixErr('');
    patchConfig('general', { prefix: trimmed }, `Prefix updated to "${trimmed}"`);
  }

  return (
    <div className="dash-content">
      <div className="dash-hero">
        <div>
          <div className="eyebrow">CONTROL CENTER</div>
          <h2>
            {meta.guild?.name || 'Your server'}
            <br />
            <em>is live-synced.</em>
          </h2>
          <p>
            Every setting and panel change updates PostgreSQL and refreshes FallenAngel&apos;s live
            Discord cache instantly — zero restarts required.
          </p>
        </div>
        <div className="live-card">
          <span className="live-ring" />
          <div>
            <b>Bot connected live</b>
            <small>
              {meta.channels?.length || 0} channels · {meta.roles?.length || 0} roles cached
            </small>
          </div>
        </div>
      </div>

      <div className="metrics">
        <div className="metric">
          <small>MEMBERS</small>
          <b>{meta.guild?.memberCount?.toLocaleString?.() || '—'}</b>
          <span>Auto-Mod {guildConfig.automod?.enabled ? 'Active' : 'Standby'}</span>
        </div>
        <div className="metric">
          <small>OPEN TICKETS</small>
          <b>{ticketStats.openCount ?? 0}</b>
          <span>{ticketStats.closedCount ?? 0} closed total</span>
        </div>
        <div className="metric">
          <small>COMMANDS ACTIVE</small>
          <b>{cmdAccess.enabledTotal ?? 0}/{cmdAccess.totalCommands ?? 0}</b>
          <span>{modCases.total ?? 0} mod cases logged</span>
        </div>
      </div>

      <section className="fa-card" style={{ marginTop: 28 }}>
        <div className="fa-card-head">
          <div>
            <div className="eyebrow">CORE SERVER SETTINGS</div>
            <h3>Prefix &amp; Staff Roles</h3>
          </div>
        </div>
        <div className="fa-form-grid">
          <form onSubmit={savePrefix} className="fa-field">
            <label>Command Prefix</label>
            <div className="fa-inline-group">
              <input
                type="text"
                className="fa-input"
                maxLength={10}
                value={prefixDraft}
                onChange={(e) => setPrefixDraft(e.target.value)}
              />
              <button type="submit" className="blue-button small">Save</button>
            </div>
            {prefixErr && <span className="fa-field-error">{prefixErr}</span>}
          </form>

          <div className="fa-field">
            <label>Moderator Role (allows mod commands)</label>
            <RoleSelect
              roles={meta.roles || []}
              value={guildConfig.modRole}
              placeholder="No dedicated mod role"
              onChange={(roleId) => patchConfig('general', { modRole: roleId }, 'Moderator role updated')}
            />
          </div>

          <div className="fa-field">
            <label>Admin Role</label>
            <RoleSelect
              roles={meta.roles || []}
              value={guildConfig.adminRole}
              placeholder="No dedicated admin role"
              onChange={(roleId) => patchConfig('general', { adminRole: roleId }, 'Admin role updated')}
            />
          </div>
        </div>
      </section>

      <div className="control-head">
        <div className="eyebrow">MODULES</div>
        <h3>Jump to a module</h3>
      </div>

      <div className="module-grid">
        <button type="button" className="module-card" onClick={() => setTab('moderation')}>
          <span><ShieldCheck size={20} /></span>
          <div><b>Moderation &amp; Auto-Mod</b><p>Anti-spam, bad words, raid protection, mod actions &amp; cases.</p></div>
          <ArrowRight size={16} />
        </button>
        <button type="button" className="module-card" onClick={() => setTab('tickets')}>
          <span><Ticket size={20} /></span>
          <div><b>Tickets &amp; Transcripts</b><p>Deploy live ticket panels and inspect saved transcripts.</p></div>
          <ArrowRight size={16} />
        </button>
        <button type="button" className="module-card" onClick={() => setTab('welcome')}>
          <span><Users size={20} /></span>
          <div><b>Welcome &amp; Auto-Roles</b><p>Visual embed builder, member/bot roles, and live test.</p></div>
          <ArrowRight size={16} />
        </button>
        <button type="button" className="module-card" onClick={() => setTab('leveling')}>
          <span><BarChart3 size={20} /></span>
          <div><b>Leveling &amp; Economy</b><p>XP multipliers, level role rewards, and live leaderboards.</p></div>
          <ArrowRight size={16} />
        </button>
        <button type="button" className="module-card" onClick={() => setTab('engagement')}>
          <span><Activity size={20} /></span>
          <div><b>Engagement &amp; Community</b><p>Reaction roles, giveaways, birthdays, stats, custom commands.</p></div>
          <ArrowRight size={16} />
        </button>
        <button type="button" className="module-card" onClick={() => setTab('music')}>
          <span><Music size={20} /></span>
          <div><b>Lavalink Music &amp; Commands</b><p>DJ roles, volume, restricted channels &amp; command toggles.</p></div>
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
