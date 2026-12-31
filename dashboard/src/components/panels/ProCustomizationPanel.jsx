import React, { useEffect, useState } from 'react';
import { Bot, Crown, Image as ImageIcon, Save, ShieldCheck, Upload, Zap } from 'lucide-react';
import { apiRequest } from '../../api';
import {
  ColorPickerField,
  ModuleHeader,
  SettingRow,
  SettingsCard,
} from '../UiPrimitives';

export default function ProCustomizationPanel({ server, bundle, reloadBundle, addToast }) {
  const guildId = server?.id;
  const entitlement = bundle?.entitlement || { isPro: false };

  const [botNick, setBotNick] = useState(bundle?.guildConfig?.botProfile?.nick || '');
  const [botBio, setBotBio] = useState(bundle?.guildConfig?.botProfile?.bio || '');
  const [botAvatarDataUri, setBotAvatarDataUri] = useState('');
  const [savingBotProfile, setSavingBotProfile] = useState(false);

  const [welcomeArtUrl, setWelcomeArtUrl] = useState(bundle?.guildConfig?.premiumCards?.welcomeCardArtUrl || '');
  const [levelArtUrl, setLevelArtUrl] = useState(bundle?.guildConfig?.premiumCards?.levelUpCardArtUrl || '');
  const [cardAccentColor, setCardAccentColor] = useState(bundle?.guildConfig?.premiumCards?.accentColor || '#2563EB');
  const [savingCards, setSavingCards] = useState(false);

  useEffect(() => {
    setBotNick(bundle?.guildConfig?.botProfile?.nick || '');
    setBotBio(bundle?.guildConfig?.botProfile?.bio || '');
    setWelcomeArtUrl(bundle?.guildConfig?.premiumCards?.welcomeCardArtUrl || '');
    setLevelArtUrl(bundle?.guildConfig?.premiumCards?.levelUpCardArtUrl || '');
    setCardAccentColor(bundle?.guildConfig?.premiumCards?.accentColor || '#2563EB');
  }, [bundle]);

  if (!entitlement?.isPro) {
    return null;
  }

  function handleAvatarFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 400_000) {
      addToast?.({
        type: 'error',
        title: 'Image Too Large',
        message: 'Server bot avatar image must be under 400 KB.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setBotAvatarDataUri(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function saveBotProfile() {
    setSavingBotProfile(true);
    try {
      await apiRequest(`/api/guilds/${guildId}/bot-profile`, {
        method: 'POST',
        body: {
          nick: botNick.trim() || null,
          bio: botBio.trim() || null,
          ...(botAvatarDataUri ? { avatarDataUri: botAvatarDataUri } : {}),
        },
        timeoutMs: 10000,
      });
      setBotAvatarDataUri('');
      addToast?.({
        type: 'success',
        title: 'White-Label Bot Profile Updated',
        message: 'Server nickname, avatar & bio synced with Discord.',
      });
      await reloadBundle?.();
    } catch (err) {
      addToast?.({
        type: 'error',
        title: 'Could Not Update Bot Profile',
        message: err.message || 'Failed to update bot profile.',
      });
    } finally {
      setSavingBotProfile(false);
    }
  }

  async function savePremiumCards() {
    setSavingCards(true);
    try {
      await apiRequest(`/api/guilds/${guildId}/premium-cards`, {
        method: 'POST',
        body: {
          welcomeCardArtUrl: welcomeArtUrl.trim() || null,
          levelUpCardArtUrl: levelArtUrl.trim() || null,
          accentColor: cardAccentColor,
        },
        timeoutMs: 8000,
      });
      addToast?.({
        type: 'success',
        title: 'Card Studio Saved',
        message: 'Custom Welcome & Rank card art updated for this server.',
      });
      await reloadBundle?.();
    } catch (err) {
      addToast?.({
        type: 'error',
        title: 'Could Not Save Card Studio',
        message: err.message || 'Failed to save custom card art.',
      });
    } finally {
      setSavingCards(false);
    }
  }

  return (
    <div className="sapphire-panel-stack fa-stack">
      <ModuleHeader
        icon={Crown}
        title="Pro Customization"
        description={`Exclusive white-label identity, custom Welcome/Rank card art, permanent transcripts & 2× Economy/XP boosts active for ${server?.name}.`}
        docsSlug="pro-billing"
        rightSlot={
          <span className="fa-plan-cap-pill is-pro">
            <Zap size={12} /> 2× XP/Coins &amp; Permanent Transcripts Active
          </span>
        }
      />

      <SettingsCard
        title="White-Label Bot Identity (This Server Only)"
        description="Customize Fallen Angel's nickname, bio, and avatar via Discord PATCH /guilds/{guildId}/members/@me."
        action={<span className="fa-plan-cap-pill is-pro"><ShieldCheck size={12} /> Active on {server?.name}</span>}
      >
        <SettingRow
          title="Server Bot Nickname"
          description="Displayed exclusively in this server's member list and messages."
        >
          <input
            type="text"
            className="sapphire-input"
            maxLength={32}
            value={botNick}
            onChange={(e) => setBotNick(e.target.value)}
            placeholder="e.g. FallenGuardian"
          />
        </SettingRow>

        <SettingRow
          title="Server Bot Bio"
          description="Custom server-specific bot bio (up to 190 chars)."
        >
          <input
            type="text"
            className="sapphire-input"
            maxLength={190}
            value={botBio}
            onChange={(e) => setBotBio(e.target.value)}
            placeholder="Custom automated concierge for our server"
          />
        </SettingRow>

        <SettingRow
          title="Server Bot Avatar"
          description="Upload PNG/JPG/WebP/GIF (< 400 KB) to override the bot avatar on this server."
        >
          <label className="sapphire-ghost-btn">
            <Upload size={14} />
            <span>{botAvatarDataUri ? 'Avatar Selected' : 'Upload Avatar'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleAvatarFile}
              style={{ display: 'none' }}
            />
          </label>
        </SettingRow>

        <div className="fa-studio-actions">
          <button
            type="button"
            className="sapphire-blue-btn btn-3d"
            disabled={savingBotProfile}
            onClick={saveBotProfile}
          >
            <Bot size={15} />
            <span>{savingBotProfile ? 'Syncing to Discord...' : 'Sync White-Label Bot Profile'}</span>
          </button>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Custom Welcome & Rank Card Studio"
        description="Render custom HTTPS artwork and accent branding behind member welcome banners and /rank cards."
      >
        <SettingRow
          title="Welcome Card Art URL"
          description="Direct HTTPS image URL for join banners."
        >
          <input
            type="url"
            className="sapphire-input"
            value={welcomeArtUrl}
            onChange={(e) => setWelcomeArtUrl(e.target.value)}
            placeholder="https://cdn.example.com/welcome-bg.png"
          />
        </SettingRow>

        <SettingRow
          title="Level-Up / Rank Card Art URL"
          description="Direct HTTPS image URL for /rank and level-up cards."
        >
          <input
            type="url"
            className="sapphire-input"
            value={levelArtUrl}
            onChange={(e) => setLevelArtUrl(e.target.value)}
            placeholder="https://cdn.example.com/rank-bg.png"
          />
        </SettingRow>

        <SettingRow
          title="Card Accent Color"
          description="Highlight color across your server's custom cards."
        >
          <ColorPickerField
            label="Card accent color"
            value={cardAccentColor}
            onChange={setCardAccentColor}
          />
        </SettingRow>

        <div className="fa-studio-actions">
          <button
            type="button"
            className="sapphire-blue-btn btn-3d"
            disabled={savingCards}
            onClick={savePremiumCards}
          >
            <ImageIcon size={15} />
            <Save size={14} />
            <span>{savingCards ? 'Saving Card Studio...' : 'Save Custom Card Art'}</span>
          </button>
        </div>
      </SettingsCard>
    </div>
  );
}
