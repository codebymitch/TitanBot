import React from 'react';
import { ClipboardList } from 'lucide-react';
import {
  ChannelSelect,
  InlinePillPicker,
  ModuleHeader,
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

export default function LoggingPanel({ bundle, patchConfig }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const logging = guildConfig.logging || {};

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={ClipboardList}
        title="Logging"
        description="Route audit, application, and report events into dedicated Discord log channels."
        helpText="Choose where moderation and server activity logs appear, and ignore noisy channels like bot-spam."
      />

      <div className="fa-stack">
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
                  { logging: { ...logging, enabled: val } },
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
                  { logging: { ...logging, channels: { ...(logging.channels || {}), audit: id } } },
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
                  { logging: { ...logging, channels: { ...(logging.channels || {}), applications: id } } },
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
                  { logging: { ...logging, channels: { ...(logging.channels || {}), reports: id } } },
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
                  { logging: { ...logging, ignore: { ...(logging.ignore || {}), channels: ids } } },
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
                          ...logging,
                          enabledEvents: { ...(logging.enabledEvents || {}), [ev.key]: val },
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
    </div>
  );
}
