import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Smile,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../api';
import {
  ModuleHeader,
  SegmentedTabs,
  SettingsCard,
} from '../UiPrimitives';

function readFileAsDataUri(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 380 * 1024) {
      reject(new Error(`${file.name} exceeds 380KB limit. Resize or compress the image first.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function sanitizeEmojiName(raw) {
  const cleaned = String(raw || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned.length >= 2 ? cleaned : 'fa_emoji';
}

export default function EmojisPanel({
  server,
  session,
  addToast,
  notifyError,
}) {
  const guildId = server?.id;
  const isBotOwner = Boolean(session?.isBotOwner || session?.user?.isBotOwner);

  const [tab, setTab] = useState('server');
  const [search, setSearch] = useState('');
  const [serverEmojis, setServerEmojis] = useState([]);
  const [appEmojis, setAppEmojis] = useState([]);
  const [maxAppSlots, setMaxAppSlots] = useState(2000);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  // Rename state
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');

  // Upload to server state
  const [uploadName, setUploadName] = useState('');
  const [uploadDataUri, setUploadDataUri] = useState('');
  const [uploadingGuild, setUploadingGuild] = useState(false);

  // Owner bulk app upload state
  const [ownerFiles, setOwnerFiles] = useState([]);
  const [uploadingApp, setUploadingApp] = useState(false);

  const loadAll = useCallback(async (forceRefresh = false) => {
    if (!guildId) return;
    setLoading(true);
    try {
      const [guildRes, appRes] = await Promise.all([
        apiRequest(`/api/guilds/${guildId}/emojis`, { timeoutMs: 8000 }),
        apiRequest(`/api/app-emojis${forceRefresh ? '?refresh=1' : ''}`, { timeoutMs: 8000 }),
      ]);
      setServerEmojis(Array.isArray(guildRes?.emojis) ? guildRes.emojis : []);
      setAppEmojis(Array.isArray(appRes?.items) ? appRes.items : []);
      if (appRes?.maxSlots) setMaxAppSlots(appRes.maxSlots);
    } catch (err) {
      notifyError?.('Could Not Load Emojis', err);
    } finally {
      setLoading(false);
    }
  }, [guildId, notifyError]);

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const installedNameSet = useMemo(
    () => new Set(serverEmojis.map((e) => String(e.name || '').toLowerCase())),
    [serverEmojis]
  );

  const filteredServer = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return serverEmojis;
    return serverEmojis.filter((e) => e.name.toLowerCase().includes(q));
  }, [serverEmojis, search]);

  const filteredApp = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return appEmojis;
    return appEmojis.filter((e) => e.name.toLowerCase().includes(q));
  }, [appEmojis, search]);

  async function handleGuildFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const uri = await readFileAsDataUri(file);
      setUploadDataUri(uri);
      if (!uploadName.trim()) {
        setUploadName(sanitizeEmojiName(file.name));
      }
    } catch (err) {
      notifyError?.('Invalid Emoji Image', err);
    }
  }

  async function handleUploadToGuild(e) {
    e.preventDefault();
    if (!uploadDataUri) return notifyError?.('Image Required', 'Select a PNG, JPG, WEBP, or GIF file first.');
    const cleanName = sanitizeEmojiName(uploadName);
    setUploadingGuild(true);
    try {
      const res = await apiRequest(`/api/guilds/${guildId}/emojis`, {
        method: 'POST',
        body: { name: cleanName, imageDataUri: uploadDataUri },
      });
      if (res?.emoji) {
        setServerEmojis((prev) => [res.emoji, ...prev]);
      }
      setUploadName('');
      setUploadDataUri('');
      addToast?.({
        type: 'success',
        title: 'Emoji Uploaded!',
        message: `Added :${cleanName}: to ${server.name}.`,
      });
    } catch (err) {
      notifyError?.('Emoji Upload Failed', err);
    } finally {
      setUploadingGuild(false);
    }
  }

  async function handleInstallAppEmoji(emoji) {
    setBusyId(emoji.id);
    try {
      const cleanName = sanitizeEmojiName(emoji.name);
      const res = await apiRequest(`/api/guilds/${guildId}/emojis`, {
        method: 'POST',
        body: {
          name: cleanName,
          sourceEmojiId: emoji.id,
          animated: Boolean(emoji.animated),
        },
      });
      if (res?.emoji) {
        setServerEmojis((prev) => [res.emoji, ...prev]);
      }
      addToast?.({
        type: 'success',
        title: 'Emoji Installed!',
        message: `Cloned :${cleanName}: into ${server.name}.`,
      });
    } catch (err) {
      notifyError?.('Install Failed', err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveRename(emojiId) {
    const cleanName = sanitizeEmojiName(editingName);
    setBusyId(emojiId);
    try {
      const res = await apiRequest(`/api/guilds/${guildId}/emojis/${emojiId}`, {
        method: 'PATCH',
        body: { name: cleanName },
      });
      if (res?.emoji) {
        setServerEmojis((prev) => prev.map((item) => (item.id === emojiId ? res.emoji : item)));
      }
      setEditingId(null);
      setEditingName('');
      addToast?.({
        type: 'success',
        title: 'Emoji Renamed',
        message: `Updated emoji name to :${cleanName}:.`,
      });
    } catch (err) {
      notifyError?.('Rename Failed', err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteGuildEmoji(emoji) {
    setBusyId(emoji.id);
    try {
      await apiRequest(`/api/guilds/${guildId}/emojis/${emoji.id}`, { method: 'DELETE' });
      setServerEmojis((prev) => prev.filter((item) => item.id !== emoji.id));
      addToast?.({
        type: 'success',
        title: 'Emoji Removed',
        message: `Deleted :${emoji.name}: from ${server.name}.`,
      });
    } catch (err) {
      notifyError?.('Delete Failed', err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleOwnerFilesSelect(e) {
    const files = Array.from(e.target.files || []).slice(0, 25);
    const prepared = [];
    for (const file of files) {
      try {
        const uri = await readFileAsDataUri(file);
        prepared.push({ name: sanitizeEmojiName(file.name), imageDataUri: uri });
      } catch (err) {
        notifyError?.('Skipped File', err);
      }
    }
    setOwnerFiles(prepared);
  }

  async function handleOwnerBulkUpload() {
    if (!ownerFiles.length) return;
    setUploadingApp(true);
    try {
      const res = await apiRequest('/api/app-emojis', {
        method: 'POST',
        body: { items: ownerFiles },
        timeoutMs: 30_000,
      });
      setOwnerFiles([]);
      await loadAll(true);
      const count = res?.created?.length || 0;
      const errCount = res?.errors?.length || 0;
      addToast?.({
        type: count > 0 ? 'success' : 'error',
        title: 'App Emoji Vault Updated',
        message: `Uploaded ${count} emoji(s)${errCount ? ` (${errCount} skipped/failed)` : ''}.`,
      });
    } catch (err) {
      notifyError?.('Bulk Upload Failed', err);
    } finally {
      setUploadingApp(false);
    }
  }

  return (
    <div className="sapphire-panel-stack fa-stack">
      <ModuleHeader
        icon={Smile}
        title="Emojis"
        description={`Browse, rename, and upload emojis for ${server?.name || 'your server'}—or 1-click install from Fallen Angel's ${appEmojis.length}+ App Emoji Vault.`}
        rightSlot={<span className="fa-plan-cap-pill">100% Free Forever</span>}
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <SegmentedTabs
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { key: 'server', label: 'Server Emojis', count: serverEmojis.length },
            { key: 'vault', label: 'Fallen Angel Vault', count: appEmojis.length },
          ]}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 260px', maxWidth: 380 }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#71717A' }} />
            <input
              type="text"
              className="sapphire-input"
              placeholder="Search emojis..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '100%', paddingLeft: 32 }}
            />
          </div>
          <button
            type="button"
            className="sapphire-ghost-btn"
            onClick={() => loadAll(true)}
            disabled={loading}
            title="Refresh emojis"
          >
            <RefreshCw size={14} className={loading ? 'fa-spin' : ''} />
          </button>
        </div>
      </div>

      {tab === 'server' && (
        <>
          <SettingsCard
            title="Upload New Server Emoji"
            description="Upload a PNG, JPG, WEBP, or animated GIF directly to this Discord server."
          >
            <form onSubmit={handleUploadToGuild} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '14px 20px' }}>
              <input
                type="text"
                className="sapphire-input"
                placeholder="emoji_name"
                value={uploadName}
                onChange={(e) => setUploadName(e.target.value)}
                maxLength={32}
                style={{ flex: '1 1 180px', maxWidth: 240 }}
              />
              <label className="sapphire-ghost-btn" style={{ cursor: 'pointer' }}>
                <Upload size={14} />
                <span>{uploadDataUri ? 'Image Ready ✓' : 'Choose Image (<380KB)'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleGuildFileSelect}
                  style={{ display: 'none' }}
                />
              </label>
              {uploadDataUri && (
                <img src={uploadDataUri} alt="Preview" className="fa-emoji-thumb" />
              )}
              <button
                type="submit"
                className="sapphire-blue-btn btn-3d"
                disabled={uploadingGuild || !uploadDataUri}
              >
                <Plus size={14} />
                <span>{uploadingGuild ? 'Uploading...' : 'Upload to Server'}</span>
              </button>
            </form>
          </SettingsCard>

          <SettingsCard
            title={`Server Emojis (${filteredServer.length})`}
            description="View static & animated emojis in this server, rename them inline, or delete unused ones."
          >
            <div style={{ padding: '16px 20px' }}>
              {loading && !serverEmojis.length ? (
                <p style={{ color: '#9CA3AF', margin: 0 }}>Loading server emojis...</p>
              ) : filteredServer.length === 0 ? (
                <p style={{ color: '#9CA3AF', margin: 0 }}>
                  No custom emojis match your search in {server?.name}. Try installing from the Fallen Angel Vault!
                </p>
              ) : (
                <div className="fa-emoji-grid">
                  {filteredServer.map((emoji) => (
                    <div key={emoji.id} className="fa-emoji-card">
                      <div className="fa-emoji-card-top">
                        {emoji.url && <img src={emoji.url} alt={emoji.name} className="fa-emoji-thumb" loading="lazy" />}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          {editingId === emoji.id ? (
                            <input
                              type="text"
                              className="sapphire-input"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              style={{ width: '100%', height: 30, fontSize: 12 }}
                              maxLength={32}
                            />
                          ) : (
                            <div className="fa-emoji-name">:{emoji.name}:</div>
                          )}
                          <div className="fa-emoji-meta">
                            {emoji.animated ? 'Animated GIF' : 'Static'}
                            {emoji.managed ? ' • Managed' : ''}
                          </div>
                        </div>
                      </div>
                      <div className="fa-emoji-card-actions">
                        {editingId === emoji.id ? (
                          <button
                            type="button"
                            className="sapphire-blue-btn"
                            style={{ flex: 1, height: 32, minHeight: 32, fontSize: 12 }}
                            disabled={busyId === emoji.id}
                            onClick={() => handleSaveRename(emoji.id)}
                          >
                            <Check size={13} /> Save
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="sapphire-ghost-btn"
                            style={{ flex: 1, height: 32, minHeight: 32, fontSize: 12 }}
                            disabled={emoji.managed || busyId === emoji.id}
                            onClick={() => {
                              setEditingId(emoji.id);
                              setEditingName(emoji.name);
                            }}
                          >
                            <Pencil size={12} /> Rename
                          </button>
                        )}
                        <button
                          type="button"
                          className="sapphire-danger-btn"
                          style={{ height: 32, minHeight: 32, padding: '0 10px' }}
                          disabled={emoji.managed || busyId === emoji.id}
                          onClick={() => handleDeleteGuildEmoji(emoji)}
                          aria-label={`Delete ${emoji.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SettingsCard>
        </>
      )}

      {tab === 'vault' && (
        <>
          {isBotOwner && (
            <SettingsCard
              title={`Bot Owner Bulk Upload (${appEmojis.length} / ${maxAppSlots} App Slots)`}
              description="Visible only to Bot Owners: batch-upload up to 25 PNG/GIF emojis at once into Fallen Angel's Application Emoji Vault."
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '14px 20px' }}>
                <label className="sapphire-ghost-btn" style={{ cursor: 'pointer' }}>
                  <Upload size={14} />
                  <span>Select Up to 25 Emoji Files</span>
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleOwnerFilesSelect}
                    style={{ display: 'none' }}
                  />
                </label>
                {ownerFiles.length > 0 && (
                  <span style={{ fontSize: 13, color: '#F5C418', fontWeight: 600 }}>
                    {ownerFiles.length} file(s) staged
                  </span>
                )}
                <button
                  type="button"
                  className="sapphire-blue-btn btn-3d"
                  disabled={uploadingApp || !ownerFiles.length}
                  onClick={handleOwnerBulkUpload}
                >
                  <Sparkles size={14} />
                  <span>{uploadingApp ? 'Uploading Batch...' : 'Upload to App Vault'}</span>
                </button>
              </div>
            </SettingsCard>
          )}

          <SettingsCard
            title={`Fallen Angel Built-In Emoji Vault (${filteredApp.length})`}
            description="100% Free built-in emojis ready for 1-click cloning directly into your Discord server."
          >
            <div style={{ padding: '16px 20px' }}>
              {loading && !appEmojis.length ? (
                <p style={{ color: '#9CA3AF', margin: 0 }}>Loading Fallen Angel Emoji Vault...</p>
              ) : filteredApp.length === 0 ? (
                <p style={{ color: '#9CA3AF', margin: 0 }}>No built-in emojis match your search.</p>
              ) : (
                <div className="fa-emoji-grid">
                  {filteredApp.map((emoji) => {
                    const alreadyInstalled = installedNameSet.has(String(emoji.name || '').toLowerCase());
                    return (
                      <div key={emoji.id} className="fa-emoji-card">
                        <div className="fa-emoji-card-top">
                          {emoji.url && <img src={emoji.url} alt={emoji.name} className="fa-emoji-thumb" loading="lazy" />}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="fa-emoji-name">:{emoji.name}:</div>
                            <div className="fa-emoji-meta">{emoji.animated ? 'Animated' : 'Static'}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={alreadyInstalled ? 'sapphire-ghost-btn' : 'sapphire-blue-btn'}
                          style={{ width: '100%', height: 32, minHeight: 32, fontSize: 12 }}
                          disabled={busyId === emoji.id}
                          onClick={() => handleInstallAppEmoji(emoji)}
                        >
                          {busyId === emoji.id ? (
                            'Installing...'
                          ) : alreadyInstalled ? (
                            <>
                              <Check size={13} /> Clone Again
                            </>
                          ) : (
                            <>
                              <Plus size={13} /> Install to Server
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </SettingsCard>
        </>
      )}
    </div>
  );
}
