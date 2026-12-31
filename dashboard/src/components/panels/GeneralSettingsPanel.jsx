import React, { useMemo, useState } from 'react';
import { Music, Send, Settings, ShieldCheck } from 'lucide-react';
import {
  ChannelSelect,
  InlinePillPicker,
  ModuleHeader,
  RoleSelect,
  SettingRow,
  SettingsCard,
  SquashToggle,
  UnsavedChangesBar,
} from '../UiPrimitives';

export default function GeneralSettingsPanel({ bundle, patchConfig, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const verification = guildConfig.verification || {};
  const musicCfg = guildConfig.music || {};

  const [prefixDraft, setPrefixDraft] = useState(guildConfig.prefix || '!');
  const [prefixErr, setPrefixErr] = useState('');

  const [verifyForm, setVerifyForm] = useState({
    channelId: verification.channelId || '',
    roleId: verification.roleId || '',
    message: verification.message || 'Click the button below to verify your account and unlock the server.',
    buttonText: verification.buttonText || 'Verify Me',
  });
  const [verifyErr, setVerifyErr] = useState('');
  const [savingAll, setSavingAll] = useState(false);

  const [volumeDraft, setVolumeDraft] = useState(musicCfg.defaultVolume ?? 75);

  const isDirty = useMemo(() => {
    const pDirty = prefixDraft.trim() !== (guildConfig.prefix || '!');
    const vDirty = Number(volumeDraft) !== Number(musicCfg.defaultVolume ?? 75);
    return pDirty || vDirty;
  }, [prefixDraft, guildConfig.prefix, volumeDraft, musicCfg.defaultVolume]);

  async function handleSaveUnsaved() {
    const trimmed = prefixDraft.trim();
    if (!trimmed || trimmed.length > 10) {
      setPrefixErr('Prefix must be 1–10 characters.');
      return;
    }
    setPrefixErr('');
    setSavingAll(true);
    try {
      const patch = {};
      if (trimmed !== (guildConfig.prefix || '!')) {
        patch.prefix = trimmed;
      }
      if (Number(volumeDraft) !== Number(musicCfg.defaultVolume ?? 75)) {
        patch.music = { ...musicCfg, defaultVolume: Number(volumeDraft) };
      }
      await patchConfig('general', patch, 'General settings saved');
    } finally {
      setSavingAll(false);
    }
  }

  function handleReset() {
    setPrefixDraft(guildConfig.prefix || '!');
    setVolumeDraft(musicCfg.defaultVolume ?? 75);
    setPrefixErr('');
  }

  async function deployVerification(e) {
    e.preventDefault();
    if (!verifyForm.channelId) return setVerifyErr('Choose a verification channel.');
    if (!verifyForm.roleId) return setVerifyErr('Choose a safe Verified role.');
    setVerifyErr('');
    const ch = (meta.channels || []).find((c) => c.id === verifyForm.channelId);
    await runAction(
      'deploy-verification-panel',
      {
        channelId: verifyForm.channelId,
        roleId: verifyForm.roleId,
        message: verifyForm.message.trim() || undefined,
        buttonText: verifyForm.buttonText.trim() || undefined,
      },
      ch ? `Verification panel deployed to #${ch.name}` : 'Verification panel deployed'
    );
    reloadBundle?.();
  }

  return (
    <div className="dash-content">
      <ModuleHeader
        icon={Settings}
        title="General Settings"
        description="Configure your command prefix, staff roles, member verification, and music preferences."
        helpText="Toggles and dropdowns save immediately. Edited text or sliders show a Save Changes bar at the bottom."
      />

      <div className="fa-stack">
        <SettingsCard
          title="Prefix & Staff Roles"
          description="Set the prefix used for text commands and pick your server moderation roles."
        >
          <SettingRow
            title="Command Prefix"
            description="Characters before text commands like !rank or !help (1–10 characters)."
          >
            <div className="sapphire-control-col">
              <input
                type="text"
                className={`fa-input sapphire-compact-input ${prefixErr ? 'fa-shake-error' : ''}`}
                maxLength={10}
                value={prefixDraft}
                onChange={(e) => {
                  setPrefixDraft(e.target.value);
                  setPrefixErr('');
                }}
              />
              {prefixErr && <span className="fa-field-error">{prefixErr}</span>}
            </div>
          </SettingRow>

          <SettingRow
            title="Moderator Role"
            description="Members with this role can run moderation commands and review cases."
          >
            <RoleSelect
              roles={meta.roles || []}
              value={guildConfig.modRole}
              placeholder="No dedicated mod role"
              onChange={(roleId) => patchConfig('general', { modRole: roleId }, 'Moderator role updated')}
            />
          </SettingRow>

          <SettingRow
            title="Admin Role"
            description="Trusted administrators who can manage server-wide bot settings."
          >
            <RoleSelect
              roles={meta.roles || []}
              value={guildConfig.adminRole}
              placeholder="No dedicated admin role"
              onChange={(roleId) => patchConfig('general', { adminRole: roleId }, 'Admin role updated')}
            />
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Verification Panel"
          description="Require new members to click a verification button before receiving access."
          action={
            <SquashToggle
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
          }
        >
          <SettingRow
            title="Verification Channel"
            description="Channel where the verification button embed will be posted."
          >
            <ChannelSelect
              channels={meta.channels || []}
              filter="text"
              value={verifyForm.channelId}
              onChange={(id) => {
                setVerifyForm((f) => ({ ...f, channelId: id || '' }));
                setVerifyErr('');
              }}
            />
          </SettingRow>

          <SettingRow
            title="Verified Role"
            description="Role granted when a member verifies (must sit below the bot role)."
          >
            <RoleSelect
              roles={meta.roles || []}
              onlySafe
              value={verifyForm.roleId}
              onChange={(id) => {
                setVerifyForm((f) => ({ ...f, roleId: id || '' }));
                setVerifyErr('');
              }}
            />
          </SettingRow>

          <SettingRow
            title="Button Label"
            description="Text displayed on the interactive Discord verification button."
          >
            <input
              type="text"
              className="fa-input sapphire-compact-input"
              maxLength={80}
              value={verifyForm.buttonText}
              onChange={(e) => setVerifyForm((f) => ({ ...f, buttonText: e.target.value }))}
            />
          </SettingRow>

          <SettingRow
            title="Panel Message"
            description="Message shown inside the verification embed."
            stack
          >
            <textarea
              className="fa-textarea"
              rows={2}
              maxLength={2000}
              value={verifyForm.message}
              onChange={(e) => setVerifyForm((f) => ({ ...f, message: e.target.value }))}
            />
            {verifyErr && <p className="fa-field-error fa-shake-error">{verifyErr}</p>}
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                className="sapphire-blue-btn sapphire-3d-btn"
                onClick={deployVerification}
              >
                <Send size={14} /> Deploy Verification Panel
              </button>
            </div>
          </SettingRow>
        </SettingsCard>

        <SettingsCard
          title="Music & Audio Rules"
          description="Control who can skip tracks, default playback volume, and allowed music channels."
        >
          <SettingRow
            title="DJ Role"
            description="Restrict queue management, volume, and skip controls to a specific role."
          >
            <RoleSelect
              roles={meta.roles || []}
              value={musicCfg.djRoleId}
              placeholder="Everyone in voice channel"
              onChange={(id) => patchConfig('music', { music: { ...musicCfg, djRoleId: id } }, 'DJ role updated')}
            />
          </SettingRow>

          <SettingRow
            title={`Default Volume (${volumeDraft}%)`}
            description="Starting volume level when music begins playing in voice."
          >
            <input
              type="range"
              min={0}
              max={100}
              className="sapphire-range-input"
              value={volumeDraft}
              onChange={(e) => setVolumeDraft(Number(e.target.value))}
            />
          </SettingRow>

          <SettingRow
            title="24/7 Voice Mode"
            description="Keep Fallen Angel connected in the voice channel even when idle."
          >
            <SquashToggle
              label="24/7 mode"
              checked={Boolean(musicCfg.twentyFourSeven)}
              onChange={(val) =>
                patchConfig(
                  'music',
                  { music: { ...musicCfg, twentyFourSeven: val } },
                  `24/7 mode ${val ? 'enabled' : 'disabled'}`
                )
              }
            />
          </SettingRow>

          <SettingRow
            title="Restricted Music Channels"
            description="Limit music commands to these channels. Leave empty to allow all text channels."
            stack
          >
            <InlinePillPicker
              items={(meta.channels || []).filter((c) => c.isText)}
              selectedIds={musicCfg.restrictedChannelIds || []}
              type="channel"
              placeholder="Search text channels..."
              emptyText="All text channels allowed"
              onChange={(ids) =>
                patchConfig(
                  'music',
                  { music: { ...musicCfg, restrictedChannelIds: ids } },
                  'Music channels updated'
                )
              }
            />
          </SettingRow>
        </SettingsCard>
      </div>

      <UnsavedChangesBar
        dirty={isDirty}
        saving={savingAll}
        onReset={handleReset}
        onSave={handleSaveUnsaved}
      />
    </div>
  );
}
