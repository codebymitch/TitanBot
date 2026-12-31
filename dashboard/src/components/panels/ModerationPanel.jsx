import React, { useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Gavel, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../api';
import { MultiEntityPicker, RoleSelect, ToggleSwitch, useDebouncedValue } from '../UiPrimitives';

export default function ModerationPanel({
  serverId,
  bundle,
  patchConfig,
  runAction,
  reloadBundle,
  initialSubTab = 'automod',
}) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const automod = guildConfig.automod || {};
  const warnings = bundle?.warnings || [];
  const criminals = bundle?.criminals || [];
  const strikes = bundle?.automodStrikes || [];

  const [subTab, setSubTab] = useState(initialSubTab); // 'automod' | 'actions' | 'cases' | 'warnings' | 'criminals'
  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const [badWordsText, setBadWordsText] = useState((automod.badWords || []).join(', '));
  const [allowedDomainsText, setAllowedDomainsText] = useState((automod.allowedDomains || []).join(', '));

  // Live mod action state
  const [modForm, setModForm] = useState({
    action: 'warn',
    targetUserId: '',
    reason: '',
    durationMinutes: 10,
  });
  const [modError, setModError] = useState('');

  // Paginated mod cases
  const [casesPage, setCasesPage] = useState(bundle?.modCases || { items: [], page: 1, totalPages: 1, total: 0 });
  const [caseFilter, setCaseFilter] = useState('');
  const [caseUserFilter, setCaseUserFilter] = useState('');
  const debouncedCaseUser = useDebouncedValue(caseUserFilter, 300);

  async function fetchCases(page = 1) {
    const qs = new URLSearchParams({ page: String(page), pageSize: '15' });
    if (caseFilter) qs.set('action', caseFilter);
    if (debouncedCaseUser && /^\d{17,20}$/.test(debouncedCaseUser.trim())) {
      qs.set('userId', debouncedCaseUser.trim());
    }
    const res = await apiRequest(`/api/guilds/${serverId}/cases?${qs.toString()}`);
    setCasesPage(res);
  }

  const isLegacyUnconfigured =
    automod.enabled === false
    && !automod.configuredInDashboard
    && automod.mode !== 'off'
    && !automod.spamEnabled
    && !automod.badWordsEnabled;

  const effectiveAutoModEnabled = automod.mode !== 'off' && (isLegacyUnconfigured || automod.enabled !== false);
  const effectiveSpamEnabled = isLegacyUnconfigured ? true : Boolean(automod.spamEnabled);
  const effectiveBadWordsEnabled = isLegacyUnconfigured ? true : Boolean(automod.badWordsEnabled);

  function updateAutoMod(partial, message) {
    const nextEnabled = partial.enabled !== undefined ? partial.enabled : effectiveAutoModEnabled;
    const nextMode = partial.mode !== undefined
      ? partial.mode
      : (!nextEnabled ? 'off' : (automod.mode === 'off' ? 'medium' : (automod.mode || 'medium')));
    patchConfig('automod', {
      automod: {
        ...automod,
        enabled: nextEnabled,
        mode: nextMode,
        configuredInDashboard: true,
        spamEnabled: partial.spamEnabled !== undefined ? partial.spamEnabled : effectiveSpamEnabled,
        badWordsEnabled: partial.badWordsEnabled !== undefined ? partial.badWordsEnabled : effectiveBadWordsEnabled,
        ...partial,
      },
    }, message);
  }

  async function submitModAction(e) {
    e.preventDefault();
    if (!/^\d{17,20}$/.test(modForm.targetUserId.trim())) {
      setModError('Enter a valid Discord User ID (17–20 digits).');
      return;
    }
    if (!modForm.reason.trim()) {
      setModError('Reason is required.');
      return;
    }
    setModError('');
    await runAction('mod-action', {
      action: modForm.action,
      targetUserId: modForm.targetUserId.trim(),
      reason: modForm.reason.trim(),
      durationMinutes: Number(modForm.durationMinutes) || 10,
    }, `Executed ${modForm.action} live in Discord`);
    setModForm((f) => ({ ...f, reason: '' }));
    fetchCases(1).catch(() => {});
  }

  async function resolveCase(caseId, status) {
    await apiRequest(`/api/guilds/${serverId}/cases/${caseId}/resolve`, {
      method: 'POST',
      body: { status, note: `Marked ${status} from dashboard` },
    });
    fetchCases(casesPage.page);
  }

  async function resolveWarning(userId, warningId, status) {
    await apiRequest(`/api/guilds/${serverId}/warnings/${userId}/${warningId}/resolve`, {
      method: 'POST',
      body: { status, note: `Marked ${status} from dashboard` },
    });
    reloadBundle();
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">MODERATION &amp; AUTO-MOD</div>
        <h2>Keep your server <em>protected.</em></h2>
        <p>Live messageCreate &amp; guildMemberAdd protection, moderation action runner, and case/warning appeals.</p>
      </div>

      <div className="fa-subtabs">
        <button type="button" className={subTab === 'automod' ? 'active' : ''} onClick={() => setSubTab('automod')}>
          Auto-Mod &amp; Anti-Raid
        </button>
        <button type="button" className={subTab === 'actions' ? 'active' : ''} onClick={() => setSubTab('actions')}>
          Live Mod Action
        </button>
        <button type="button" className={subTab === 'cases' ? 'active' : ''} onClick={() => { setSubTab('cases'); fetchCases(1); }}>
          Mod Cases ({casesPage.total})
        </button>
        <button type="button" className={subTab === 'warnings' ? 'active' : ''} onClick={() => setSubTab('warnings')}>
          Warnings ({warnings.length})
        </button>
        <button type="button" className={subTab === 'criminals' ? 'active' : ''} onClick={() => setSubTab('criminals')}>
          Criminal Records &amp; Strikes ({criminals.length + strikes.length})
        </button>
      </div>

      {subTab === 'automod' && (
        <div className="fa-stack">
          <div className="protection-bar">
            <span><ShieldCheck size={18} /> Auto-Mod Master Switch</span>
            <ToggleSwitch
              label="Auto-Mod Master Switch"
              checked={effectiveAutoModEnabled}
              onChange={(val) => updateAutoMod({ enabled: val, mode: val ? 'medium' : 'off' }, `Auto-Mod ${val ? 'enabled' : 'disabled'}`)}
            />
          </div>

          <div className="settings-list">
            <div className="setting">
              <div>
                <b>Anti-Spam &amp; Flood</b>
                <p>Delete and punish users sending {automod.repeatSpamThreshold || 4}+ repeated in {automod.repeatSpamWindowSec || 8}s or {automod.spamThreshold || 6}+ flood messages in {automod.spamWindowSec || 5}s.</p>
              </div>
              <ToggleSwitch
                label="Anti-Spam"
                checked={effectiveSpamEnabled}
                onChange={(val) => updateAutoMod({ spamEnabled: val }, `Anti-Spam ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>

            <div className="setting">
              <div>
                <b>Mass Mention Filter</b>
                <p>Block messages exceeding {automod.maxMentions || 5} user/role mentions or @everyone abuse.</p>
              </div>
              <ToggleSwitch
                label="Mass Mentions"
                checked={automod.mentionsEnabled}
                onChange={(val) => updateAutoMod({ mentionsEnabled: val }, `Mass Mention filter ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>

            <div className="setting">
              <div>
                <b>External Link Filter</b>
                <p>Block external HTTP/HTTPS links not listed in Allowed Domains.</p>
              </div>
              <ToggleSwitch
                label="Link Filter"
                checked={automod.linksEnabled}
                onChange={(val) => updateAutoMod({ linksEnabled: val }, `Link filter ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>

            <div className="setting">
              <div>
                <b>Discord Invite Blocker</b>
                <p>Automatically delete unauthorized discord.gg / invite links.</p>
              </div>
              <ToggleSwitch
                label="Invite Blocker"
                checked={automod.invitesBlocked}
                onChange={(val) => updateAutoMod({ invitesBlocked: val }, `Invite blocker ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>

            <div className="setting">
              <div>
                <b>Bad Words Filter (Medium-Mode)</b>
                <p>Whole-word boundary filter for severe slurs/explicit profanity and custom blocked words.</p>
              </div>
              <ToggleSwitch
                label="Bad Words"
                checked={effectiveBadWordsEnabled}
                onChange={(val) => updateAutoMod({ badWordsEnabled: val }, `Bad words filter ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>

            <div className="setting">
              <div>
                <b>Anti-Raid Join Velocity</b>
                <p>Trigger {automod.raidAction || 'timeout'} when {automod.raidThreshold || 10}+ members join in {automod.raidWindowSec || 10}s.</p>
              </div>
              <ToggleSwitch
                label="Anti-Raid"
                checked={automod.raidEnabled}
                onChange={(val) => updateAutoMod({ raidEnabled: val }, `Anti-Raid ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>
          </div>

          <section className="fa-card">
            <h3>Thresholds &amp; Punishments</h3>
            <div className="fa-form-grid">
              <div className="fa-field">
                <label>Violation Punishment</label>
                <select
                  className="fa-select"
                  value={automod.punishment || 'escalate'}
                  onChange={(e) => updateAutoMod({ punishment: e.target.value }, 'Auto-Mod punishment updated')}
                >
                  <option value="escalate">Medium-Mode Escalation (DM Warn → 5m → 30m → Kick)</option>
                  <option value="delete">Delete message only</option>
                  <option value="warn">Delete + Issue Warning</option>
                  <option value="timeout">Delete + Warn + Timeout</option>
                </select>
              </div>

              <div className="fa-field">
                <label>Timeout Duration (minutes)</label>
                <input
                  type="number"
                  min={1}
                  max={40320}
                  className="fa-input"
                  value={automod.timeoutMinutes || 5}
                  onChange={(e) => updateAutoMod({ timeoutMinutes: Math.max(1, Number(e.target.value) || 5) }, 'Timeout duration updated')}
                />
              </div>

              <div className="fa-field">
                <label>Muted Role (fallback if timeout unavailable)</label>
                <RoleSelect
                  roles={meta.roles || []}
                  onlySafe
                  value={automod.mutedRoleId}
                  placeholder="No muted role"
                  onChange={(roleId) => updateAutoMod({ mutedRoleId: roleId }, 'Muted role updated')}
                />
              </div>

              <div className="fa-field">
                <label>Anti-Raid Action</label>
                <select
                  className="fa-select"
                  value={automod.raidAction || 'timeout'}
                  onChange={(e) => updateAutoMod({ raidAction: e.target.value }, 'Raid action updated')}
                >
                  <option value="timeout">Timeout new raiders (15m)</option>
                  <option value="kick">Kick new raiders</option>
                  <option value="alert">Log alert only</option>
                </select>
              </div>

              <div className="fa-field">
                <label>Spam Threshold (msgs)</label>
                <input
                  type="number"
                  min={2}
                  max={30}
                  className="fa-input"
                  value={automod.spamThreshold || 5}
                  onChange={(e) => updateAutoMod({ spamThreshold: Math.max(2, Number(e.target.value) || 5) }, 'Spam threshold updated')}
                />
              </div>

              <div className="fa-field">
                <label>Max Mentions</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="fa-input"
                  value={automod.maxMentions || 5}
                  onChange={(e) => updateAutoMod({ maxMentions: Math.max(1, Number(e.target.value) || 5) }, 'Mention limit updated')}
                />
              </div>
            </div>

            <div className="fa-form-grid" style={{ marginTop: 18 }}>
              <div className="fa-field">
                <label>Blocked Words (comma-separated)</label>
                <div className="fa-inline-group">
                  <input
                    type="text"
                    className="fa-input"
                    value={badWordsText}
                    onChange={(e) => setBadWordsText(e.target.value)}
                    placeholder="word1, word2, phrase"
                  />
                  <button
                    type="button"
                    className="blue-button small"
                    onClick={() => {
                      const list = badWordsText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 200);
                      updateAutoMod({ badWords: list }, 'Bad words list saved');
                    }}
                  >
                    Save
                  </button>
                </div>
              </div>

              <div className="fa-field">
                <label>Allowed Link Domains (comma-separated)</label>
                <div className="fa-inline-group">
                  <input
                    type="text"
                    className="fa-input"
                    value={allowedDomainsText}
                    onChange={(e) => setAllowedDomainsText(e.target.value)}
                    placeholder="youtube.com, github.com"
                  />
                  <button
                    type="button"
                    className="blue-button small"
                    onClick={() => {
                      const list = allowedDomainsText.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 100);
                      updateAutoMod({ allowedDomains: list }, 'Allowed domains saved');
                    }}
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>

            <div className="fa-form-grid" style={{ marginTop: 18 }}>
              <div className="fa-field">
                <label>Ignored Channels</label>
                <MultiEntityPicker
                  items={(meta.channels || []).filter((c) => c.isText)}
                  selectedIds={automod.ignoredChannelIds || []}
                  type="channel"
                  placeholder="Filter channels..."
                  onChange={(ids) => updateAutoMod({ ignoredChannelIds: ids }, 'Ignored channels updated')}
                />
              </div>
              <div className="fa-field">
                <label>Ignored Roles</label>
                <MultiEntityPicker
                  items={meta.roles || []}
                  selectedIds={automod.ignoredRoleIds || []}
                  type="role"
                  placeholder="Filter roles..."
                  onChange={(ids) => updateAutoMod({ ignoredRoleIds: ids }, 'Ignored roles updated')}
                />
              </div>
            </div>
          </section>
        </div>
      )}

      {subTab === 'actions' && (
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">DISCORD GATEWAY EXECUTION</div>
              <h3>Run Live Moderation Action</h3>
            </div>
          </div>
          <form onSubmit={submitModAction} className="fa-form-grid">
            <div className="fa-field">
              <label>Action</label>
              <select
                className="fa-select"
                value={modForm.action}
                onChange={(e) => setModForm((f) => ({ ...f, action: e.target.value }))}
              >
                <option value="warn">Warn Member</option>
                <option value="timeout">Timeout Member</option>
                <option value="untimeout">Remove Timeout</option>
                <option value="kick">Kick Member</option>
                <option value="ban">Ban User</option>
                <option value="unban">Unban User</option>
              </select>
            </div>
            <div className="fa-field">
              <label>Target Discord User ID</label>
              <input
                type="text"
                className="fa-input"
                placeholder="e.g. 123456789012345678"
                value={modForm.targetUserId}
                onChange={(e) => setModForm((f) => ({ ...f, targetUserId: e.target.value }))}
              />
            </div>
            {modForm.action === 'timeout' && (
              <div className="fa-field">
                <label>Timeout Minutes</label>
                <input
                  type="number"
                  min={1}
                  max={40320}
                  className="fa-input"
                  value={modForm.durationMinutes}
                  onChange={(e) => setModForm((f) => ({ ...f, durationMinutes: e.target.value }))}
                />
              </div>
            )}
            <div className="fa-field full">
              <label>Reason (logged to Mod Cases &amp; Audit Channel)</label>
              <input
                type="text"
                className="fa-input"
                maxLength={500}
                placeholder="Explain the moderation action..."
                value={modForm.reason}
                onChange={(e) => setModForm((f) => ({ ...f, reason: e.target.value }))}
              />
            </div>
            {modError && <p className="fa-field-error full">{modError}</p>}
            <div className="full">
              <button type="submit" className="blue-button">
                <Gavel size={15} /> Execute Live in Discord
              </button>
            </div>
          </form>
        </section>
      )}

      {subTab === 'cases' && (
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">MODERATION LOGS</div>
              <h3>Paginated Mod Cases</h3>
            </div>
            <div className="fa-inline-group">
              <select
                className="fa-select small"
                value={caseFilter}
                onChange={(e) => setCaseFilter(e.target.value)}
              >
                <option value="">All Actions</option>
                <option value="User Warned">Warnings</option>
                <option value="Member Timed Out">Timeouts</option>
                <option value="Member Kicked">Kicks</option>
                <option value="Member Banned">Bans</option>
              </select>
              <input
                type="text"
                className="fa-input small"
                placeholder="Filter by User ID"
                value={caseUserFilter}
                onChange={(e) => setCaseUserFilter(e.target.value)}
              />
              <button type="button" className="fa-pill-btn" onClick={() => fetchCases(1)}>
                Filter
              </button>
            </div>
          </div>

          <div className="fa-table-list">
            {(casesPage.items || []).length === 0 ? (
              <p className="fa-muted">No moderation cases found.</p>
            ) : (
              casesPage.items.map((c) => (
                <div key={c.caseId} className="fa-list-row">
                  <div>
                    <strong>Case #{c.caseId} · {c.action}</strong>
                    <small>
                      Target: {c.target} · By: {c.executor} · Status: <b>{c.status || 'open'}</b>
                    </small>
                    <small>{c.reason}</small>
                  </div>
                  <div className="fa-row-actions">
                    {(c.status || 'open') === 'open' && (
                      <>
                        <button type="button" className="fa-pill-btn" onClick={() => resolveCase(c.caseId, 'resolved')}>
                          <CheckCircle2 size={13} /> Resolve
                        </button>
                        <button type="button" className="fa-pill-btn" onClick={() => resolveCase(c.caseId, 'appealed')}>
                          Appeal
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="fa-pagination">
            <button
              type="button"
              className="fa-pill-btn"
              disabled={casesPage.page <= 1}
              onClick={() => fetchCases(casesPage.page - 1)}
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span>Page {casesPage.page} of {casesPage.totalPages}</span>
            <button
              type="button"
              className="fa-pill-btn"
              disabled={casesPage.page >= casesPage.totalPages}
              onClick={() => fetchCases(casesPage.page + 1)}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </section>
      )}

      {subTab === 'warnings' && (
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">ACTIVE WARNINGS</div>
              <h3>Member Warnings</h3>
            </div>
          </div>
          <div className="fa-table-list">
            {warnings.length === 0 ? (
              <p className="fa-muted">No active warnings in this server.</p>
            ) : (
              warnings.map((w) => (
                <div key={`${w.userId}-${w.id}`} className="fa-list-row">
                  <div>
                    <strong>User {w.userId} · {w.status}</strong>
                    <small>Reason: {w.reason} · Mod: {w.moderatorId}</small>
                  </div>
                  <div className="fa-row-actions">
                    {w.status === 'active' && (
                      <>
                        <button type="button" className="fa-pill-btn" onClick={() => resolveWarning(w.userId, w.id, 'appealed')}>
                          Accept Appeal
                        </button>
                        <button type="button" className="fa-pill-btn danger" onClick={() => resolveWarning(w.userId, w.id, 'deleted')}>
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {subTab === 'criminals' && (
        <div className="fa-split-grid">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">CRIME ENFORCEMENT</div>
                <h3>Criminal Records ({criminals.length})</h3>
              </div>
            </div>
            <div className="fa-list">
              {criminals.length === 0 ? (
                <p className="fa-muted" style={{ fontSize: 13 }}>No active criminal records in this server.</p>
              ) : (
                criminals.map((c) => {
                  const jailed = c.jailedUntil > Date.now();
                  return (
                    <div key={c.userId} className="fa-list-row">
                      <div>
                        <strong>{c.username || `User ${c.userId}`}</strong>{' '}
                        <span className={`fa-badge ${jailed ? 'warn' : ''}`}>
                          {jailed ? 'Jailed' : `${c.criminalRecord} felonies`}
                        </span>
                        <div className="fa-muted" style={{ fontSize: 12 }}>
                          Felonies: {c.criminalRecord}/15 · Bail: ${Number(c.bailAmount || 0).toLocaleString()}
                          {c.lastCrimeType ? ` · Last: ${c.lastCrimeType}` : ''}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">AUTO-MOD STRIKES</div>
                <h3>Recent Strikes ({strikes.length})</h3>
              </div>
            </div>
            <div className="fa-list">
              {strikes.length === 0 ? (
                <p className="fa-muted" style={{ fontSize: 13 }}>No auto-mod strikes recorded yet.</p>
              ) : (
                strikes.map((s) => (
                  <div key={s.user_id} className="fa-list-row">
                    <div>
                      <strong>{s.username || `User ${s.user_id}`}</strong>{' '}
                      <span className="fa-badge warn">{s.strikes} strikes ({s.total_offenses} total)</span>
                      <div className="fa-muted" style={{ fontSize: 12 }}>
                        {s.last_reason || 'Auto-Mod violation'}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
