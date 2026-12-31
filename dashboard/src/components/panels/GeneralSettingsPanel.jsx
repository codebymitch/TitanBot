import React, { useState } from 'react';
import { Music, Send, Settings, ShieldCheck, Volume2 } from 'lucide-react';
import { ChannelSelect, MultiEntityPicker, RoleSelect, ToggleSwitch } from '../UiPrimitives';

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

  async function deployVerification(e) {
    e.preventDefault();
    if (!verifyForm.channelId) return setVerifyErr('Choose a verification channel.');
    if (!verifyForm.roleId) return setVerifyErr('Choose a safe Verified role.');
    setVerifyErr('');
    await runAction(
      'deploy-verification-panel',
      {
        channelId: verifyForm.channelId,
        roleId: verifyForm.roleId,
        message: verifyForm.message.trim() || undefined,
        buttonText: verifyForm.buttonText.trim() || undefined,
      },
      'Verification panel deployed live to Discord'
    );
    reloadBundle?.();
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">GENERAL SETTINGS</div>
        <h2>Core server <em>configuration.</em></h2>
        <p>Configure your command prefix, staff roles, member verification panel, and Lavalink music rules.</p>
      </div>

      <div className="fa-stack">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">IDENTITY &amp; ACCESS</div>
              <h3><Settings size={15} /> Prefix &amp; Staff Roles</h3>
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
                <button type="submit" className="sapphire-blue-btn">Save</button>
              </div>
              {prefixErr && <span className="fa-field-error">{prefixErr}</span>}
            </form>

            <div className="fa-field">
              <label>Moderator Role</label>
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

        <div className="fa-split-grid">
          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">GATEKEEPER</div>
                <h3><ShieldCheck size={15} /> Verification Panel</h3>
              </div>
              <ToggleSwitch
                label="Verification Enabled"
                checked={Boolean(verification.enabled)}
                onChange={(val) => patchConfig('verification', { verification: { ...verification, enabled: val } }, `Verification ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>

            <form onSubmit={deployVerification} className="fa-form-grid">
              <div className="fa-field">
                <label>Verification Channel</label>
                <ChannelSelect
                  channels={meta.channels || []}
                  filter="text"
                  value={verifyForm.channelId}
                  onChange={(id) => setVerifyForm((f) => ({ ...f, channelId: id || '' }))}
                />
              </div>
              <div className="fa-field">
                <label>Verified Role (safe)</label>
                <RoleSelect
                  roles={meta.roles || []}
                  onlySafe
                  value={verifyForm.roleId}
                  onChange={(id) => setVerifyForm((f) => ({ ...f, roleId: id || '' }))}
                />
              </div>
              <div className="fa-field">
                <label>Button Label</label>
                <input
                  type="text"
                  className="fa-input"
                  maxLength={80}
                  value={verifyForm.buttonText}
                  onChange={(e) => setVerifyForm((f) => ({ ...f, buttonText: e.target.value }))}
                />
              </div>
              <div className="fa-field full">
                <label>Panel Message</label>
                <textarea
                  className="fa-textarea"
                  rows={2}
                  maxLength={2000}
                  value={verifyForm.message}
                  onChange={(e) => setVerifyForm((f) => ({ ...f, message: e.target.value }))}
                />
              </div>
              {verifyErr && <p className="fa-field-error full">{verifyErr}</p>}
              <div className="fa-field full">
                <button type="submit" className="sapphire-blue-btn">
                  <Send size={14} /> Deploy Verification Panel
                </button>
              </div>
            </form>
          </section>

          <section className="fa-card">
            <div className="fa-card-head">
              <div>
                <div className="eyebrow">AUDIO &amp; DJ RULES</div>
                <h3><Music size={15} /> Music Settings</h3>
              </div>
            </div>

            <div className="fa-form-grid">
              <div className="fa-field">
                <label>DJ Role</label>
                <RoleSelect
                  roles={meta.roles || []}
                  value={musicCfg.djRoleId}
                  placeholder="Everyone in voice channel"
                  onChange={(id) => patchConfig('music', { music: { ...musicCfg, djRoleId: id } }, 'DJ role updated')}
                />
              </div>
              <div className="fa-field">
                <label><Volume2 size={13} /> Default Volume ({musicCfg.defaultVolume ?? 75}%)</label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={musicCfg.defaultVolume ?? 75}
                  onChange={(e) => patchConfig('music', { music: { ...musicCfg, defaultVolume: Number(e.target.value) } }, `Default volume set to ${e.target.value}%`)}
                />
              </div>
              <div className="fa-field">
                <label>24/7 Mode</label>
                <ToggleSwitch
                  label="24/7 mode"
                  checked={Boolean(musicCfg.twentyFourSeven)}
                  onChange={(val) => patchConfig('music', { music: { ...musicCfg, twentyFourSeven: val } }, `24/7 mode ${val ? 'enabled' : 'disabled'}`)}
                />
              </div>
              <div className="fa-field full">
                <label>Restricted Music Channels</label>
                <MultiEntityPicker
                  items={(meta.channels || []).filter((c) => c.isText)}
                  selectedIds={musicCfg.restrictedChannelIds || []}
                  type="channel"
                  placeholder="Allow all channels if empty..."
                  onChange={(ids) => patchConfig('music', { music: { ...musicCfg, restrictedChannelIds: ids } }, 'Music channels updated')}
                />
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
