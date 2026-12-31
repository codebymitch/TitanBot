import React from 'react';
import { ClipboardList } from 'lucide-react';
import { ChannelSelect, MultiEntityPicker, ToggleSwitch } from '../UiPrimitives';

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

export default function LoggingPanel({ bundle, patchConfig }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const logging = guildConfig.logging || {};

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">AUDIT &amp; EVENT LOGGING</div>
        <h2>Server logging &amp; <em>filters.</em></h2>
        <p>Route moderation, member, message, application, and report events into dedicated Discord log channels.</p>
      </div>

      <section className="fa-card">
        <div className="fa-card-head">
          <div>
            <div className="eyebrow">AUDIT LOG ROUTING</div>
            <h3><ClipboardList size={15} /> Log Channels &amp; Events</h3>
          </div>
          <ToggleSwitch
            label="Enable Logging"
            checked={Boolean(logging.enabled)}
            onChange={(val) =>
              patchConfig(
                'logging',
                { logging: { ...logging, enabled: val } },
                `Audit logging ${val ? 'enabled' : 'disabled'}`
              )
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
              placeholder="Disabled"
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
            <label>Applications Log Channel</label>
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={logging.channels?.applications}
              placeholder="Disabled"
              onChange={(id) =>
                patchConfig(
                  'logging',
                  { logging: { ...logging, channels: { ...(logging.channels || {}), applications: id } } },
                  'Applications log channel updated'
                )
              }
            />
          </div>

          <div className="fa-field">
            <label>Reports Log Channel</label>
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={logging.channels?.reports}
              placeholder="Disabled"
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
            <label>Ignored Channels (exclude from message edit/delete logs)</label>
            <MultiEntityPicker
              type="channel"
              items={(meta.channels || []).filter((c) => c.isText)}
              selectedIds={logging.ignore?.channels || []}
              placeholder="Search channels to ignore..."
              onChange={(ids) =>
                patchConfig(
                  'logging',
                  { logging: { ...logging, ignore: { ...(logging.ignore || {}), channels: ids } } },
                  'Ignored log channels updated'
                )
              }
            />
          </div>

          <div className="fa-field full">
            <label>Tracked Event Categories</label>
            <div className="fa-form-grid">
              {LOG_EVENT_LABELS.map((ev) => {
                const enabled = logging.enabledEvents?.[ev.key] !== false;
                return (
                  <div key={ev.key} className="fa-toggle-row">
                    <div>
                      <b>{ev.label}</b>
                    </div>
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
          </div>
        </div>
      </section>
    </div>
  );
}
