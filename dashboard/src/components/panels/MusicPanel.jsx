import React from 'react';
import { Music, Pause, Play, Shuffle, SkipForward, Square, Volume2 } from 'lucide-react';
import { MultiEntityPicker, RoleSelect, ToggleSwitch } from '../UiPrimitives';

export default function MusicPanel({ bundle, patchConfig, runAction, reloadBundle }) {
  const meta = bundle?.metadata || {};
  const guildConfig = bundle?.guildConfig || {};
  const musicCfg = guildConfig.music || {};
  const live = meta.musicState || {};

  function updateMusic(partial, msg) {
    patchConfig('music', { music: { ...musicCfg, ...partial } }, msg);
  }

  async function controlPlayer(action, extra = {}) {
    await runAction('music-control', { action, ...extra }, `Music player: ${action}`);
    reloadBundle();
  }

  return (
    <div className="dash-content">
      <div className="module-title">
        <div className="eyebrow">LAVALINK V4 MUSIC</div>
        <h2>DJ controls &amp; <em>audio rules.</em></h2>
        <p>Configure DJ roles, default volume, restricted text channels, and control active playback live.</p>
      </div>

      <div className="fa-split-grid">
        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">LIVE PLAYER</div>
              <h3><Music size={15} /> Now Playing</h3>
            </div>
            <span className={`fa-badge ${live.connected ? 'on' : ''}`}>
              {live.connected ? (live.paused ? 'Paused' : 'Playing') : 'Idle'}
            </span>
          </div>

          {live.currentTrack ? (
            <div className="fa-now-playing">
              <strong>{live.currentTrack.title}</strong>
              <small>{live.currentTrack.author} · {live.queueLength} in queue</small>
            </div>
          ) : (
            <p className="fa-muted">No active voice session in this server. Use <code>/play</code> in Discord to start.</p>
          )}

          <div className="fa-row-actions" style={{ marginTop: 16 }}>
            <button type="button" className="fa-pill-btn" disabled={!live.connected} onClick={() => controlPlayer(live.paused ? 'resume' : 'pause')}>
              {live.paused ? <><Play size={13} /> Resume</> : <><Pause size={13} /> Pause</>}
            </button>
            <button type="button" className="fa-pill-btn" disabled={!live.connected} onClick={() => controlPlayer('skip')}>
              <SkipForward size={13} /> Skip
            </button>
            <button type="button" className="fa-pill-btn" disabled={!live.connected} onClick={() => controlPlayer('shuffle')}>
              <Shuffle size={13} /> Shuffle
            </button>
            <button type="button" className="fa-pill-btn danger" disabled={!live.connected} onClick={() => controlPlayer('stop')}>
              <Square size={13} /> Stop
            </button>
          </div>
        </section>

        <section className="fa-card">
          <div className="fa-card-head">
            <div>
              <div className="eyebrow">SERVER MUSIC RULES</div>
              <h3>DJ Role &amp; Volume</h3>
            </div>
          </div>

          <div className="fa-form-grid">
            <div className="fa-field">
              <label>DJ Role (optional — required for skip/stop/volume when others are in VC)</label>
              <RoleSelect
                roles={meta.roles || []}
                value={musicCfg.djRoleId}
                placeholder="Everyone in voice channel"
                onChange={(id) => updateMusic({ djRoleId: id }, 'DJ role updated')}
              />
            </div>

            <div className="fa-field">
              <label><Volume2 size={13} /> Default Volume ({musicCfg.defaultVolume ?? 75}%)</label>
              <input
                type="range"
                min={0}
                max={100}
                value={musicCfg.defaultVolume ?? 75}
                onChange={(e) => updateMusic({ defaultVolume: Number(e.target.value) }, `Default volume set to ${e.target.value}%`)}
              />
            </div>

            <div className="fa-field">
              <label>24/7 Mode (stay connected when queue ends)</label>
              <ToggleSwitch
                label="24/7 mode"
                checked={Boolean(musicCfg.twentyFourSeven)}
                onChange={(val) => updateMusic({ twentyFourSeven: val }, `24/7 mode ${val ? 'enabled' : 'disabled'}`)}
              />
            </div>

            <div className="fa-field full">
              <label>Restricted Music Channels (leave empty to allow all channels)</label>
              <MultiEntityPicker
                items={(meta.channels || []).filter((c) => c.isText)}
                selectedIds={musicCfg.restrictedChannelIds || []}
                type="channel"
                placeholder="Filter text channels..."
                onChange={(ids) => updateMusic({ restrictedChannelIds: ids }, 'Restricted music channels updated')}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
