import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Download, History } from 'lucide-react';
import {
  ChannelSelect,
  InlinePillPicker,
  ModuleHeader,
  ProBadge,
  ProFeatureLock,
  SegmentedTabs,
  SettingRow,
  SettingsCard,
  SquashToggle,
} from '../UiPrimitives';

const LOG_EVENT_LABELS = [
  { key: 'messageDelete', label: 'Message Delete', desc: 'Log deleted messages and attachments.' },
  { key: 'messageUpdate', label: 'Message Edit', desc: 'Log before/after text when messages are edited.' },
  { key: 'memberJoin', label: 'Member Join', desc: 'Log new members joining your server.' },
  { key: 'memberLeave', label: 'Member Leave', desc: 'Log members leaving or being removed.' },
  { key: 'memberBan', label: 'Member Ban / Unban', desc: 'Log server bans and unbans.' },
  { key: 'roleUpdate', label: 'Role Changes', desc: 'Log role grants, removals, and edits.' },
  { key: 'channelUpdate', label: 'Channel Updates', desc: 'Log channel creations, edits, and deletions.' },
  { key: 'voiceState', label: 'Voice Activity', desc: 'Log voice channel joins, leaves, and moves.' },
];

export default function LoggingPanel({ bundle, patchConfig, onRequestUnlock }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const logging = guildConfig.logging || {};
  const isPro = Boolean(bundle?.entitlement?.isPro);
  const dashboardAuditLogs = Array.isArray(bundle?.dashboardAuditLogs) ? bundle.dashboardAuditLogs : [];
  const [subTab, setSubTab] = useState('channels');

  function exportAuditLogs(format = 'html') {
    const cases = bundle?.modCases?.items || [];
    const warnings = bundle?.warnings || [];
    const payload = { exportedAt: new Date().toISOString(), modCases: cases, warnings };
    if (format === 'json') {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `audit-logs-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const rowsHtml = cases
      .map(
        (c) =>
          `<tr><td>${c.id || ''}</td><td>${c.action || ''}</td><td>${c.user_id || c.userId || ''}</td><td>${String(c.reason || '').replace(/</g, '&lt;')}</td><td>${c.status || 'open'}</td></tr>`
      )
      .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Fallen Angel Audit Log Export</title><style>body{font-family:system-ui,sans-serif;background:#09090b;color:#fff;padding:24px;}table{width:100%;border-collapse:collapse;}th,td{border:1px solid #27272a;padding:8px 10px;text-align:left;font-size:13px;}th{background:#18181b;color:#f5c418;}</style></head><body><h1>Fallen Angel — Full Audit Log Export</h1><p>Exported: ${new Date().toLocaleString()}</p><table><thead><tr><th>Case</th><th>Action</th><th>User ID</th><th>Reason</th><th>Status</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-logs-${Date.now()}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={ClipboardList}
        title="Logging"
        description="Route audit, application, and report events into dedicated Discord log channels, and track live dashboard changes."
        helpText="Choose where moderation and server activity logs appear, ignore noisy channels, or review every dashboard change applied to Discord."
      />

      <SegmentedTabs
        activeTab={subTab}
        onChange={setSubTab}
        tabs={[
          { key: 'channels', label: 'Discord Log Channels' },
          { key: 'dashboard-changes', label: `Dashboard Changes (${dashboardAuditLogs.length})` },
        ]}
      />

      {subTab === 'dashboard-changes' ? (
        <div className="fa-stack">
          <SettingsCard
            title="Dashboard Changes Audit History"
            description="Every setting save and Discord action applied from the dashboard is recorded in PostgreSQL and synced to your Audit Log channel if enabled."
          >
            <div style={{ padding: '16px 22px' }}>
              {dashboardAuditLogs.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#9ca3af', fontSize: 13.5, padding: '12px 0' }}>
                  <History size={16} />
                  <span>No dashboard changes recorded yet for this server. Adjust any setting or deploy a panel to see live sync proof here.</span>
                </div>
              ) : (
                <div className="fa-list">
                  {dashboardAuditLogs.map((entry) => {
                    const isWarn = entry.status && entry.status !== 'synced';
                    return (
                      <div key={entry.id} className="fa-list-row" style={{ alignItems: 'flex-start', gap: 12 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                            {isWarn ? (
                              <span className="fa-sync-pill is-warning" style={{ height: 22, padding: '0 8px', fontSize: 11 }}>
                                <AlertTriangle size={11} /> Permission Warning
                              </span>
                            ) : (
                              <span className="fa-sync-pill" style={{ height: 22, padding: '0 8px', fontSize: 11 }}>
                                <CheckCircle2 size={11} /> Applied in Discord
                              </span>
                            )}
                            <span className="fa-badge gold">{entry.module}</span>
                            <strong style={{ fontSize: 13.5 }}>{entry.summary}</strong>
                          </div>
                          {entry.detail && (
                            <p style={{ margin: '6px 0 0', fontSize: 12.5, color: '#f5c418' }}>{entry.detail}</p>
                          )}
                          <div className="fa-muted" style={{ fontSize: 12, marginTop: 4 }}>
                            By <strong>{entry.userTag}</strong> ·{' '}
                            {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : 'Just now'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </SettingsCard>
        </div>
      ) : (
      <div className="fa-stack">
        <ProFeatureLock
          isPro={isPro}
          featureName="Full Audit Logs & Export"
          description="Keep unlimited mod & audit retention and export clean HTML or JSON reports with one click."
          onRequestUnlock={onRequestUnlock}
        >
          <SettingsCard
            title="Full Audit Logs & 1-Click Export"
            description="Download complete moderation & audit history reports anytime."
            action={<ProBadge />}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: '16px 24px' }}>
              <button type="button" className="sapphire-blue-btn" onClick={() => exportAuditLogs('html')}>
                <Download size={14} /> Export HTML Report
              </button>
              <button type="button" className="sapphire-ghost-btn" onClick={() => exportAuditLogs('json')}>
                <Download size={14} /> Export JSON Archive
              </button>
            </div>
          </SettingsCard>
        </ProFeatureLock>

        <SettingsCard
          title="Log Channels"
          description="Enable server event logging and choose destination channels."
          action={
            <SquashToggle
              label="Enable Logging"
              checked={Boolean(logging.enabled)}
              onChange={(val) =>
                patchConfig(
                  'logging',
                  { logging: { enabled: val } },
                  `Logging ${val ? 'enabled' : 'disabled'}`
                )
              }
            />
          }
        >
          <SettingRow
            title="Audit Log Channel"
            description="Receives message edits/deletes, member updates, and moderation events."
          >
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={logging.channels?.audit}
              placeholder="Disabled"
              onChange={(id) =>
                patchConfig(
                  'logging',
                  { logging: { channels: { audit: id } } },
                  'Audit log channel updated'
                )
              }
            />
          </SettingRow>

          <SettingRow
            title="Applications Log Channel"
            description="Receives staff or community application submissions."
          >
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={logging.channels?.applications}
              placeholder="Disabled"
              onChange={(id) =>
                patchConfig(
                  'logging',
                  { logging: { channels: { applications: id } } },
                  'Applications log channel updated'
                )
              }
            />
          </SettingRow>

          <SettingRow
            title="Reports Log Channel"
            description="Receives member reports filed through commands."
          >
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={logging.channels?.reports}
              placeholder="Disabled"
              onChange={(id) =>
                patchConfig(
                  'logging',
                  { logging: { channels: { reports: id } } },
                  'Reports log channel updated'
                )
              }
            />
          </SettingRow>

          <SettingRow
            title="Ignored Channels"
            description="Exclude noisy channels from message edit and delete logs."
            stack
          >
            <InlinePillPicker
              type="channel"
              items={(meta.channels || []).filter((c) => c.isText)}
              selectedIds={logging.ignore?.channels || []}
              placeholder="Search channels to ignore..."
              emptyText="No ignored channels"
              onChange={(ids) =>
                patchConfig(
                  'logging',
                  { logging: { ignore: { channels: ids } } },
                  'Ignored log channels updated'
                )
              }
            />
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Tracked Events"
          description="Toggle which activity types are sent to your audit log channel."
        >
          {LOG_EVENT_LABELS.map((ev) => {
            const enabled = logging.enabledEvents?.[ev.key] !== false;
            return (
              <SettingRow key={ev.key} title={ev.label} description={ev.desc}>
                <SquashToggle
                  label={ev.label}
                  checked={enabled}
                  onChange={(val) =>
                    patchConfig(
                      'logging',
                      {
                        logging: {
                          enabledEvents: { [ev.key]: val },
                        },
                      },
                      `${ev.label} logging ${val ? 'enabled' : 'disabled'}`
                    )
                  }
                />
              </SettingRow>
            );
          })}
        </SettingsCard>
      </div>
      )}
    </div>
  );
}
