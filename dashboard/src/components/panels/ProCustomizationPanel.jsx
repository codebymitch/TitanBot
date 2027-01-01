import React, { useEffect, useState } from 'react';
import {
  Bot,
  CalendarClock,
  Image as ImageIcon,
  Mic,
  Plus,
  Rss,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../api';
import {
  ChannelSelect,
  ColorPickerField,
  CustomSelect,
  GoldCrownIcon,
  ModuleHeader,
  ProBadge,
  ProFeatureLock,
  SettingRow,
  SettingsCard,
  SquashToggle,
} from '../UiPrimitives';

const FONT_OPTIONS = [
  { value: 'Space Grotesk', label: 'Space Grotesk (Modern)' },
  { value: 'Inter', label: 'Inter (Clean UI)' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono (Cyber)' },
  { value: 'Outfit', label: 'Outfit (Rounded Display)' },
  { value: 'Georgia', label: 'Georgia (Royal Serif)' },
];

const PRESENCE_OPTIONS = [
  { value: 'online', label: 'Online (Green)' },
  { value: 'idle', label: 'Idle (Amber)' },
  { value: 'dnd', label: 'Do Not Disturb (Red)' },
];

const SOCIAL_PLATFORMS = [
  { value: 'youtube', label: 'YouTube Channel / @Handle' },
  { value: 'twitch', label: 'Twitch Username' },
  { value: 'instagram', label: 'Instagram Handle' },
];

export default function ProCustomizationPanel({
  server,
  bundle,
  reloadBundle,
  addToast,
  saveConfig,
  onRequestUnlock,
}) {
  const guildId = server?.id;
  const entitlement = bundle?.entitlement || { isPro: false };
  const isPro = Boolean(entitlement?.isPro);
  const channels = bundle?.metadata?.channels || [];

  const [botNick, setBotNick] = useState(bundle?.guildConfig?.botProfile?.nick || '');
  const [botBio, setBotBio] = useState(bundle?.guildConfig?.botProfile?.bio || '');
  const [botStatusText, setBotStatusText] = useState(bundle?.guildConfig?.botProfile?.statusText || '');
  const [botPresence, setBotPresence] = useState(bundle?.guildConfig?.botProfile?.presenceStatus || 'online');
  const [botAvatarDataUri, setBotAvatarDataUri] = useState('');
  const [savingBotProfile, setSavingBotProfile] = useState(false);

  const [welcomeArtUrl, setWelcomeArtUrl] = useState(bundle?.guildConfig?.premiumCards?.welcomeCardArtUrl || '');
  const [goodbyeArtUrl, setGoodbyeArtUrl] = useState(bundle?.guildConfig?.premiumCards?.goodbyeCardArtUrl || '');
  const [levelArtUrl, setLevelArtUrl] = useState(bundle?.guildConfig?.premiumCards?.levelUpCardArtUrl || '');
  const [cardFont, setCardFont] = useState(bundle?.guildConfig?.premiumCards?.cardFont || 'Space Grotesk');
  const [cardAccentColor, setCardAccentColor] = useState(bundle?.guildConfig?.premiumCards?.accentColor || '#2563EB');
  const [savingCards, setSavingCards] = useState(false);

  // 2. AI Auto-Mod & Ticket Auto-Helper
  const [aiAutoModEnabled, setAiAutoModEnabled] = useState(Boolean(bundle?.guildConfig?.automod?.aiSmartEnabled));
  const [aiSensitivity, setAiSensitivity] = useState(bundle?.guildConfig?.automod?.aiSensitivity || 'balanced');
  const [ticketAutoHelperEnabled, setTicketAutoHelperEnabled] = useState(
    Boolean(bundle?.guildConfig?.tickets?.autoHelperEnabled || bundle?.guildConfig?.proFeatures?.ticketAutoHelperEnabled)
  );
  const [faqEntries, setFaqEntries] = useState(
    bundle?.guildConfig?.proFeatures?.ticketFaqEntries || bundle?.guildConfig?.tickets?.faqEntries || []
  );
  const [newFaqKw, setNewFaqKw] = useState('');
  const [newFaqAns, setNewFaqAns] = useState('');

  // 4. Scheduled Embeds & Social Feeds
  const [scheduledEmbeds, setScheduledEmbeds] = useState(bundle?.guildConfig?.proFeatures?.scheduledEmbeds || []);
  const [schedChannelId, setSchedChannelId] = useState('');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedDesc, setSchedDesc] = useState('');
  const [schedInterval, setSchedInterval] = useState(60);

  const [socialFeeds, setSocialFeeds] = useState(bundle?.guildConfig?.proFeatures?.socialFeeds || []);
  const [feedPlatform, setFeedPlatform] = useState('youtube');
  const [feedHandle, setFeedHandle] = useState('');
  const [feedChannelId, setFeedChannelId] = useState('');
  const [feedMessage, setFeedMessage] = useState('');

  // 5. Voice XP & Economy Branding + 6. Permanent Transcripts
  const [voiceXpEnabled, setVoiceXpEnabled] = useState(
    Boolean(bundle?.guildConfig?.leveling?.voiceXpEnabled || bundle?.guildConfig?.proFeatures?.voiceXpEnabled)
  );
  const [voiceXpPerMinute, setVoiceXpPerMinute] = useState(
    Number(bundle?.guildConfig?.leveling?.voiceXpPerMinute || bundle?.guildConfig?.proFeatures?.voiceXpPerMinute || 12)
  );
  const [currencyName, setCurrencyName] = useState(bundle?.guildConfig?.economySettings?.currencyName || 'coins');
  const [currencySymbol, setCurrencySymbol] = useState(bundle?.guildConfig?.economySettings?.currencySymbol || '$');
  const [proMultiplierEnabled, setProMultiplierEnabled] = useState(
    bundle?.guildConfig?.proFeatures?.proMultiplierEnabled !== false
  );
  const [permanentTranscripts, setPermanentTranscripts] = useState(
    Boolean(bundle?.guildConfig?.tickets?.permanentTranscripts || bundle?.guildConfig?.proFeatures?.permanentTranscriptsEnabled)
  );
  const [savingSuite, setSavingSuite] = useState(false);

  useEffect(() => {
    const gc = bundle?.guildConfig || {};
    setBotNick(gc.botProfile?.nick || '');
    setBotBio(gc.botProfile?.bio || '');
    setBotStatusText(gc.botProfile?.statusText || '');
    setBotPresence(gc.botProfile?.presenceStatus || 'online');
    setWelcomeArtUrl(gc.premiumCards?.welcomeCardArtUrl || '');
    setGoodbyeArtUrl(gc.premiumCards?.goodbyeCardArtUrl || '');
    setLevelArtUrl(gc.premiumCards?.levelUpCardArtUrl || '');
    setCardFont(gc.premiumCards?.cardFont || 'Space Grotesk');
    setCardAccentColor(gc.premiumCards?.accentColor || '#2563EB');

    setAiAutoModEnabled(Boolean(gc.automod?.aiSmartEnabled || gc.proFeatures?.aiAutoModEnabled));
    setAiSensitivity(gc.automod?.aiSensitivity || 'balanced');
    setTicketAutoHelperEnabled(Boolean(gc.tickets?.autoHelperEnabled || gc.proFeatures?.ticketAutoHelperEnabled));
    setFaqEntries(gc.proFeatures?.ticketFaqEntries || gc.tickets?.faqEntries || []);
    setScheduledEmbeds(gc.proFeatures?.scheduledEmbeds || []);
    setSocialFeeds(gc.proFeatures?.socialFeeds || []);
    setVoiceXpEnabled(Boolean(gc.leveling?.voiceXpEnabled || gc.proFeatures?.voiceXpEnabled));
    setVoiceXpPerMinute(Number(gc.leveling?.voiceXpPerMinute || gc.proFeatures?.voiceXpPerMinute || 12));
    setCurrencyName(gc.economySettings?.currencyName || 'coins');
    setCurrencySymbol(gc.economySettings?.currencySymbol || '$');
    setProMultiplierEnabled(gc.proFeatures?.proMultiplierEnabled !== false);
    setPermanentTranscripts(Boolean(gc.tickets?.permanentTranscripts || gc.proFeatures?.permanentTranscriptsEnabled));
  }, [bundle]);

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
          statusText: botStatusText.trim() || null,
          presenceStatus: botPresence,
          ...(botAvatarDataUri ? { avatarDataUri: botAvatarDataUri } : {}),
        },
        timeoutMs: 10000,
      });
      setBotAvatarDataUri('');
      addToast?.({
        type: 'success',
        title: 'White-Label Bot Identity Updated',
        message: 'Server nickname, avatar, bio & live status synced.',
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
          goodbyeCardArtUrl: goodbyeArtUrl.trim() || null,
          levelUpCardArtUrl: levelArtUrl.trim() || null,
          cardFont,
          accentColor: cardAccentColor,
        },
        timeoutMs: 8000,
      });
      addToast?.({
        type: 'success',
        title: 'Custom Card Studio Saved',
        message: 'Welcome, Goodbye & Rank card backgrounds, fonts & colors updated.',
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

  async function saveProSuite(overrides = {}) {
    setSavingSuite(true);
    const nextFaqs = overrides.faqEntries ?? faqEntries;
    const nextSched = overrides.scheduledEmbeds ?? scheduledEmbeds;
    const nextFeeds = overrides.socialFeeds ?? socialFeeds;
    const nextAi = overrides.aiAutoModEnabled ?? aiAutoModEnabled;
    const nextSens = overrides.aiSensitivity ?? aiSensitivity;
    const nextTicketHelper = overrides.ticketAutoHelperEnabled ?? ticketAutoHelperEnabled;
    const nextVoiceXp = overrides.voiceXpEnabled ?? voiceXpEnabled;
    const nextVoiceRate = overrides.voiceXpPerMinute ?? voiceXpPerMinute;
    const nextMult = overrides.proMultiplierEnabled ?? proMultiplierEnabled;
    const nextPermTx = overrides.permanentTranscripts ?? permanentTranscripts;

    try {
      await saveConfig?.('pro_features', {
        automod: {
          ...(bundle?.guildConfig?.automod || {}),
          aiSmartEnabled: nextAi,
          aiSensitivity: nextSens,
        },
        tickets: {
          ...(bundle?.guildConfig?.tickets || {}),
          autoHelperEnabled: nextTicketHelper,
          permanentTranscripts: nextPermTx,
          faqEntries: nextFaqs,
        },
        leveling: {
          ...(bundle?.guildConfig?.leveling || {}),
          voiceXpEnabled: nextVoiceXp,
          voiceXpPerMinute: Number(nextVoiceRate) || 12,
        },
        economySettings: {
          ...(bundle?.guildConfig?.economySettings || {}),
          currencyName: currencyName.trim() || 'coins',
          currencySymbol: currencySymbol.trim() || '$',
        },
        proFeatures: {
          aiAutoModEnabled: nextAi,
          ticketAutoHelperEnabled: nextTicketHelper,
          ticketFaqEntries: nextFaqs,
          voiceXpEnabled: nextVoiceXp,
          voiceXpPerMinute: Number(nextVoiceRate) || 12,
          proMultiplierEnabled: nextMult,
          permanentTranscriptsEnabled: nextPermTx,
          scheduledEmbeds: nextSched,
          socialFeeds: nextFeeds,
        },
      });
      await reloadBundle?.();
    } finally {
      setSavingSuite(false);
    }
  }

  function addFaqEntry() {
    if (!newFaqKw.trim() || !newFaqAns.trim()) return;
    const next = [
      ...faqEntries,
      { id: `faq-${Date.now()}`, keywords: newFaqKw.trim(), answer: newFaqAns.trim() },
    ];
    setFaqEntries(next);
    setNewFaqKw('');
    setNewFaqAns('');
    saveProSuite({ faqEntries: next });
  }

  function addScheduledEmbed() {
    if (!schedChannelId || !schedTitle.trim() || !schedDesc.trim()) return;
    const next = [
      ...scheduledEmbeds,
      {
        id: `sched-${Date.now()}`,
        channelId: schedChannelId,
        title: schedTitle.trim(),
        description: schedDesc.trim(),
        color: cardAccentColor,
        intervalMinutes: Math.max(15, Number(schedInterval) || 60),
        enabled: true,
        lastSentAt: null,
      },
    ];
    setScheduledEmbeds(next);
    setSchedTitle('');
    setSchedDesc('');
    saveProSuite({ scheduledEmbeds: next });
  }

  function addSocialFeed() {
    if (!feedChannelId || !feedHandle.trim()) return;
    const next = [
      ...socialFeeds,
      {
        id: `feed-${Date.now()}`,
        platform: feedPlatform,
        handle: feedHandle.trim(),
        channelId: feedChannelId,
        customMessage: feedMessage.trim() || undefined,
        enabled: true,
        lastItemId: null,
      },
    ];
    setSocialFeeds(next);
    setFeedHandle('');
    setFeedMessage('');
    saveProSuite({ socialFeeds: next });
  }

  return (
    <div className="sapphire-panel-stack fa-stack">
      <ModuleHeader
        icon={() => <GoldCrownIcon size={28} />}
        title="Pro Studio & Upgrades"
        description={
          isPro
            ? `All 6 Pro upgrades are active live on ${server?.name}.`
            : `Preview every FallenAngel Pro upgrade for ${server?.name}. Activate Pro free via Quests or upgrade anytime.`
        }
        docsSlug="pro-billing"
        rightSlot={
          isPro ? (
            <span className="fa-plan-cap-pill is-pro">
              <Zap size={12} /> 2× XP/Coins &amp; Pro Active
            </span>
          ) : (
            <button
              type="button"
              className="sapphire-blue-btn btn-3d"
              onClick={() =>
                onRequestUnlock?.({
                  name: 'FallenAngel Pro Suite',
                  description: 'Unlock White-Label Bot Identity, AI Auto-Mod, Custom Card Studio, Scheduled Feeds, Voice XP & Permanent Logs.',
                })
              }
            >
              <GoldCrownIcon size={14} />
              <span>Unlock Pro</span>
            </button>
          )
        }
      />

      {/* 1. White-Label Bot Identity */}
      <ProFeatureLock
        isPro={isPro}
        featureName="White-Label Bot Identity"
        description="Customize Fallen Angel's nickname, server avatar, bio, and live status exclusively for this server."
        onRequestUnlock={onRequestUnlock}
      >
        <SettingsCard
          title="1. White-Label Bot Identity"
          description="Custom Bot Nickname, Server Avatar, Bio & Live Status per server."
          action={isPro ? <span className="fa-plan-cap-pill is-pro"><ShieldCheck size={12} /> Unlocked</span> : <ProBadge />}
        >
          <SettingRow title="Server Bot Nickname" description="Displayed in this server's member list and messages.">
            <input
              type="text"
              className="sapphire-input"
              maxLength={32}
              value={botNick}
              onChange={(e) => setBotNick(e.target.value)}
              placeholder="e.g. FallenGuardian"
            />
          </SettingRow>

          <SettingRow title="Server Bot Bio" description="Custom server-specific bot bio (up to 190 chars).">
            <input
              type="text"
              className="sapphire-input"
              maxLength={190}
              value={botBio}
              onChange={(e) => setBotBio(e.target.value)}
              placeholder="Custom automated concierge for our server"
            />
          </SettingRow>

          <SettingRow title="Live Bot Status Text" description="Custom activity status shown for your server's branded setup.">
            <input
              type="text"
              className="sapphire-input"
              maxLength={128}
              value={botStatusText}
              onChange={(e) => setBotStatusText(e.target.value)}
              placeholder="e.g. Watching over 5,000 angels"
            />
          </SettingRow>

          <SettingRow title="Presence Mode" description="Default presence state displayed when syncing status.">
            <CustomSelect value={botPresence} onChange={setBotPresence} options={PRESENCE_OPTIONS} allowClear={false} />
          </SettingRow>

          <SettingRow title="Server Bot Avatar" description="Upload PNG/JPG/WebP/GIF (< 400 KB) to override the bot avatar on this server.">
            <label className="sapphire-ghost-btn" style={{ cursor: 'pointer' }}>
              <Upload size={14} />
              <span>{botAvatarDataUri ? 'Avatar Selected ✓' : 'Upload Avatar'}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleAvatarFile} style={{ display: 'none' }} />
            </label>
          </SettingRow>

          <div className="fa-studio-actions">
            <button type="button" className="sapphire-blue-btn btn-3d" disabled={savingBotProfile} onClick={saveBotProfile}>
              <Bot size={15} />
              <span>{savingBotProfile ? 'Syncing to Discord...' : 'Sync White-Label Bot Identity'}</span>
            </button>
          </div>
        </SettingsCard>
      </ProFeatureLock>

      {/* 2. AI Smart Auto-Mod & Ticket Auto-Helper */}
      <ProFeatureLock
        isPro={isPro}
        featureName="AI Smart Auto-Mod & Ticket Auto-Helper"
        description="Context-aware phishing/scam & toxic harassment detection plus automatic FAQ answers inside new support tickets."
        onRequestUnlock={onRequestUnlock}
      >
        <SettingsCard
          title="2. AI Smart Auto-Mod & Ticket Auto-Helper"
          description="Detect crypto drainers, Nitro scams & toxic harassment automatically + answer common support ticket questions instantly."
          action={<ProBadge />}
        >
          <SettingRow
            title="AI Smart Scam & Toxicity Shield"
            description="Analyze context (fake Nitro links, seed-phrase scams, severe harassment) beyond static keyword lists."
          >
            <SquashToggle checked={aiAutoModEnabled} onChange={setAiAutoModEnabled} label="AI Smart Auto-Mod" />
          </SettingRow>

          <SettingRow title="AI Detection Sensitivity" description="Balance strictness vs. false-positive tolerance.">
            <CustomSelect
              value={aiSensitivity}
              onChange={setAiSensitivity}
              options={[
                { value: 'relaxed', label: 'Relaxed (High-Confidence Scams Only)' },
                { value: 'balanced', label: 'Balanced (Recommended)' },
                { value: 'strict', label: 'Strict (Zero-Tolerance Protection)' },
              ]}
              allowClear={false}
            />
          </SettingRow>

          <SettingRow
            title="Ticket Auto-Helper (Instant FAQ Bot)"
            description="Automatically replies inside tickets when a member asks a question matching your FAQ triggers below."
          >
            <SquashToggle checked={ticketAutoHelperEnabled} onChange={setTicketAutoHelperEnabled} label="Ticket Auto-Helper" />
          </SettingRow>

          <div style={{ padding: '14px 20px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', marginBottom: 8 }}>
              Ticket Auto-Helper FAQ Rules ({faqEntries.length}/25)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <input
                type="text"
                className="sapphire-input"
                placeholder="Keywords (comma separated: refund, billing)"
                value={newFaqKw}
                onChange={(e) => setNewFaqKw(e.target.value)}
                style={{ flex: '1 1 200px' }}
              />
              <input
                type="text"
                className="sapphire-input"
                placeholder="Instant Auto-Reply Answer"
                value={newFaqAns}
                onChange={(e) => setNewFaqAns(e.target.value)}
                style={{ flex: '2 1 260px' }}
              />
              <button type="button" className="sapphire-ghost-btn" onClick={addFaqEntry}>
                <Plus size={14} /> Add FAQ
              </button>
            </div>
            {faqEntries.map((faq) => (
              <div
                key={faq.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'rgba(255,255,255,0.03)',
                  marginBottom: 6,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: 12, color: '#F5C418' }}>{faq.keywords}</strong>
                  <div style={{ fontSize: 12, color: '#A1A1AA' }}>{faq.answer}</div>
                </div>
                <button
                  type="button"
                  className="sapphire-danger-btn"
                  style={{ height: 30, minHeight: 30, padding: '0 8px' }}
                  onClick={() => {
                    const next = faqEntries.filter((x) => x.id !== faq.id);
                    setFaqEntries(next);
                    saveProSuite({ faqEntries: next });
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </SettingsCard>
      </ProFeatureLock>

      {/* 3. Custom Card Studio */}
      <ProFeatureLock
        isPro={isPro}
        featureName="Custom Card Studio"
        description="Set custom Welcome, Goodbye & Rank Card background URLs, typography fonts, and accent colors."
        onRequestUnlock={onRequestUnlock}
      >
        <SettingsCard
          title="3. Custom Card Studio (Welcome, Goodbye & Rank)"
          description="Custom background artwork, typography & accent branding rendered live on member cards."
          action={<ProBadge />}
        >
          <SettingRow title="Welcome Card Background URL" description="Direct HTTPS image URL for join banners.">
            <input type="url" className="sapphire-input" value={welcomeArtUrl} onChange={(e) => setWelcomeArtUrl(e.target.value)} placeholder="https://cdn.example.com/welcome-bg.png" />
          </SettingRow>

          <SettingRow title="Goodbye Card Background URL" description="Direct HTTPS image URL for member leave banners.">
            <input type="url" className="sapphire-input" value={goodbyeArtUrl} onChange={(e) => setGoodbyeArtUrl(e.target.value)} placeholder="https://cdn.example.com/goodbye-bg.png" />
          </SettingRow>

          <SettingRow title="Rank / Level-Up Card Background URL" description="Direct HTTPS image URL for /rank and level-up cards.">
            <input type="url" className="sapphire-input" value={levelArtUrl} onChange={(e) => setLevelArtUrl(e.target.value)} placeholder="https://cdn.example.com/rank-bg.png" />
          </SettingRow>

          <SettingRow title="Card Typography Font" description="Canvas font family rendered across Welcome, Goodbye & Rank cards.">
            <CustomSelect value={cardFont} onChange={setCardFont} options={FONT_OPTIONS} allowClear={false} />
          </SettingRow>

          <SettingRow title="Card Accent Color" description="Primary neon trim & XP progress bar color.">
            <ColorPickerField label="Card accent color" value={cardAccentColor} onChange={setCardAccentColor} />
          </SettingRow>

          <div className="fa-studio-actions">
            <button type="button" className="sapphire-blue-btn btn-3d" disabled={savingCards} onClick={savePremiumCards}>
              <ImageIcon size={15} />
              <span>{savingCards ? 'Saving Card Studio...' : 'Save Custom Card Studio'}</span>
            </button>
          </div>
        </SettingsCard>
      </ProFeatureLock>

      {/* 4. Scheduled Embeds & Social Feeds */}
      <ProFeatureLock
        isPro={isPro}
        featureName="Scheduled Embeds & Social Feeds"
        description="Automate recurring announcements and post instant YouTube, Twitch & Instagram feed alerts."
        onRequestUnlock={onRequestUnlock}
      >
        <SettingsCard
          title="4. Scheduled Embeds & Social Feeds"
          description="Timed recurring embeds plus automated YouTube, Twitch & Instagram notifications."
          action={<ProBadge />}
        >
          <div style={{ padding: '14px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, color: '#fff', marginBottom: 10 }}>
              <CalendarClock size={15} style={{ color: '#F5C418' }} /> Scheduled Timed Announcements ({scheduledEmbeds.length}/15)
            </div>
            <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ flex: '1 1 200px' }}>
                  <ChannelSelect channels={channels} value={schedChannelId} onChange={setSchedChannelId} placeholder="Select target channel" />
                </div>
                <input
                  type="text"
                  className="sapphire-input"
                  placeholder="Embed title"
                  value={schedTitle}
                  onChange={(e) => setSchedTitle(e.target.value)}
                  style={{ flex: '1 1 180px' }}
                />
                <input
                  type="number"
                  className="sapphire-input"
                  min={15}
                  max={10080}
                  value={schedInterval}
                  onChange={(e) => setSchedInterval(e.target.value)}
                  placeholder="Every (mins)"
                  style={{ width: 120 }}
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  className="sapphire-input"
                  placeholder="Announcement body text..."
                  value={schedDesc}
                  onChange={(e) => setSchedDesc(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button type="button" className="sapphire-ghost-btn" onClick={addScheduledEmbed}>
                  <Plus size={14} /> Add Schedule
                </button>
              </div>
            </div>

            {scheduledEmbeds.map((item) => (
              <div
                key={item.id}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 8, background: 'rgba(255,255,255,0.03)', marginBottom: 6 }}
              >
                <div>
                  <strong style={{ fontSize: 12.5, color: '#fff' }}>{item.title}</strong>
                  <span style={{ fontSize: 11.5, color: '#9CA3AF', marginLeft: 8 }}>Every {item.intervalMinutes} min</span>
                </div>
                <button
                  type="button"
                  className="sapphire-danger-btn"
                  style={{ height: 30, minHeight: 30, padding: '0 8px' }}
                  onClick={() => {
                    const next = scheduledEmbeds.filter((x) => x.id !== item.id);
                    setScheduledEmbeds(next);
                    saveProSuite({ scheduledEmbeds: next });
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>

          <div style={{ padding: '14px 20px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, color: '#fff', marginBottom: 10 }}>
              <Rss size={15} style={{ color: '#F5C418' }} /> Social Media Post Alerts ({socialFeeds.length}/15)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div style={{ width: 170 }}>
                <CustomSelect value={feedPlatform} onChange={setFeedPlatform} options={SOCIAL_PLATFORMS} allowClear={false} />
              </div>
              <input
                type="text"
                className="sapphire-input"
                placeholder={feedPlatform === 'youtube' ? 'Channel ID or @handle' : 'Username / Handle'}
                value={feedHandle}
                onChange={(e) => setFeedHandle(e.target.value)}
                style={{ flex: '1 1 160px' }}
              />
              <div style={{ flex: '1 1 180px' }}>
                <ChannelSelect channels={channels} value={feedChannelId} onChange={setFeedChannelId} placeholder="Alert channel" />
              </div>
              <button type="button" className="sapphire-ghost-btn" onClick={addSocialFeed}>
                <Plus size={14} /> Add Feed
              </button>
            </div>
            {socialFeeds.map((f) => (
              <div
                key={f.id}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 8, background: 'rgba(255,255,255,0.03)', marginBottom: 6 }}
              >
                <div>
                  <strong style={{ fontSize: 12.5, color: '#F5C418', textTransform: 'uppercase' }}>{f.platform}</strong>
                  <span style={{ fontSize: 12.5, color: '#fff', marginLeft: 8 }}>{f.handle}</span>
                </div>
                <button
                  type="button"
                  className="sapphire-danger-btn"
                  style={{ height: 30, minHeight: 30, padding: '0 8px' }}
                  onClick={() => {
                    const next = socialFeeds.filter((x) => x.id !== f.id);
                    setSocialFeeds(next);
                    saveProSuite({ socialFeeds: next });
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </SettingsCard>
      </ProFeatureLock>

      {/* 5 & 6. Voice XP, Custom Economy Branding, 2x Boost & Permanent Transcripts */}
      <ProFeatureLock
        isPro={isPro}
        featureName="Voice XP, Economy Branding & Permanent Logs"
        description="Award VC XP, customize server currency branding, apply 2× Server XP/Coin Boost, and unlock permanent ticket transcripts."
        onRequestUnlock={onRequestUnlock}
      >
        <SettingsCard
          title="5 & 6. Voice XP, Economy Branding & Permanent Transcripts"
          description="Turn voice activity into XP, brand your server currency, enable 2× Pro Boosts & keep unlimited transcript history."
          action={<ProBadge />}
        >
          <SettingRow title="Voice Channel XP" description="Award XP per active minute in voice channels (non-muted, non-AFK).">
            <SquashToggle checked={voiceXpEnabled} onChange={setVoiceXpEnabled} label="Voice XP" />
          </SettingRow>

          <SettingRow title="Base Voice XP per Minute" description="XP awarded per minute in VC (before 2× Pro multiplier).">
            <input
              type="number"
              className="sapphire-input"
              min={1}
              max={120}
              value={voiceXpPerMinute}
              onChange={(e) => setVoiceXpPerMinute(Number(e.target.value) || 12)}
              style={{ width: 110 }}
            />
          </SettingRow>

          <SettingRow title="Custom Currency Name & Icon" description="Server-wide currency branding used in /balance, /work & casino.">
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="sapphire-input"
                maxLength={8}
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                placeholder="💎"
                style={{ width: 70, textAlign: 'center' }}
              />
              <input
                type="text"
                className="sapphire-input"
                maxLength={32}
                value={currencyName}
                onChange={(e) => setCurrencyName(e.target.value)}
                placeholder="rubies"
                style={{ width: 160 }}
              />
            </div>
          </SettingRow>

          <SettingRow title="2× Server XP & Coin Boost" description="Double all earned server XP and economy payouts while Pro is active.">
            <SquashToggle checked={proMultiplierEnabled} onChange={setProMultiplierEnabled} label="2× Pro Boost" />
          </SettingRow>

          <SettingRow title="Permanent Ticket Transcripts & Audit Retention" description="Keep unlimited ticket HTML/PDF transcripts and mod audit history forever.">
            <SquashToggle checked={permanentTranscripts} onChange={setPermanentTranscripts} label="Permanent Transcripts" />
          </SettingRow>

          <div className="fa-studio-actions">
            <button type="button" className="sapphire-blue-btn btn-3d" disabled={savingSuite} onClick={() => saveProSuite()}>
              <Save size={15} />
              <span>{savingSuite ? 'Saving Pro Upgrades...' : 'Save Pro Automation & Boosts'}</span>
            </button>
          </div>
        </SettingsCard>
      </ProFeatureLock>
    </div>
  );
}
