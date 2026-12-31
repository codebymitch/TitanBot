import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Gavel, Shield } from 'lucide-react';
import { apiRequest } from '../../api';
import {
  InlinePillPicker,
  ModuleHeader,
  RoleSelect,
  SettingRow,
  SettingsCard,
  SquashToggle,
  UnsavedChangesBar,
  useDebouncedValue,
} from '../UiPrimitives';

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

  const [subTab, setSubTab] = useState(initialSubTab);
  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const initialThresholds = useMemo(
    () => ({
      timeoutMinutes: automod.timeoutMinutes || 5,
      spamThreshold: automod.spamThreshold || 5,
      maxMentions: automod.maxMentions || 5,
      badWordsText: (automod.badWords || []).join(', '),
      allowedDomainsText: (automod.allowedDomains || []).join(', '),
    }),
    [automod]
  );

  const [draft, setDraft] = useState(initialThresholds);
  const [savingAutoMod, setSavingAutoMod] = useState(false);

  const [modForm, setModForm] = useState({
    action: 'warn',
    targetUserId: '',
    reason: '',
    durationMinutes: 10,
  });
  const [modError, setModError] = useState('');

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
    automod.enabled === false &&
    !automod.configuredInDashboard &&
    automod.mode !== 'off' &&
    !automod.spamEnabled &&
    !automod.badWordsEnabled;

  const effectiveAutoModEnabled = automod.mode !== 'off' && (isLegacyUnconfigured || automod.enabled !== false);
  const effectiveSpamEnabled = isLegacyUnconfigured ? true : Boolean(automod.spamEnabled);
  const effectiveBadWordsEnabled = isLegacyUnconfigured ? true : Boolean(automod.badWordsEnabled);

  function updateAutoMod(partial, message) {
    const nextEnabled = partial.enabled !== undefined ? partial.enabled : effectiveAutoModEnabled;
    const nextMode =
      partial.mode !== undefined
        ? partial.mode
        : !nextEnabled
          ? 'off'
          : automod.mode === 'off'
            ? 'medium'
            : automod.mode || 'medium';
    return patchConfig(
      'automod',
      {
        automod: {
          ...automod,
          enabled: nextEnabled,
          mode: nextMode,
          configuredInDashboard: true,
          spamEnabled: partial.spamEnabled !== undefined ? partial.spamEnabled : effectiveSpamEnabled,
          badWordsEnabled: partial.badWordsEnabled !== undefined ? partial.badWordsEnabled : effectiveBadWordsEnabled,
          ...partial,
        },
      },
      message
    );
  }

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(initialThresholds),
    [draft, initialThresholds]
  );

  async function saveAutoModDrafts() {
    setSavingAutoMod(true);
    try {
      const badWords = draft.badWordsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 200);
      const allowedDomains = draft.allowedDomainsText
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 100);
      await updateAutoMod(
        {
          timeoutMinutes: Math.max(1, Number(draft.timeoutMinutes) || 5),
          spamThreshold: Math.max(2, Number(draft.spamThreshold) || 5),
          maxMentions: Math.max(1, Number(draft.maxMentions) || 5),
          badWords,
          allowedDomains,
        },
        'Auto-Moderation settings saved'
      );
    } finally {
      setSavingAutoMod(false);
    }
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
    await runAction(
      'mod-action',
      {
        action: modForm.action,
        targetUserId: modForm.targetUserId.trim(),
        reason: modForm.reason.trim(),
        durationMinutes: Number(modForm.durationMinutes) || 10,
      },
      `Moderation action (${modForm.action}) applied`
    );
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
      <ModuleHeader
        icon={subTab === 'automod' ? Shield : Gavel}
        title={subTab === 'automod' ? 'Auto Moderation' : 'Moderation & Cases'}
        description="Configure automated spam/raid filters, run moderation actions, and review warnings or cases."
        helpText="Filter toggles save immediately. Ignored channels and roles use inline pill menus with zero clutter."
      />

      <div className="fa-subtabs">
        <button type="button" className={subTab === 'automod' ? 'active' : ''} onClick={() => setSubTab('automod')}>
          Auto-Mod &amp; Anti-Raid
        </button>
        <button type="button" className={subTab === 'actions' ? 'active' : ''} onClick={() => setSubTab('actions')}>
          Mod Action
        </button>
        <button
          type="button"
          className={subTab === 'cases' ? 'active' : ''}
          onClick={() => {
            setSubTab('cases');
            fetchCases(1);
          }}
        >
          Mod Cases ({casesPage.total})
        </button>
        <button type="button" className={subTab === 'warnings' ? 'active' : ''} onClick={() => setSubTab('warnings')}>
          Warnings ({warnings.length})
        </button>
        <button type="button" className={subTab === 'criminals' ? 'active' : ''} onClick={() => setSubTab('criminals')}>
          Records &amp; Strikes ({criminals.length + strikes.length})
        </button>
      </div>

      {subTab === 'automod' && (
        <div className="fa-stack">
          <SettingsCard
            title="Auto-Mod Protection"
            description="Enable or disable automated protection rules across your server."
            action={
              <SquashToggle
                label="Auto-Mod Master Switch"
                checked={effectiveAutoModEnabled}
                onChange={(val) =>
                  updateAutoMod(
                    { enabled: val, mode: val ? 'medium' : 'off' },
                    `Auto-Moderation ${val ? 'enabled' : 'disabled'}`
                  )
                }
              />
            }
          >
            <SettingRow
              title="Anti-Spam & Flood"
              description={`Delete and punish members sending ${automod.repeatSpamThreshold || 4}+ repeated or ${automod.spamThreshold || 6}+ rapid messages.`}
            >
              <SquashToggle
                label="Anti-Spam"
                checked={effectiveSpamEnabled}
                onChange={(val) => updateAutoMod({ spamEnabled: val }, `Anti-Spam ${val ? 'enabled' : 'disabled'}`)}
              />
            </SettingRow>

            <SettingRow
              title="Mass Mention Filter"
              description={`Block messages exceeding ${automod.maxMentions || 5} mentions or @everyone abuse.`}
            >
              <SquashToggle
                label="Mass Mentions"
                checked={automod.mentionsEnabled}
                onChange={(val) =>
                  updateAutoMod({ mentionsEnabled: val }, `Mass Mention filter ${val ? 'enabled' : 'disabled'}`)
                }
              />
            </SettingRow>

            <SettingRow
              title="External Link Filter"
              description="Block external HTTP/HTTPS links not listed under Allowed Domains."
            >
              <SquashToggle
                label="Link Filter"
                checked={automod.linksEnabled}
                onChange={(val) => updateAutoMod({ linksEnabled: val }, `Link filter ${val ? 'enabled' : 'disabled'}`)}
              />
            </SettingRow>

            <SettingRow
              title="Discord Invite Blocker"
              description="Automatically remove unauthorized discord.gg invite links."
            >
              <SquashToggle
                label="Invite Blocker"
                checked={automod.invitesBlocked}
                onChange={(val) =>
                  updateAutoMod({ invitesBlocked: val }, `Invite blocker ${val ? 'enabled' : 'disabled'}`)
                }
              />
            </SettingRow>

            <SettingRow
              title="Bad Words Filter"
              description="Filter severe profanity and custom blocked words or phrases."
            >
              <SquashToggle
                label="Bad Words"
                checked={effectiveBadWordsEnabled}
                onChange={(val) =>
                  updateAutoMod({ badWordsEnabled: val }, `Bad words filter ${val ? 'enabled' : 'disabled'}`)
                }
              />
            </SettingRow>

            <SettingRow
              title="Anti-Raid Join Velocity"
              description={`Trigger ${automod.raidAction || 'timeout'} when ${automod.raidThreshold || 10}+ members join in ${automod.raidWindowSec || 10}s.`}
            >
              <SquashToggle
                label="Anti-Raid"
                checked={automod.raidEnabled}
                onChange={(val) => updateAutoMod({ raidEnabled: val }, `Anti-Raid ${val ? 'enabled' : 'disabled'}`)}
              />
            </SettingRow>
          </SettingsCard>

          <SettingsCard
            title="Thresholds, Lists & Exemptions"
            description="Customize punishments, blocked words, allowed domains, and exempted channels or roles."
          >
            <SettingRow
              title="Violation Punishment"
              description="Default action taken when Auto-Mod catches a violation."
            >
              <select
                className="fa-select"
                value={automod.punishment || 'escalate'}
                onChange={(e) => updateAutoMod({ punishment: e.target.value }, 'Auto-Moderation settings saved')}
              >
                <option value="escalate">Auto Escalation (Warn → 5m → 30m → Kick)</option>
                <option value="delete">Delete message only</option>
                <option value="warn">Delete + Issue Warning</option>
                <option value="timeout">Delete + Warn + Timeout</option>
              </select>
            </SettingRow>

            <SettingRow
              title="Timeout & Spam Thresholds"
              description="Timeout minutes, messages before spam triggers, and maximum mentions."
            >
              <div className="sapphire-inline-controls">
                <span className="sapphire-input-unit">Timeout</span>
                <input
                  type="number"
                  min={1}
                  max={40320}
                  className="fa-input sapphire-number-input"
                  value={draft.timeoutMinutes}
                  onChange={(e) => setDraft((d) => ({ ...d, timeoutMinutes: e.target.value }))}
                />
                <span className="sapphire-input-unit">Spam</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  className="fa-input sapphire-number-input"
                  value={draft.spamThreshold}
                  onChange={(e) => setDraft((d) => ({ ...d, spamThreshold: e.target.value }))}
                />
                <span className="sapphire-input-unit">Mentions</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="fa-input sapphire-number-input"
                  value={draft.maxMentions}
                  onChange={(e) => setDraft((d) => ({ ...d, maxMentions: e.target.value }))}
                />
              </div>
            </SettingRow>

            <SettingRow
              title="Muted Role"
              description="Fallback muted role used if Discord timeout cannot be applied."
            >
              <RoleSelect
                roles={meta.roles || []}
                onlySafe
                value={automod.mutedRoleId}
                placeholder="No muted role"
                onChange={(roleId) => updateAutoMod({ mutedRoleId: roleId }, 'Muted role updated')}
              />
            </SettingRow>

            <SettingRow
              title="Anti-Raid Action"
              description="Action applied automatically during detected join raids."
            >
              <select
                className="fa-select"
                value={automod.raidAction || 'timeout'}
                onChange={(e) => updateAutoMod({ raidAction: e.target.value }, 'Raid action updated')}
              >
                <option value="timeout">Timeout new raiders (15m)</option>
                <option value="kick">Kick new raiders</option>
                <option value="alert">Log alert only</option>
              </select>
            </SettingRow>

            <SettingRow
              title="Blocked Words"
              description="Comma-separated list of custom words or phrases to block."
              stack
            >
              <input
                type="text"
                className="fa-input"
                value={draft.badWordsText}
                onChange={(e) => setDraft((d) => ({ ...d, badWordsText: e.target.value }))}
                placeholder="word1, word2, phrase"
              />
            </SettingRow>

            <SettingRow
              title="Allowed Link Domains"
              description="Comma-separated domains always permitted when External Link Filter is active."
              stack
            >
              <input
                type="text"
                className="fa-input"
                value={draft.allowedDomainsText}
                onChange={(e) => setDraft((d) => ({ ...d, allowedDomainsText: e.target.value }))}
                placeholder="youtube.com, github.com"
              />
            </SettingRow>

            <SettingRow
              title="Ignored Channels"
              description="Auto-Mod ignores messages sent in these channels."
              stack
            >
              <InlinePillPicker
                items={(meta.channels || []).filter((c) => c.isText)}
                selectedIds={automod.ignoredChannelIds || []}
                type="channel"
                placeholder="Search channels..."
                emptyText="No ignored channels"
                onChange={(ids) => updateAutoMod({ ignoredChannelIds: ids }, 'Ignored channels updated')}
              />
            </SettingRow>

            <SettingRow
              title="Ignored Roles"
              description="Members with these roles bypass Auto-Mod filters."
              stack
            >
              <InlinePillPicker
                items={meta.roles || []}
                selectedIds={automod.ignoredRoleIds || []}
                type="role"
                placeholder="Search roles..."
                emptyText="No ignored roles"
                onChange={(ids) => updateAutoMod({ ignoredRoleIds: ids }, 'Ignored roles updated')}
              />
            </SettingRow>
          </SettingsCard>

          <UnsavedChangesBar
            dirty={dirty}
            saving={savingAutoMod}
            onReset={() => setDraft(initialThresholds)}
            onSave={saveAutoModDrafts}
          />
        </div>
      )}

      {subTab === 'actions' && (
        <SettingsCard
          title="Run Moderation Action"
          description="Issue a warning, timeout, kick, or ban directly from the dashboard."
        >
          <form onSubmit={submitModAction}>
            <SettingRow title="Action Type" description="Choose the moderation action to apply.">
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
            </SettingRow>

            <SettingRow title="Target Discord User ID" description="17–20 digit Discord user ID.">
              <input
                type="text"
                className={`fa-input sapphire-compact-input ${modError ? 'fa-shake-error' : ''}`}
                placeholder="e.g. 123456789012345678"
                value={modForm.targetUserId}
                onChange={(e) => {
                  setModForm((f) => ({ ...f, targetUserId: e.target.value }));
                  setModError('');
                }}
              />
            </SettingRow>

            {modForm.action === 'timeout' && (
              <SettingRow title="Timeout Duration (minutes)" description="How long the member will be timed out.">
                <input
                  type="number"
                  min={1}
                  max={40320}
                  className="fa-input sapphire-number-input"
                  value={modForm.durationMinutes}
                  onChange={(e) => setModForm((f) => ({ ...f, durationMinutes: e.target.value }))}
                />
              </SettingRow>
            )}

            <SettingRow title="Reason" description="Logged to Mod Cases and your Audit channel." stack>
              <input
                type="text"
                className="fa-input"
                maxLength={500}
                placeholder="Explain the moderation action..."
                value={modForm.reason}
                onChange={(e) => {
                  setModForm((f) => ({ ...f, reason: e.target.value }));
                  setModError('');
                }}
              />
              {modError && <p className="fa-field-error fa-shake-error">{modError}</p>}
              <div style={{ marginTop: 14 }}>
                <button type="submit" className="sapphire-blue-btn sapphire-3d-btn">
                  <Gavel size={15} /> Execute Action
                </button>
              </div>
            </SettingRow>
          </form>
        </SettingsCard>
      )}

      {subTab === 'cases' && (
        <SettingsCard
          title="Moderation Cases"
          description="Browse and appeal moderation cases recorded in this server."
          action={
            <div className="sapphire-inline-controls">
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
          }
        >
          <div style={{ padding: '20px 24px' }}>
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
          </div>
        </SettingsCard>
      )}

      {subTab === 'warnings' && (
        <SettingsCard title="Member Warnings" description="Active warnings issued by moderators or Auto-Mod.">
          <div style={{ padding: '20px 24px' }}>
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
          </div>
        </SettingsCard>
      )}

      {subTab === 'criminals' && (
        <div className="fa-stack">
          <SettingsCard title={`Criminal Records (${criminals.length})`} description="Active felony records and bail amounts.">
            <div style={{ padding: '20px 24px' }}>
              <div className="fa-list">
                {criminals.length === 0 ? (
                  <p className="fa-muted" style={{ fontSize: 14 }}>No active criminal records in this server.</p>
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
                          <div className="fa-muted" style={{ fontSize: 12.5 }}>
                            Felonies: {c.criminalRecord}/15 · Bail: ${Number(c.bailAmount || 0).toLocaleString()}
                            {c.lastCrimeType ? ` · Last: ${c.lastCrimeType}` : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </SettingsCard>

          <SettingsCard title={`Auto-Mod Strikes (${strikes.length})`} description="Recent automated strike history.">
            <div style={{ padding: '20px 24px' }}>
              <div className="fa-list">
                {strikes.length === 0 ? (
                  <p className="fa-muted" style={{ fontSize: 14 }}>No auto-mod strikes recorded yet.</p>
                ) : (
                  strikes.map((s) => (
                    <div key={s.user_id} className="fa-list-row">
                      <div>
                        <strong>{s.username || `User ${s.user_id}`}</strong>{' '}
                        <span className="fa-badge warn">{s.strikes} strikes ({s.total_offenses} total)</span>
                        <div className="fa-muted" style={{ fontSize: 12.5 }}>
                          {s.last_reason || 'Auto-Mod violation'}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </SettingsCard>
        </div>
      )}
    </div>
  );
}
