// dashboard/lib/db.js — Direct Neon Serverless PostgreSQL access shared with FallenAngel bot

import pg from 'pg';
import {
  FREE_PLAN_LIMITS,
  PRO_PLAN_LIMITS,
  compareTiers,
  detectTierForMemberCount,
} from './premiumConfig.js';
import {
  DEFAULT_RULES_EMBEDS,
  DEFAULT_TICKET_PANEL,
  DEFAULT_WELCOME_TEMPLATE,
} from './botDefaults.js';
import {
  BOT_DEFAULT_TEMPLATES,
  LEGACY_STUB_STRINGS,
  coalesceBotField,
} from '../src/config/botDefaultTemplates.js';

const { Pool } = pg;

let pool = null;
let authSchemaPromise = null;
let billingSchemaPromise = null;

export const GUILD_CONFIG_DEFAULTS = {
  prefix: '!',
  modRole: null,
  adminRole: null,
  welcomeChannel: null,
  welcomeMessage: DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
  autoRole: null,
  dmOnClose: true,
  maxTicketsPerUser: 3,
  ticketCategoryId: null,
  ticketClosedCategoryId: null,
  ticketStaffRoleId: null,
  ticketPanelChannelId: null,
  ticketPanelMessageId: null,
  ticketLogsChannelId: null,
  ticketTranscriptChannelId: null,
  ticketPanelMessage: DEFAULT_TICKET_PANEL.description,
  ticketButtonLabel: DEFAULT_TICKET_PANEL.buttonLabel,
  tickets: {
    enablePriority: false,
    autoHelperEnabled: false,
    permanentTranscripts: false,
    faqEntries: [],
  },
  birthdayChannelId: null,
  birthdayRoleId: null,
  premiumRoleId: null,
  disabledCommands: {},
  disabledCategories: {},
  commandRestrictions: {},
  automod: {
    enabled: true,
    mode: 'medium',
    configuredInDashboard: false,
    aiSmartEnabled: false,
    aiSensitivity: 'balanced',
    spamEnabled: true,
    spamThreshold: 6,
    spamWindowSec: 5,
    repeatSpamThreshold: 4,
    repeatSpamWindowSec: 8,
    mentionsEnabled: false,
    maxMentions: 5,
    linksEnabled: false,
    invitesBlocked: false,
    allowedDomains: [],
    badWordsEnabled: true,
    badWords: [],
    capsEnabled: false,
    capsPercent: 80,
    raidEnabled: false,
    raidThreshold: 10,
    raidWindowSec: 10,
    raidAction: 'timeout',
    punishment: 'escalate',
    timeoutMinutes: 5,
    mutedRoleId: null,
    ignoredChannelIds: [],
    ignoredRoleIds: [],
    warnEscalation: {
      enabled: false,
      threshold: 3,
      action: 'timeout',
      durationMinutes: 30,
    },
  },
  music: {
    djRoleId: null,
    defaultVolume: 75,
    restrictedChannelIds: [],
    twentyFourSeven: false,
  },
  leveling: {
    enabled: true,
    voiceXpEnabled: false,
    voiceXpPerMinute: 12,
    xpPerMessage: { min: 15, max: 25 },
    xpCooldown: 20,
    levelUpMessage: '{user} has leveled up to level {level}!',
    levelUpChannel: null,
    ignoredChannels: [],
    ignoredRoles: [],
    blacklistedUsers: [],
    roleRewards: {},
    announceLevelUp: true,
    xpMultiplier: 1,
  },
  economySettings: {
    enabled: true,
    currencyName: 'coins',
    currencySymbol: '$',
    dailyAmount: 100,
    workMin: 10,
    workMax: 100,
    startingBalance: 0,
    bailMultiplier: 0.75,
    minBet: 10,
    defaultBet: 100,
    casinoEnabled: true,
  },
  logging: {
    enabled: false,
    channels: { audit: null, applications: null, reports: null },
    ignore: { users: [], channels: [] },
    enabledEvents: {},
  },
  verification: {
    enabled: false,
    channelId: null,
    messageId: null,
    roleId: null,
    message: 'Click the button below to verify your account and unlock the server.',
    buttonText: 'Verify Me',
    autoVerify: {
      enabled: false,
      criteria: 'none',
      accountAgeDays: null,
      roleId: null,
    },
  },
  templates: {
    welcomeMessage: DEFAULT_WELCOME_TEMPLATE.welcomeMessage,
    boostMessage: DEFAULT_WELCOME_TEMPLATE.boostMessage,
    boostChannelId: null,
    rulesEmbeds: DEFAULT_RULES_EMBEDS.map((e) => ({ ...e })),
    infoGuides: [],
    customEmbeds: [],
    ticketPanel: { ...DEFAULT_TICKET_PANEL },
  },
  botProfile: {
    nick: null,
    bio: null,
    statusText: null,
    presenceStatus: 'online',
  },
  premiumCards: {
    welcomeCardArtUrl: null,
    goodbyeCardArtUrl: null,
    levelUpCardArtUrl: null,
    cardFont: 'Space Grotesk',
    accentColor: '#3b82f6',
  },
  proFeatures: {
    aiAutoModEnabled: false,
    ticketAutoHelperEnabled: false,
    ticketFaqEntries: [],
    voiceXpEnabled: false,
    voiceXpPerMinute: 12,
    proMultiplierEnabled: true,
    permanentTranscriptsEnabled: false,
    scheduledEmbeds: [],
    socialFeeds: [],
  },
  customCommands: [],
};

export function getDbUrl() {
  return (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
}

export function getPool() {
  const dbUrl = getDbUrl();
  if (!dbUrl) return null;
  if (!pool) {
    const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
    const needsSsl =
      isProd ||
      /sslmode=(require|verify-ca|verify-full|prefer)/i.test(dbUrl) ||
      /neon\.tech/i.test(dbUrl);
    pool = new Pool({
      connectionString: dbUrl,
      max: process.env.VERCEL ? 3 : 10,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 15_000,
      ssl: needsSsl ? { rejectUnauthorized: false } : false,
    });
    pool.on('error', (err) => {
      console.warn('Dashboard PG idle client reset:', err?.message || err);
    });
  }
  return pool;
}

export function requirePool() {
  const p = getPool();
  if (!p) {
    const err = new Error('DATABASE_URL / POSTGRES_URL is not configured in environment variables.');
    err.statusCode = 503;
    throw err;
  }
  return p;
}

export function setPoolForTesting(customPool) {
  pool = customPool;
  authSchemaPromise = null;
  billingSchemaPromise = null;
}

export async function ensureBillingSchema() {
  const p = getPool();
  if (!p) return;
  if (!billingSchemaPromise) {
    billingSchemaPromise = (async () => {
      await p.query(`
        CREATE TABLE IF NOT EXISTS guild_subscriptions (
          guild_id VARCHAR(20) PRIMARY KEY,
          tier VARCHAR(16) NOT NULL DEFAULT 'free',
          billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly',
          currency VARCHAR(8) NOT NULL DEFAULT 'USD',
          status VARCHAR(24) NOT NULL DEFAULT 'free',
          unlock_source VARCHAR(32),
          instagram_username TEXT,
          expires_at BIGINT,
          remaining_ms BIGINT NOT NULL DEFAULT 0,
          pause_reason TEXT,
          owner_id TEXT,
          topgg_claimed_at BIGINT,
          milestone_50_claimed BOOLEAN NOT NULL DEFAULT FALSE,
          milestone_notified_at BIGINT,
          provider VARCHAR(24),
          provider_customer_id TEXT,
          provider_subscription_id TEXT,
          last_payment_id TEXT,
          member_limit INTEGER DEFAULT 1000,
          auto_scale_tier BOOLEAN DEFAULT TRUE,
          grace_period_until TIMESTAMPTZ,
          grace_target_tier VARCHAR(16),
          grace_notified_at TIMESTAMPTZ,
          current_period_start TIMESTAMPTZ,
          current_period_end TIMESTAMPTZ,
          cancel_at_period_end BOOLEAN DEFAULT FALSE,
          entitlement_id TEXT,
          sku_id TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS tier VARCHAR(20) NOT NULL DEFAULT 'mini';
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly';
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'USD';
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'free';
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS member_limit INTEGER DEFAULT 1000;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS auto_scale_tier BOOLEAN DEFAULT TRUE;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS grace_period_until TIMESTAMPTZ;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS grace_target_tier VARCHAR(20);
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS grace_notified_at TIMESTAMPTZ;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS provider VARCHAR(32);
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS provider_customer_id TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS provider_subscription_id TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS last_payment_id TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS current_period_start TIMESTAMPTZ;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN DEFAULT FALSE;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS entitlement_id TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS sku_id TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS unlock_source VARCHAR(32);
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS instagram_username TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS expires_at BIGINT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS remaining_ms BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS pause_reason TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS owner_id TEXT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS topgg_claimed_at BIGINT;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS milestone_50_claimed BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE guild_subscriptions ADD COLUMN IF NOT EXISTS milestone_notified_at BIGINT;
        CREATE TABLE IF NOT EXISTS promo_codes (
          code TEXT PRIMARY KEY,
          duration_days INTEGER NOT NULL DEFAULT 7,
          max_uses INTEGER NOT NULL DEFAULT 1,
          used_count INTEGER NOT NULL DEFAULT 0,
          expires_at BIGINT,
          created_by TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS promo_redemptions (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL,
          guild_id VARCHAR(20) NOT NULL,
          redeemed_by TEXT,
          redeemed_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE (code, guild_id)
        );
        CREATE TABLE IF NOT EXISTS topgg_vote_claims (
          user_id VARCHAR(20) PRIMARY KEY,
          last_claimed_at BIGINT NOT NULL,
          last_guild_id VARCHAR(20)
        );
        CREATE TABLE IF NOT EXISTS billing_events (
          event_id TEXT PRIMARY KEY,
          provider VARCHAR(24) NOT NULL,
          guild_id VARCHAR(20),
          event_type VARCHAR(120) NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'processed',
          payload JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS custom_commands (
          guild_id VARCHAR(20) NOT NULL,
          name VARCHAR(64) NOT NULL,
          response TEXT NOT NULL,
          title VARCHAR(256),
          created_by VARCHAR(20),
          uses INTEGER DEFAULT 0,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (guild_id, name)
        );
        CREATE TABLE IF NOT EXISTS guild_sync_status (
          guild_id VARCHAR(20) PRIMARY KEY,
          last_synced_at TIMESTAMPTZ DEFAULT NOW(),
          last_sync_status VARCHAR(32) NOT NULL DEFAULT 'synced',
          last_sync_error TEXT
        );
        CREATE TABLE IF NOT EXISTS dashboard_audit_logs (
          id SERIAL PRIMARY KEY,
          guild_id VARCHAR(20) NOT NULL,
          user_id VARCHAR(20) NOT NULL,
          user_tag TEXT NOT NULL,
          module VARCHAR(64) NOT NULL,
          summary TEXT NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'synced',
          detail TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_guild_subscriptions_guild_id ON guild_subscriptions (guild_id);
        CREATE INDEX IF NOT EXISTS idx_guild_subscriptions_status ON guild_subscriptions (status);
        CREATE INDEX IF NOT EXISTS idx_guild_subscriptions_insta ON guild_subscriptions (LOWER(instagram_username));
        CREATE INDEX IF NOT EXISTS idx_promo_redemptions_guild ON promo_redemptions (guild_id);
        CREATE INDEX IF NOT EXISTS idx_billing_events_guild_id ON billing_events (guild_id);
        CREATE INDEX IF NOT EXISTS idx_custom_commands_guild_id ON custom_commands (guild_id);
        CREATE INDEX IF NOT EXISTS idx_dashboard_audit_logs_guild ON dashboard_audit_logs (guild_id, created_at DESC);
      `);

      const indexQueries = [
        `CREATE INDEX IF NOT EXISTS idx_user_levels_guild_id ON user_levels (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_user_levels_guild_user ON user_levels (guild_id, user_id)`,
        `CREATE INDEX IF NOT EXISTS idx_economy_guild_id ON economy (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_economy_guild_user ON economy (guild_id, user_id)`,
        `CREATE INDEX IF NOT EXISTS idx_warnings_guild_id ON warnings (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_warnings_guild_user ON warnings (guild_id, user_id)`,
        `CREATE INDEX IF NOT EXISTS idx_tickets_guild_id ON tickets (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_tickets_guild_user ON tickets (guild_id, user_id)`,
        `CREATE INDEX IF NOT EXISTS idx_ticket_transcripts_guild_id ON ticket_transcripts (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_ticket_transcripts_guild_user ON ticket_transcripts (guild_id, owner_user_id)`,
        `CREATE INDEX IF NOT EXISTS idx_giveaways_guild_id ON giveaways (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_giveaways_kv_guild_id ON giveaways_kv (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_mod_cases_guild_id ON mod_cases (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_mod_cases_guild_user ON mod_cases (guild_id, user_id)`,
        `CREATE INDEX IF NOT EXISTS idx_automod_strikes_guild_id ON automod_strikes (guild_id)`,
        `CREATE INDEX IF NOT EXISTS idx_automod_strikes_guild_user ON automod_strikes (guild_id, user_id)`,
      ];
      await Promise.all(indexQueries.map((sql) => p.query(sql).catch(() => {})));
    })().catch((error) => {
      billingSchemaPromise = null;
      throw error;
    });
  }
  return billingSchemaPromise;
}

export async function ensureAuthSchema() {
  const p = getPool();
  if (!p) return;
  if (!authSchemaPromise) {
    authSchemaPromise = p
      .query(`
        CREATE TABLE IF NOT EXISTS fa_sessions (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE TABLE IF NOT EXISTS fa_oauth_states (
          state TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          data JSONB NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS fa_sessions_expiry_idx ON fa_sessions (expires_at);
        CREATE INDEX IF NOT EXISTS fa_oauth_states_expiry_idx ON fa_oauth_states (expires_at);
      `)
      .catch((error) => {
        authSchemaPromise = null;
        throw error;
      });
  }
  return authSchemaPromise;
}

export async function ensureGuildRow(p, guildId) {
  await p.query(
    `INSERT INTO guilds (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`,
    [guildId]
  );
}

export async function ensureUserRow(p, userId) {
  await p.query(
    `INSERT INTO users (id, created_at) VALUES ($1, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`,
    [userId]
  );
}

function deepMergeConfig(base, patch) {
  const result = { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      base[key] &&
      typeof base[key] === 'object' &&
      !Array.isArray(base[key])
    ) {
      result[key] = deepMergeConfig(base[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function normalizeGuildConfig(raw = {}) {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const merged = deepMergeConfig(GUILD_CONFIG_DEFAULTS, safe);

  merged.welcomeMessage = coalesceBotField(
    merged.welcomeMessage,
    LEGACY_STUB_STRINGS.welcomeMessage,
    BOT_DEFAULT_TEMPLATES.welcome.welcomeContent
  );
  merged.ticketPanelMessage = coalesceBotField(
    merged.ticketPanelMessage,
    LEGACY_STUB_STRINGS.ticketDescription,
    BOT_DEFAULT_TEMPLATES.tickets.description
  );
  merged.ticketButtonLabel = coalesceBotField(
    merged.ticketButtonLabel,
    LEGACY_STUB_STRINGS.ticketButton,
    BOT_DEFAULT_TEMPLATES.tickets.buttonLabel
  );

  const curTpl = merged.templates && typeof merged.templates === 'object' ? merged.templates : {};
  const curTicketTpl = curTpl.ticketPanel && typeof curTpl.ticketPanel === 'object' ? curTpl.ticketPanel : {};
  const curRules = Array.isArray(curTpl.rulesEmbeds) ? curTpl.rulesEmbeds : [];
  const isLegacyRulesStub =
    curRules.length === 0 ||
    (curRules.length === 1 && LEGACY_STUB_STRINGS.rulesTitle.has(String(curRules[0]?.title || '').trim()));

  merged.templates = {
    ...curTpl,
    welcomeMessage: coalesceBotField(
      curTpl.welcomeMessage,
      LEGACY_STUB_STRINGS.welcomeMessage,
      BOT_DEFAULT_TEMPLATES.welcome.welcomeContent
    ),
    boostMessage: coalesceBotField(
      curTpl.boostMessage,
      LEGACY_STUB_STRINGS.boostMessage,
      BOT_DEFAULT_TEMPLATES.welcome.boostMessage
    ),
    rulesEmbeds: isLegacyRulesStub
      ? DEFAULT_RULES_EMBEDS.map((e) => ({ ...e }))
      : curRules,
    ticketPanel: {
      ...curTicketTpl,
      title: coalesceBotField(curTicketTpl.title, LEGACY_STUB_STRINGS.ticketTitle, BOT_DEFAULT_TEMPLATES.tickets.title),
      color: curTicketTpl.color || BOT_DEFAULT_TEMPLATES.tickets.color,
      description: coalesceBotField(
        curTicketTpl.description,
        LEGACY_STUB_STRINGS.ticketDescription,
        BOT_DEFAULT_TEMPLATES.tickets.description
      ),
      footer: coalesceBotField(curTicketTpl.footer, LEGACY_STUB_STRINGS.ticketFooter, BOT_DEFAULT_TEMPLATES.tickets.footer),
      buttonLabel: coalesceBotField(
        curTicketTpl.buttonLabel,
        LEGACY_STUB_STRINGS.ticketButton,
        BOT_DEFAULT_TEMPLATES.tickets.buttonLabel
      ),
    },
  };

  // Normalize legacy logging fields if present
  const auditChannel =
    merged.logging?.channels?.audit ??
    merged.logging?.channelId ??
    safe.logChannelId ??
    null;
  const reportsChannel = merged.logging?.channels?.reports ?? safe.reportChannelId ?? null;
  const applicationsChannel = merged.logging?.channels?.applications ?? null;

  merged.logging = {
    enabled: Boolean(merged.logging?.enabled),
    channels: {
      audit: auditChannel,
      applications: applicationsChannel,
      reports: reportsChannel,
    },
    ignore: {
      users: Array.isArray(merged.logging?.ignore?.users) ? merged.logging.ignore.users : [],
      channels: Array.isArray(merged.logging?.ignore?.channels) ? merged.logging.ignore.channels : [],
    },
    enabledEvents:
      merged.logging?.enabledEvents && typeof merged.logging?.enabledEvents === 'object'
        ? merged.logging.enabledEvents
        : {},
  };

  return merged;
}

export async function getGuildConfig(guildId) {
  const p = requirePool();
  const res = await p.query(`SELECT config FROM guilds WHERE id = $1 LIMIT 1`, [guildId]);
  const raw = res.rows[0]?.config || {};
  return normalizeGuildConfig(raw);
}

export async function patchGuildConfig(guildId, patch) {
  const p = requirePool();
  const res = await p.query(`SELECT config FROM guilds WHERE id = $1 LIMIT 1`, [guildId]);
  const current = normalizeGuildConfig(res.rows[0]?.config || {});
  const merged = normalizeGuildConfig(deepMergeConfig(current, patch));

  await p.query(
    `INSERT INTO guilds (id, config, updated_at)
     VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
     ON CONFLICT (id) DO UPDATE SET config = $2::jsonb, updated_at = CURRENT_TIMESTAMP`,
    [guildId, JSON.stringify(merged)]
  );
  return merged;
}

export async function getWelcomeConfig(guildId) {
  const p = requirePool();
  const res = await p.query(`SELECT config FROM welcome_configs WHERE guild_id = $1 LIMIT 1`, [guildId]).catch(() => ({ rows: [] }));
  const cfg = res.rows[0]?.config || {};
  return {
    enabled: Boolean(cfg.enabled),
    channelId: cfg.channelId || null,
    welcomeMessage: coalesceBotField(
      cfg.welcomeMessage,
      LEGACY_STUB_STRINGS.welcomeMessage,
      BOT_DEFAULT_TEMPLATES.welcome.welcomeContent
    ),
    welcomePing: Boolean(cfg.welcomePing),
    welcomeImage: cfg.welcomeImage || null,
    welcomeEmbed: {
      title: coalesceBotField(
        cfg.welcomeEmbed?.title,
        LEGACY_STUB_STRINGS.welcomeTitle,
        BOT_DEFAULT_TEMPLATES.welcome.welcomeTitle
      ),
      description: cfg.welcomeEmbed?.description || '',
      color: coalesceBotField(
        cfg.welcomeEmbed?.color,
        LEGACY_STUB_STRINGS.welcomeColor,
        BOT_DEFAULT_TEMPLATES.welcome.welcomeAccent
      ),
      footer: coalesceBotField(
        cfg.welcomeEmbed?.footer,
        LEGACY_STUB_STRINGS.welcomeFooter,
        BOT_DEFAULT_TEMPLATES.welcome.welcomeFooter
      ),
      thumbnail: cfg.welcomeEmbed?.thumbnail !== false,
    },
    goodbyeEnabled: Boolean(cfg.goodbyeEnabled),
    goodbyeChannelId: cfg.goodbyeChannelId || null,
    leaveMessage: cfg.leaveMessage || DEFAULT_WELCOME_TEMPLATE.leaveMessage,
    goodbyePing: Boolean(cfg.goodbyePing),
    leaveEmbed: {
      title: cfg.leaveEmbed?.title || DEFAULT_WELCOME_TEMPLATE.leaveEmbed.title,
      description: cfg.leaveEmbed?.description || '',
      color: cfg.leaveEmbed?.color || DEFAULT_WELCOME_TEMPLATE.leaveEmbed.color,
      footer: cfg.leaveEmbed?.footer || DEFAULT_WELCOME_TEMPLATE.leaveEmbed.footer,
      thumbnail: cfg.leaveEmbed?.thumbnail !== false,
    },
    boostEnabled: Boolean(cfg.boostEnabled),
    boostChannelId: cfg.boostChannelId || null,
    boostMessage: coalesceBotField(
      cfg.boostMessage,
      LEGACY_STUB_STRINGS.boostMessage,
      BOT_DEFAULT_TEMPLATES.welcome.boostMessage
    ),
    roleIds: Array.isArray(cfg.roleIds) ? cfg.roleIds : [],
    botRoleIds: Array.isArray(cfg.botRoleIds) ? cfg.botRoleIds : [],
    autoRoleDelay: Number(cfg.autoRoleDelay || 0),
  };
}

export async function upsertWelcomeConfig(guildId, nextConfig) {
  const p = requirePool();
  await ensureGuildRow(p, guildId);
  const current = await getWelcomeConfig(guildId);
  const merged = {
    ...current,
    ...nextConfig,
    welcomeEmbed: { ...current.welcomeEmbed, ...(nextConfig.welcomeEmbed || {}) },
    leaveEmbed: { ...current.leaveEmbed, ...(nextConfig.leaveEmbed || {}) },
  };
  await p.query(
    `INSERT INTO welcome_configs (guild_id, config, updated_at)
     VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
     ON CONFLICT (guild_id) DO UPDATE SET config = $2::jsonb, updated_at = CURRENT_TIMESTAMP`,
    [guildId, JSON.stringify(merged)]
  );
  return merged;
}

export async function getTempValue(key, defaultValue = null) {
  const p = requirePool();
  const res = await p
    .query(`SELECT value FROM temp_data WHERE key = $1 AND (expires_at IS NULL OR expires_at > NOW()) LIMIT 1`, [key])
    .catch(() => ({ rows: [] }));
  return res.rows.length > 0 ? res.rows[0].value : defaultValue;
}

export async function setTempValue(key, value, ttlSeconds = null) {
  const p = requirePool();
  const expiresAt = ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000) : null;
  await p.query(
    `INSERT INTO temp_data (key, value, expires_at)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, expires_at = $3`,
    [key, JSON.stringify(value ?? null), expiresAt]
  );
}

export async function deleteTempValue(key) {
  const p = requirePool();
  await p.query(`DELETE FROM temp_data WHERE key = $1`, [key]).catch(() => {});
}

export async function getJoinToCreateConfig(guildId) {
  const stored = await getTempValue(`guild:${guildId}:jointocreate`, null);
  return {
    enabled: Boolean(stored?.enabled),
    channelNameTemplate: stored?.channelNameTemplate || "{user}'s Channel",
    userLimit: Number(stored?.userLimit ?? 0),
    bitrate: Number(stored?.bitrate ?? 64000),
    triggerChannels: Array.isArray(stored?.triggerChannels) ? stored.triggerChannels : [],
  };
}

export async function upsertJoinToCreateConfig(guildId, patch) {
  const current = await getJoinToCreateConfig(guildId);
  const merged = { ...current, ...patch };
  await setTempValue(`guild:${guildId}:jointocreate`, merged);
  return merged;
}

function mapChannelLocksRow(row) {
  if (!row) return null;
  return {
    guildId: row.guild_id,
    categoryId: row.category_id || null,
    economyChannelId: row.economy_channel_id || null,
    crimeChannelId: row.crime_channel_id || null,
    gamesChannelId: row.games_channel_id || null,
    puzzleChannelId: row.puzzle_channel_id || null,
    partyChannelId: row.party_channel_id || null,
    eventsChannelId: row.events_channel_id || null,
    giveawaysChannelId: row.giveaways_channel_id || null,
    ticketChannelId: row.ticket_channel_id || null,
    transcriptsChannelId: row.transcripts_channel_id || null,
    staffChannelId: row.staff_channel_id || null,
    modLogsChannelId: row.mod_logs_channel_id || null,
    memberLogsChannelId: row.member_logs_channel_id || null,
    membersCounterChannelId: row.members_counter_channel_id || null,
    statusChannelId: row.status_channel_id || null,
    welcomeChannelId: row.welcome_channel_id || null,
    rulesChannelId: row.rules_channel_id || null,
    boostsChannelId: row.boosts_channel_id || null,
    levelChannelId: row.level_channel_id || null,
    selfrolesChannelId: row.selfroles_channel_id || null,
    birthdaysChannelId: row.birthdays_channel_id || null,
    activityInfoChannelId: row.activity_info_channel_id || null,
    economyInfoChannelId: row.economy_info_channel_id || null,
    casinoChannelId: row.casino_channel_id || null,
    musicChannelId: row.music_channel_id || null,
    jtcChannelId: row.jtc_channel_id || null,
    rulesMessageId: row.rules_message_id || null,
    selfrolesMessageId: row.selfroles_message_id || null,
    birthdayPanelMessageId: row.birthday_panel_message_id || null,
    ticketPanelMessageId: row.ticket_panel_message_id || null,
    wantedBoardMessageId: row.wanted_board_message_id || null,
    crimeRulesMessageId: row.crime_rules_message_id || null,
    casinoRulesMessageId: row.casino_rules_message_id || null,
    activityInfoMessageId: row.activity_info_message_id || null,
    economyInfoMessageId: row.economy_info_message_id || null,
    musicGuideMessageId: row.music_guide_message_id || null,
    pingRoleIds: row.ping_role_ids && typeof row.ping_role_ids === 'object' ? row.ping_role_ids : {},
    autoPanelMessages: row.auto_panel_messages && typeof row.auto_panel_messages === 'object' ? row.auto_panel_messages : {},
    panelHashes: row.panel_hashes && typeof row.panel_hashes === 'object' ? row.panel_hashes : {},
    levelTierRoles: row.level_tier_roles && typeof row.level_tier_roles === 'object' ? row.level_tier_roles : {},
    achievementRoles: row.achievement_roles && typeof row.achievement_roles === 'object' ? row.achievement_roles : {},
    createdIds: row.created_ids && typeof row.created_ids === 'object' ? row.created_ids : {},
    createdChannelIds: Array.isArray(row.created_channel_ids) ? row.created_channel_ids : [],
    createdCategoryIds: Array.isArray(row.created_category_ids) ? row.created_category_ids : [],
    createdRoleIds: Array.isArray(row.created_role_ids) ? row.created_role_ids : [],
    enforceChannels: row.enforce_channels !== false,
    updatedAt: row.updated_at || null,
  };
}

export async function getGuildChannelLocks(guildId) {
  const p = requirePool();
  const res = await p
    .query(`SELECT * FROM guild_channel_locks WHERE guild_id = $1 LIMIT 1`, [guildId])
    .catch(() => ({ rows: [] }));
  return res.rows[0] ? mapChannelLocksRow(res.rows[0]) : {
    guildId,
    enforceChannels: true,
    pingRoleIds: {},
    autoPanelMessages: {},
    levelTierRoles: {},
    achievementRoles: {},
    createdIds: {},
  };
}

export async function upsertGuildChannelLocks(guildId, patch = {}) {
  const p = requirePool();
  await ensureGuildRow(p, guildId);
  const existing = await getGuildChannelLocks(guildId);
  const d = { ...existing, ...patch };

  const res = await p.query(
    `INSERT INTO guild_channel_locks (
      guild_id, category_id, economy_channel_id, crime_channel_id, games_channel_id, puzzle_channel_id,
      party_channel_id, events_channel_id, giveaways_channel_id, ticket_channel_id, transcripts_channel_id,
      staff_channel_id, mod_logs_channel_id, member_logs_channel_id, members_counter_channel_id, status_channel_id,
      welcome_channel_id, rules_channel_id, boosts_channel_id, level_channel_id, selfroles_channel_id, birthdays_channel_id,
      activity_info_channel_id, economy_info_channel_id, casino_channel_id, music_channel_id, jtc_channel_id,
      rules_message_id, selfroles_message_id, birthday_panel_message_id, ticket_panel_message_id,
      wanted_board_message_id, crime_rules_message_id, casino_rules_message_id,
      activity_info_message_id, economy_info_message_id, music_guide_message_id,
      ping_role_ids, auto_panel_messages, panel_hashes, level_tier_roles, achievement_roles,
      created_ids, created_channel_ids, created_category_ids, created_role_ids,
      enforce_channels, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,
      $28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38::jsonb,$39::jsonb,$40::jsonb,$41::jsonb,$42::jsonb,
      $43::jsonb,$44::jsonb,$45::jsonb,$46::jsonb,$47,CURRENT_TIMESTAMP
    )
    ON CONFLICT (guild_id) DO UPDATE SET
      category_id = EXCLUDED.category_id,
      economy_channel_id = EXCLUDED.economy_channel_id,
      crime_channel_id = EXCLUDED.crime_channel_id,
      games_channel_id = EXCLUDED.games_channel_id,
      puzzle_channel_id = EXCLUDED.puzzle_channel_id,
      party_channel_id = EXCLUDED.party_channel_id,
      events_channel_id = EXCLUDED.events_channel_id,
      giveaways_channel_id = EXCLUDED.giveaways_channel_id,
      ticket_channel_id = EXCLUDED.ticket_channel_id,
      transcripts_channel_id = EXCLUDED.transcripts_channel_id,
      staff_channel_id = EXCLUDED.staff_channel_id,
      mod_logs_channel_id = EXCLUDED.mod_logs_channel_id,
      member_logs_channel_id = EXCLUDED.member_logs_channel_id,
      members_counter_channel_id = EXCLUDED.members_counter_channel_id,
      status_channel_id = EXCLUDED.status_channel_id,
      welcome_channel_id = EXCLUDED.welcome_channel_id,
      rules_channel_id = EXCLUDED.rules_channel_id,
      boosts_channel_id = EXCLUDED.boosts_channel_id,
      level_channel_id = EXCLUDED.level_channel_id,
      selfroles_channel_id = EXCLUDED.selfroles_channel_id,
      birthdays_channel_id = EXCLUDED.birthdays_channel_id,
      activity_info_channel_id = EXCLUDED.activity_info_channel_id,
      economy_info_channel_id = EXCLUDED.economy_info_channel_id,
      casino_channel_id = EXCLUDED.casino_channel_id,
      music_channel_id = EXCLUDED.music_channel_id,
      jtc_channel_id = EXCLUDED.jtc_channel_id,
      rules_message_id = EXCLUDED.rules_message_id,
      selfroles_message_id = EXCLUDED.selfroles_message_id,
      birthday_panel_message_id = EXCLUDED.birthday_panel_message_id,
      ticket_panel_message_id = EXCLUDED.ticket_panel_message_id,
      wanted_board_message_id = EXCLUDED.wanted_board_message_id,
      crime_rules_message_id = EXCLUDED.crime_rules_message_id,
      casino_rules_message_id = EXCLUDED.casino_rules_message_id,
      activity_info_message_id = EXCLUDED.activity_info_message_id,
      economy_info_message_id = EXCLUDED.economy_info_message_id,
      music_guide_message_id = EXCLUDED.music_guide_message_id,
      ping_role_ids = EXCLUDED.ping_role_ids,
      auto_panel_messages = EXCLUDED.auto_panel_messages,
      panel_hashes = EXCLUDED.panel_hashes,
      level_tier_roles = EXCLUDED.level_tier_roles,
      achievement_roles = EXCLUDED.achievement_roles,
      created_ids = EXCLUDED.created_ids,
      created_channel_ids = EXCLUDED.created_channel_ids,
      created_category_ids = EXCLUDED.created_category_ids,
      created_role_ids = EXCLUDED.created_role_ids,
      enforce_channels = EXCLUDED.enforce_channels,
      updated_at = CURRENT_TIMESTAMP
    RETURNING *`,
    [
      guildId,
      d.categoryId ?? null,
      d.economyChannelId ?? null,
      d.crimeChannelId ?? null,
      d.gamesChannelId ?? null,
      d.puzzleChannelId ?? null,
      d.partyChannelId ?? null,
      d.eventsChannelId ?? null,
      d.giveawaysChannelId ?? null,
      d.ticketChannelId ?? null,
      d.transcriptsChannelId ?? null,
      d.staffChannelId ?? null,
      d.modLogsChannelId ?? null,
      d.memberLogsChannelId ?? null,
      d.membersCounterChannelId ?? null,
      d.statusChannelId ?? null,
      d.welcomeChannelId ?? null,
      d.rulesChannelId ?? null,
      d.boostsChannelId ?? null,
      d.levelChannelId ?? null,
      d.selfrolesChannelId ?? null,
      d.birthdaysChannelId ?? null,
      d.activityInfoChannelId ?? null,
      d.economyInfoChannelId ?? null,
      d.casinoChannelId ?? null,
      d.musicChannelId ?? null,
      d.jtcChannelId ?? null,
      d.rulesMessageId ?? null,
      d.selfrolesMessageId ?? null,
      d.birthdayPanelMessageId ?? null,
      d.ticketPanelMessageId ?? null,
      d.wantedBoardMessageId ?? null,
      d.crimeRulesMessageId ?? null,
      d.casinoRulesMessageId ?? null,
      d.activityInfoMessageId ?? null,
      d.economyInfoMessageId ?? null,
      d.musicGuideMessageId ?? null,
      JSON.stringify(d.pingRoleIds || {}),
      JSON.stringify(d.autoPanelMessages || {}),
      JSON.stringify(d.panelHashes || {}),
      JSON.stringify(d.levelTierRoles || {}),
      JSON.stringify(d.achievementRoles || {}),
      JSON.stringify(d.createdIds || {}),
      JSON.stringify(Array.isArray(d.createdChannelIds) ? d.createdChannelIds : []),
      JSON.stringify(Array.isArray(d.createdCategoryIds) ? d.createdCategoryIds : []),
      JSON.stringify(Array.isArray(d.createdRoleIds) ? d.createdRoleIds : []),
      d.enforceChannels !== false,
    ]
  );

  return mapChannelLocksRow(res.rows[0]);
}

export async function listCustomCommands(guildId, { limit = 25, offset = 0 } = {}) {
  const p = requirePool();
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 500);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const [tableRes, kvMap] = await Promise.all([
    p
      .query(
        `SELECT guild_id, name, response, title, created_by, uses, created_at, updated_at
         FROM custom_commands WHERE guild_id = $1 ORDER BY name ASC LIMIT $2 OFFSET $3`,
        [guildId, safeLimit, safeOffset]
      )
      .catch(() => ({ rows: [] })),
    getTempValue(`custom_commands:${guildId}`, {}),
  ]);

  const byName = new Map();
  if (kvMap && typeof kvMap === 'object') {
    for (const item of Object.values(kvMap)) {
      if (item?.name) byName.set(item.name.toLowerCase(), item);
    }
  }
  for (const r of tableRes.rows) {
    byName.set(r.name.toLowerCase(), {
      guildId: r.guild_id,
      name: r.name,
      response: r.response,
      title: r.title,
      createdBy: r.created_by,
      uses: Number(r.uses || 0),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }
  const sorted = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  return sorted.slice(safeOffset, safeOffset + safeLimit);
}

export async function upsertCustomCommand(guildId, { name, response, title = null, createdBy = null }) {
  const p = requirePool();
  const normalized = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
  if (!normalized) throw new Error('Invalid command name.');

  await p
    .query(
      `CREATE TABLE IF NOT EXISTS custom_commands (
        guild_id VARCHAR(20) NOT NULL,
        name VARCHAR(64) NOT NULL,
        response TEXT NOT NULL,
        title VARCHAR(256),
        created_by VARCHAR(20),
        uses INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (guild_id, name)
      )`
    )
    .catch(() => {});

  const res = await p.query(
    `INSERT INTO custom_commands (guild_id, name, response, title, created_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (guild_id, name) DO UPDATE SET
       response = EXCLUDED.response,
       title = EXCLUDED.title,
       created_by = COALESCE(EXCLUDED.created_by, custom_commands.created_by),
       updated_at = NOW()
     RETURNING guild_id, name, response, title, created_by, uses, created_at, updated_at`,
    [guildId, normalized, String(response || '').slice(0, 3500), title ? String(title).slice(0, 200) : null, createdBy]
  );

  // Sync KV fallback too
  const kvMap = (await getTempValue(`custom_commands:${guildId}`, {})) || {};
  kvMap[normalized] = {
    guildId,
    name: normalized,
    response: String(response || '').slice(0, 3500),
    title: title ? String(title).slice(0, 200) : null,
    createdBy,
    uses: Number(res.rows[0]?.uses || kvMap[normalized]?.uses || 0),
    updatedAt: new Date().toISOString(),
  };
  await setTempValue(`custom_commands:${guildId}`, kvMap);

  return kvMap[normalized];
}

export async function deleteCustomCommand(guildId, name) {
  const p = requirePool();
  const normalized = String(name || '').trim().toLowerCase();
  await p.query(`DELETE FROM custom_commands WHERE guild_id = $1 AND name = $2`, [guildId, normalized]).catch(() => {});
  const kvMap = (await getTempValue(`custom_commands:${guildId}`, {})) || {};
  if (kvMap[normalized]) {
    delete kvMap[normalized];
    await setTempValue(`custom_commands:${guildId}`, kvMap);
  }
  return true;
}

export async function getReactionRoles(guildId, { limit = 25, offset = 0 } = {}) {
  const p = requirePool();
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 200);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const res = await p
    .query(
      `SELECT key, value FROM temp_data
       WHERE (key LIKE $1 OR key LIKE $2)
         AND (expires_at IS NULL OR expires_at > NOW())
       LIMIT 200`,
      [`guild:${guildId}:reaction_roles:%`, `reaction_roles:${guildId}:%`]
    )
    .catch(() => ({ rows: [] }));

  const byMsg = new Map();
  for (const row of res.rows) {
    const val = row.value?.value || row.value;
    if (val && val.messageId && val.channelId) {
      byMsg.set(String(val.messageId), val);
    }
  }
  return [...byMsg.values()].slice(safeOffset, safeOffset + safeLimit);
}

export async function saveReactionRole(guildId, data) {
  await setTempValue(`guild:${guildId}:reaction_roles:${data.messageId}`, data);
  return data;
}

export async function deleteReactionRole(guildId, messageId) {
  await deleteTempValue(`guild:${guildId}:reaction_roles:${messageId}`);
  await deleteTempValue(`reaction_roles:${guildId}:${messageId}`);
}

export async function getGiveaways(guildId, { limit = 25, offset = 0 } = {}) {
  const p = requirePool();
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 200);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const merged = new Map();

  const [gwRes, kvRes] = await Promise.all([
    p.query(`SELECT * FROM giveaways WHERE guild_id = $1 ORDER BY created_at DESC LIMIT $2`, [guildId, safeLimit]).catch(() => ({ rows: [] })),
    p.query(`SELECT * FROM giveaways_kv WHERE guild_id = $1 ORDER BY created_at DESC LIMIT $2`, [guildId, safeLimit]).catch(() => ({ rows: [] })),
  ]);

  for (const row of gwRes.rows) {
    const base = row.data && typeof row.data === 'object' ? row.data : {};
    const msgId = String(base.messageId || row.message_id || '');
    if (!msgId) continue;
    const endsAtMs = base.endsAt ?? base.endTime ?? (row.ends_at instanceof Date ? row.ends_at.getTime() : Number(row.ends_at) || null);
    merged.set(msgId, {
      ...base,
      messageId: msgId,
      guildId: row.guild_id,
      channelId: base.channelId || row.channel_id,
      hostId: base.hostId || row.host_id,
      prize: base.prize || row.prize || 'Giveaway Prize',
      winnerCount: Number(base.winnerCount ?? row.winners_count ?? row.winner_count ?? 1) || 1,
      ended: Boolean(base.ended ?? base.isEnded ?? row.ended),
      participants: Array.isArray(base.participants) ? base.participants : Array.isArray(row.participants) ? row.participants : [],
      endsAt: endsAtMs,
    });
  }

  for (const row of kvRes.rows) {
    const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
    const msgId = String(payload.messageId || row.message_id || '');
    if (!msgId) continue;
    merged.set(msgId, { ...(merged.get(msgId) || {}), ...payload, messageId: msgId });
  }

  return [...merged.values()]
    .sort((a, b) => (Number(b.endsAt) || 0) - (Number(a.endsAt) || 0))
    .slice(safeOffset, safeOffset + safeLimit);
}

export async function upsertGiveaway(guildId, gw) {
  const p = requirePool();
  await ensureGuildRow(p, guildId);
  const endsAtDate = gw.endsAt ? new Date(gw.endsAt) : new Date(Date.now() + 3600_000);
  const endsAtMs = endsAtDate.getTime();
  const payload = {
    ...gw,
    guildId,
    endsAt: endsAtMs,
    endTime: endsAtMs,
  };

  await p
    .query(
      `INSERT INTO giveaways (guild_id, message_id, channel_id, host_id, prize, winner_count, winners_count, ended, participants, data, ends_at, end_time, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8::jsonb, $9::jsonb, $10, $11, CURRENT_TIMESTAMP)
       ON CONFLICT (guild_id, message_id) DO UPDATE SET
         ended = EXCLUDED.ended,
         participants = EXCLUDED.participants,
         data = EXCLUDED.data,
         ends_at = EXCLUDED.ends_at,
         end_time = EXCLUDED.end_time,
         updated_at = CURRENT_TIMESTAMP`,
      [
        guildId,
        String(gw.messageId),
        gw.channelId,
        gw.hostId || null,
        gw.prize,
        Number(gw.winnerCount) || 1,
        Boolean(gw.ended),
        JSON.stringify(gw.participants || []),
        JSON.stringify(payload),
        endsAtDate,
        endsAtMs,
      ]
    )
    .catch(() => {});

  await p
    .query(
      `INSERT INTO giveaways_kv (id, guild_id, message_id, ends_at, ended, payload, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT (guild_id, message_id) DO UPDATE SET
         ended = EXCLUDED.ended,
         payload = EXCLUDED.payload,
         updated_at = CURRENT_TIMESTAMP`,
      [`${guildId}:${gw.messageId}`, guildId, String(gw.messageId), endsAtMs, Boolean(gw.ended), JSON.stringify(payload)]
    )
    .catch(() => {});

  return payload;
}

export async function deleteGiveaway(guildId, messageId) {
  const p = requirePool();
  await p.query(`DELETE FROM giveaways WHERE guild_id = $1 AND message_id = $2`, [guildId, messageId]).catch(() => {});
  await p.query(`DELETE FROM giveaways_kv WHERE guild_id = $1 AND message_id = $2`, [guildId, messageId]).catch(() => {});
}

export async function getCounters(guildId) {
  const p = requirePool();
  const res = await p.query(`SELECT counters FROM guilds WHERE id = $1 LIMIT 1`, [guildId]).catch(() => ({ rows: [] }));
  return Array.isArray(res.rows[0]?.counters) ? res.rows[0].counters : [];
}

export async function saveCounters(guildId, counters) {
  const p = requirePool();
  await ensureGuildRow(p, guildId);
  await p.query(
    `INSERT INTO guilds (id, counters, updated_at)
     VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
     ON CONFLICT (id) DO UPDATE SET counters = $2::jsonb, updated_at = CURRENT_TIMESTAMP`,
    [guildId, JSON.stringify(Array.isArray(counters) ? counters : [])]
  );
  return counters;
}

export async function getBirthdays(guildId) {
  const p = requirePool();
  const res = await p.query(`SELECT user_id, month, day FROM birthdays WHERE guild_id = $1`, [guildId]).catch(() => ({ rows: [] }));
  const map = {};
  for (const r of res.rows) {
    map[r.user_id] = { month: Number(r.month), day: Number(r.day) };
  }
  return map;
}

export async function setBirthday(guildId, userId, month, day) {
  const p = requirePool();
  await ensureGuildRow(p, guildId);
  await ensureUserRow(p, userId);
  await p.query(
    `INSERT INTO birthdays (guild_id, user_id, month, day, updated_at)
     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
     ON CONFLICT (guild_id, user_id) DO UPDATE SET month = $3, day = $4, updated_at = CURRENT_TIMESTAMP`,
    [guildId, userId, Number(month), Number(day)]
  );
  return { userId, month: Number(month), day: Number(day) };
}

export async function deleteBirthday(guildId, userId) {
  const p = requirePool();
  await p.query(`DELETE FROM birthdays WHERE guild_id = $1 AND user_id = $2`, [guildId, userId]);
  return true;
}

export async function getTicketsAndStats(guildId) {
  const p = requirePool();
  const res = await p
    .query(`SELECT channel_id, data FROM ticket_data WHERE guild_id = $1 ORDER BY created_at DESC LIMIT 50`, [guildId])
    .catch(() => ({ rows: [] }));
  const tickets = res.rows.map((r) => ({ channelId: r.channel_id, ...(r.data || {}) }));

  const statsRes = await p
    .query(
      `SELECT
         COUNT(*) FILTER (WHERE COALESCE(data->>'status', 'open') = 'open')::int AS open_count,
         COUNT(*) FILTER (WHERE COALESCE(data->>'status', '') IN ('closed', 'deleted'))::int AS closed_count
       FROM ticket_data WHERE guild_id = $1`,
      [guildId]
    )
    .catch(() => ({ rows: [{ open_count: 0, closed_count: 0 }] }));

  return {
    tickets,
    ticketStats: {
      openCount: Number(statsRes.rows[0]?.open_count || 0),
      closedCount: Number(statsRes.rows[0]?.closed_count || 0),
    },
  };
}

export async function updateTicketStatus(guildId, channelId, status) {
  const p = requirePool();
  const res = await p.query(`SELECT data FROM ticket_data WHERE guild_id = $1 AND channel_id = $2 LIMIT 1`, [guildId, channelId]);
  if (!res.rows.length) return null;
  const updated = { ...(res.rows[0].data || {}), status, updatedAt: new Date().toISOString() };
  await p.query(`UPDATE ticket_data SET data = $3::jsonb, updated_at = CURRENT_TIMESTAMP WHERE guild_id = $1 AND channel_id = $2`, [
    guildId,
    channelId,
    JSON.stringify(updated),
  ]);
  return updated;
}

export async function listTranscripts(guildId, { ownerUserId = null, limit = 25, offset = 0 } = {}) {
  const p = requirePool();
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const entitlement = await getGuildEntitlementSnapshot(guildId).catch(() => ({ isPro: false }));
  const retentionClause = entitlement.isPro ? '' : `AND created_at >= NOW() - INTERVAL '30 days'`;

  if (ownerUserId) {
    const res = await p
      .query(
        `SELECT id, guild_id, channel_id, ticket_number, channel_name, owner_user_id, closed_by_id, message_count, created_at
         FROM ticket_transcripts
         WHERE guild_id = $1 AND owner_user_id = $2 ${retentionClause}
         ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
        [guildId, ownerUserId, safeLimit, safeOffset]
      )
      .catch(() => ({ rows: [] }));
    return res.rows;
  }
  const res = await p
    .query(
      `SELECT id, guild_id, channel_id, ticket_number, channel_name, owner_user_id, closed_by_id, message_count, created_at
       FROM ticket_transcripts
       WHERE guild_id = $1 ${retentionClause}
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [guildId, safeLimit, safeOffset]
    )
    .catch(() => ({ rows: [] }));
  return res.rows;
}

export async function getTranscript(guildId, channelId, ownerUserId = null) {
  const p = requirePool();
  const entitlement = await getGuildEntitlementSnapshot(guildId).catch(() => ({ isPro: false }));
  const retentionClause = entitlement.isPro ? '' : `AND created_at >= NOW() - INTERVAL '30 days'`;

  if (ownerUserId) {
    const res = await p.query(
      `SELECT * FROM ticket_transcripts
       WHERE guild_id = $1 AND channel_id = $2 AND owner_user_id = $3 ${retentionClause}
       LIMIT 1`,
      [guildId, channelId, ownerUserId]
    );
    return res.rows[0] || null;
  }
  const res = await p.query(
    `SELECT * FROM ticket_transcripts
     WHERE guild_id = $1 AND channel_id = $2 ${retentionClause}
     LIMIT 1`,
    [guildId, channelId]
  );
  return res.rows[0] || null;
}

export async function getModCasesPage(guildId, { page = 1, pageSize = 25, action, userId, status } = {}) {
  const list = (await getTempValue(`moderation_cases_list_${guildId}`, [])) || [];
  let filtered = Array.isArray(list) ? [...list] : [];
  if (userId) filtered = filtered.filter((c) => c.targetUserId === userId);
  if (action) filtered = filtered.filter((c) => c.action === action);
  if (status) filtered = filtered.filter((c) => (c.status || 'open') === status);

  filtered.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  const safePageSize = Math.min(Math.max(1, Number(pageSize) || 25), 50);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const offset = (safePage - 1) * safePageSize;

  return {
    items: filtered.slice(offset, offset + safePageSize),
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
  };
}

export async function addModCase(guildId, caseData) {
  const currentCounter = Number(await getTempValue(`moderation_cases_${guildId}`, 0)) || 0;
  const caseId = currentCounter + 1;
  await setTempValue(`moderation_cases_${guildId}`, caseId);

  const entry = {
    ...caseData,
    caseId,
    status: 'open',
    createdAt: new Date().toISOString(),
  };

  await setTempValue(`moderation_case_${guildId}_${caseId}`, entry);
  const list = (await getTempValue(`moderation_cases_list_${guildId}`, [])) || [];
  const nextList = Array.isArray(list) ? [...list, entry] : [entry];
  if (nextList.length > 1000) nextList.splice(0, nextList.length - 1000);
  await setTempValue(`moderation_cases_list_${guildId}`, nextList);
  return entry;
}

export async function resolveModCase(guildId, caseId, patch = {}) {
  const list = (await getTempValue(`moderation_cases_list_${guildId}`, [])) || [];
  if (!Array.isArray(list)) return null;
  const idx = list.findIndex((c) => String(c.caseId) === String(caseId));
  if (idx === -1) return null;

  const updated = {
    ...list[idx],
    status: ['open', 'resolved', 'appealed'].includes(patch.status) ? patch.status : 'resolved',
    resolutionNote: patch.note !== undefined ? String(patch.note).slice(0, 500) : list[idx].resolutionNote,
    resolvedBy: patch.actorUserId ?? list[idx].resolvedBy,
    resolvedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  await setTempValue(`moderation_cases_list_${guildId}`, list);
  await setTempValue(`moderation_case_${guildId}_${caseId}`, updated);
  return updated;
}

export async function getGuildWarnings(guildId, limit = 25) {
  const p = requirePool();
  const res = await p
    .query(
      `SELECT key, value FROM temp_data
       WHERE (key LIKE $1 OR key LIKE $2)
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [`guild:${guildId}:warnings:%`, `moderation:warnings:${guildId}:%`]
    )
    .catch(() => ({ rows: [] }));

  const all = [];
  for (const row of res.rows) {
    const arr = Array.isArray(row.value) ? row.value : [];
    for (const w of arr) {
      if (w && w.status !== 'deleted') all.push(w);
    }
  }
  all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  return all.slice(0, limit);
}

export async function addWarning(guildId, userId, moderatorId, reason) {
  const key = `guild:${guildId}:warnings:${userId}`;
  const existing = (await getTempValue(key, [])) || [];
  const warning = {
    id: Date.now(),
    guildId,
    userId,
    moderatorId,
    reason,
    timestamp: Date.now(),
    status: 'active',
  };
  const next = Array.isArray(existing) ? [...existing, warning] : [warning];
  await setTempValue(key, next);
  return warning;
}

export async function resolveWarning(guildId, userId, warningId, patch = {}) {
  const canonicalKey = `guild:${guildId}:warnings:${userId}`;
  const legacyKey = `moderation:warnings:${guildId}:${userId}`;
  let key = canonicalKey;
  let list = await getTempValue(canonicalKey, null);
  if (!Array.isArray(list)) {
    list = await getTempValue(legacyKey, []);
    key = legacyKey;
  }
  const idx = Array.isArray(list) ? list.findIndex((w) => String(w.id) === String(warningId)) : -1;
  if (idx === -1) {
    const err = new Error('Warning not found.');
    err.statusCode = 404;
    throw err;
  }
  const allowed = new Set(['active', 'appealed', 'resolved', 'deleted']);
  list[idx] = {
    ...list[idx],
    status: allowed.has(patch.status) ? patch.status : 'appealed',
    resolvedBy: patch.actorUserId || null,
    resolvedAt: Date.now(),
    resolutionNote: String(patch.note || '').slice(0, 500),
  };
  await setTempValue(key, list);
  return list[idx];
}

export async function getXpLeaderboard(guildId, limit = 25) {
  const p = requirePool();
  const res = await p
    .query(
      `SELECT ul.user_id, ul.xp, ul.level, ul.total_xp, u.username
       FROM user_levels ul
       LEFT JOIN users u ON u.id = ul.user_id
       WHERE ul.guild_id = $1 AND (ul.total_xp > 0 OR ul.level > 0)
       ORDER BY ul.total_xp DESC, ul.level DESC
       LIMIT $2`,
      [guildId, limit]
    )
    .catch(() => ({ rows: [] }));

  return res.rows.map((r, i) => ({
    userId: r.user_id,
    username: r.username || null,
    xp: Number(r.xp) || 0,
    level: Number(r.level) || 0,
    totalXp: Number(r.total_xp) || 0,
    rank: i + 1,
  }));
}

export async function getEconomyLeaderboard(guildId, limit = 25) {
  const p = requirePool();
  const res = await p
    .query(
      `SELECT e.user_id, e.balance, e.bank, e.data, u.username
       FROM economy e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.guild_id = $1
       ORDER BY (e.balance + e.bank) DESC
       LIMIT $2`,
      [guildId, limit]
    )
    .catch(() => ({ rows: [] }));

  return res.rows.map((r, i) => {
    const wallet = Number(r.data?.wallet ?? r.balance ?? 0) || 0;
    const bank = Number(r.data?.bank ?? r.bank ?? 0) || 0;
    return {
      userId: r.user_id,
      username: r.username || null,
      wallet,
      bank,
      netWorth: wallet + bank,
      level: Number(r.data?.level ?? 1),
      rank: i + 1,
    };
  });
}

export async function getGuildCriminals(guildId, limit = 25) {
  const p = requirePool();
  const res = await p
    .query(
      `SELECT e.user_id, e.balance, e.bank, e.data, u.username
       FROM economy e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.guild_id = $1
         AND (COALESCE((e.data->>'criminalRecord')::int, 0) > 0 OR COALESCE((e.data->>'jailedUntil')::bigint, 0) > $2)
       ORDER BY COALESCE((e.data->>'criminalRecord')::int, 0) DESC
       LIMIT $3`,
      [guildId, Date.now(), limit]
    )
    .catch(() => ({ rows: [] }));

  return res.rows.map((r) => ({
    userId: r.user_id,
    username: r.username || null,
    criminalRecord: Number(r.data?.criminalRecord ?? 0),
    jailedUntil: Number(r.data?.jailedUntil ?? 0),
    bailAmount: Number(r.data?.bailAmount ?? 0),
    lastCrimeType: r.data?.lastCrimeType || null,
  }));
}

export async function getAutomodStrikes(guildId, limit = 25) {
  const p = requirePool();
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const res = await p
    .query(
      `SELECT a.user_id, a.strikes, a.total_offenses, a.last_reason, a.last_offense_at, u.username
       FROM automod_strikes a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.guild_id = $1
       ORDER BY a.last_offense_at DESC
       LIMIT $2`,
      [guildId, safeLimit]
    )
    .catch(() => ({ rows: [] }));
  return res.rows;
}

export async function getGuildSubscription(guildId) {
  const p = getPool();
  if (!p) return null;
  await ensureBillingSchema().catch(() => {});
  const res = await p
    .query(
      `SELECT guild_id, tier, billing_cycle, currency, status, unlock_source,
              instagram_username, expires_at, remaining_ms, pause_reason, owner_id,
              topgg_claimed_at, milestone_50_claimed, milestone_notified_at,
              provider, provider_customer_id, provider_subscription_id, last_payment_id,
              member_limit, auto_scale_tier, grace_period_until, grace_target_tier,
              grace_notified_at, current_period_start, current_period_end,
              cancel_at_period_end, entitlement_id, sku_id, created_at, updated_at
       FROM guild_subscriptions
       WHERE guild_id = $1
       LIMIT 1`,
      [guildId]
    )
    .catch(() => ({ rows: [] }));
  return res.rows[0] || null;
}

export function buildEntitlementSnapshotFromRow(sub, memberCount = 0) {
  const count = Math.max(0, Number(memberCount) || 0);
  const recommendedTier = detectTierForMemberCount(count);
  const now = Date.now();
  const statusLower = String(sub?.status || 'free').toLowerCase();
  const isPaused = statusLower === 'paused';

  if (!sub || isPaused || !['active', 'trialing', 'past_due'].includes(statusLower)) {
    return {
      isPro: false,
      tier: 'free',
      effectiveTier: 'free',
      recommendedTier,
      status: isPaused ? 'paused' : (sub?.status || 'free'),
      unlockSource: sub?.unlock_source || sub?.provider || null,
      instagramUsername: sub?.instagram_username || null,
      expiresAt: null,
      remainingMs: isPaused ? Math.max(0, Number(sub?.remaining_ms || 0)) : 0,
      pauseReason: isPaused ? (sub?.pause_reason || 'Paused') : null,
      milestone50Claimed: Boolean(sub?.milestone_50_claimed),
      topggClaimedAt: sub?.topgg_claimed_at ? Number(sub.topgg_claimed_at) : null,
      billingCycle: sub?.billing_cycle || 'monthly',
      currency: sub?.currency || 'USD',
      provider: sub?.provider || null,
      autoScaleTier: sub?.auto_scale_tier !== false,
      memberCount: count,
      memberLimit: null,
      inGracePeriod: false,
      graceExpired: false,
      gracePeriodUntil: null,
      graceTargetTier: null,
      graceDaysRemaining: 0,
      currentPeriodStart: sub?.current_period_start || null,
      currentPeriodEnd: sub?.current_period_end || null,
      cancelAtPeriodEnd: Boolean(sub?.cancel_at_period_end),
      limits: FREE_PLAN_LIMITS,
    };
  }

  const expiresAtMs = sub.expires_at ? Number(sub.expires_at) : 0;
  const periodEndMs = sub.current_period_end ? new Date(sub.current_period_end).getTime() : 0;
  const effectiveEndMs = Math.max(expiresAtMs, periodEndMs);
  const periodActive = !effectiveEndMs || effectiveEndMs > now;
  const subTier = String(sub.tier || 'mini').toLowerCase();
  const outgrew = compareTiers(recommendedTier, subTier) > 0 && count > 0;
  const graceEndMs = sub.grace_period_until ? new Date(sub.grace_period_until).getTime() : 0;
  const inGracePeriod = Boolean(outgrew && periodActive && graceEndMs && graceEndMs > now);
  const graceExpired = Boolean(outgrew && graceEndMs && graceEndMs <= now);
  const isPro = Boolean(periodActive && (!outgrew || inGracePeriod));
  const graceDaysRemaining = inGracePeriod
    ? Math.max(1, Math.ceil((graceEndMs - now) / 86_400_000))
    : 0;
  const remainingMs = isPro && effectiveEndMs > now ? Math.max(0, effectiveEndMs - now) : 0;

  return {
    isPro,
    tier: isPro ? subTier : 'free',
    effectiveTier: isPro ? subTier : 'free',
    recommendedTier,
    status: isPro ? sub.status : 'free',
    unlockSource: sub.unlock_source || sub.provider || null,
    instagramUsername: sub.instagram_username || null,
    expiresAt: effectiveEndMs || null,
    remainingMs,
    pauseReason: null,
    milestone50Claimed: Boolean(sub.milestone_50_claimed),
    topggClaimedAt: sub.topgg_claimed_at ? Number(sub.topgg_claimed_at) : null,
    billingCycle: sub.billing_cycle || 'monthly',
    currency: sub.currency || 'USD',
    provider: sub.provider || null,
    autoScaleTier: sub.auto_scale_tier !== false,
    memberCount: count,
    memberLimit: Number(sub.member_limit || 0) || null,
    outgrewBracket: outgrew,
    inGracePeriod,
    graceExpired,
    gracePeriodUntil: sub.grace_period_until || null,
    graceTargetTier: outgrew ? (sub.grace_target_tier || recommendedTier) : null,
    graceDaysRemaining,
    currentPeriodStart: sub.current_period_start || null,
    currentPeriodEnd: sub.current_period_end || (effectiveEndMs ? new Date(effectiveEndMs).toISOString() : null),
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    limits: isPro ? PRO_PLAN_LIMITS : FREE_PLAN_LIMITS,
  };
}

export async function getGuildEntitlementSnapshot(guildId, memberCount = 0) {
  const sub = await getGuildSubscription(guildId);
  return buildEntitlementSnapshotFromRow(sub, memberCount);
}

export async function evaluateGuildGracePeriod({
  guildId,
  memberCount = 0,
  onGraceStarted = null,
}) {
  const p = getPool();
  if (!p) return buildEntitlementSnapshotFromRow(null, memberCount);
  await ensureBillingSchema().catch(() => {});

  const sub = await getGuildSubscription(guildId);
  const count = Math.max(0, Number(memberCount) || 0);
  if (!sub || !['active', 'trialing', 'past_due'].includes(String(sub.status || '').toLowerCase()) || count <= 0) {
    return buildEntitlementSnapshotFromRow(sub, count);
  }

  const requiredTier = detectTierForMemberCount(count);
  const currentTier = String(sub.tier || 'mini').toLowerCase();
  const outgrew = compareTiers(requiredTier, currentTier) > 0;

  if (!outgrew) {
    if (sub.grace_period_until || sub.grace_target_tier) {
      await p.query(
        `UPDATE guild_subscriptions
         SET grace_period_until = NULL, grace_target_tier = NULL, updated_at = NOW()
         WHERE guild_id = $1`,
        [guildId]
      ).catch(() => {});
      sub.grace_period_until = null;
      sub.grace_target_tier = null;
    }
    return buildEntitlementSnapshotFromRow(sub, count);
  }

  if (!sub.grace_period_until) {
    const graceUntil = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const res = await p.query(
      `UPDATE guild_subscriptions
       SET grace_period_until = $2,
           grace_target_tier = $3,
           grace_notified_at = COALESCE(grace_notified_at, NOW()),
           updated_at = NOW()
       WHERE guild_id = $1
       RETURNING *`,
      [guildId, graceUntil, requiredTier]
    ).catch(() => ({ rows: [] }));

    const updatedSub = res.rows[0] || {
      ...sub,
      grace_period_until: graceUntil,
      grace_target_tier: requiredTier,
    };

    if (!sub.grace_notified_at && typeof onGraceStarted === 'function') {
      Promise.resolve(onGraceStarted({
        guildId,
        currentTier,
        requiredTier,
        memberCount: count,
        gracePeriodUntil: graceUntil,
      })).catch(() => {});
    }

    return buildEntitlementSnapshotFromRow(updatedSub, count);
  }

  if (sub.grace_target_tier !== requiredTier) {
    await p.query(
      `UPDATE guild_subscriptions SET grace_target_tier = $2, updated_at = NOW() WHERE guild_id = $1`,
      [guildId, requiredTier]
    ).catch(() => {});
    sub.grace_target_tier = requiredTier;
  }

  return buildEntitlementSnapshotFromRow(sub, count);
}

export async function getMemberPortalData(guildId, userId) {
  const p = requirePool();
  const [lvlRes, ecoRes, xpBoard, ecoBoard, transcripts, guildConfig, giveaways, birthdays, slashCmds] = await Promise.all([
    p.query(`SELECT xp, level, total_xp FROM user_levels WHERE guild_id = $1 AND user_id = $2 LIMIT 1`, [guildId, userId]).catch(() => ({ rows: [] })),
    p.query(`SELECT balance, bank, data FROM economy WHERE guild_id = $1 AND user_id = $2 LIMIT 1`, [guildId, userId]).catch(() => ({ rows: [] })),
    getXpLeaderboard(guildId, 25),
    getEconomyLeaderboard(guildId, 25),
    listTranscripts(guildId, { ownerUserId: userId, limit: 25 }),
    getGuildConfig(guildId),
    getGiveaways(guildId, { limit: 25 }).catch(() => []),
    getBirthdays(guildId).catch(() => ({})),
    listCustomCommands(guildId, { limit: 25 }).catch(() => []),
  ]);

  const lvl = lvlRes.rows[0] || { xp: 0, level: 0, total_xp: 0 };
  const levelNum = Number(lvl.level || 0);
  const xpForNext = 5 * (levelNum + 1) * (levelNum + 1) + 50 * (levelNum + 1) + 100;

  const ecoRow = ecoRes.rows[0] || {};
  const ecoData = ecoRow.data || {};
  const wallet = Number(ecoData.wallet ?? ecoRow.balance ?? 0) || 0;
  const bank = Number(ecoData.bank ?? ecoRow.bank ?? 0) || 0;
  const bankLevel = Number(ecoData.bankLevel || 0);
  const maxBank = 5000 + bankLevel * 5000;

  const activeGiveaways = (Array.isArray(giveaways) ? giveaways : []).filter((g) => !g.ended).slice(0, 12);
  const birthdayList = Object.entries(birthdays || {}).map(([uid, info]) => ({
    userId: uid,
    month: Number(info?.month || 1),
    day: Number(info?.day || 1),
  }));

  const mergedCustomCommands = [
    ...(Array.isArray(guildConfig.customCommands) ? guildConfig.customCommands : [])
      .filter((c) => c.enabled !== false)
      .map((c) => ({
        trigger: `${guildConfig.prefix || '!'}${c.trigger}`,
        description: c.embedTitle || c.response || c.embedDescription || 'Custom response',
      })),
    ...(Array.isArray(slashCmds) ? slashCmds : [])
      .filter((sc) => !(guildConfig.customCommands || []).some((c) => c.trigger?.toLowerCase() === sc.name?.toLowerCase()))
      .map((sc) => ({
        trigger: `/customcmd ${sc.name}`,
        description: sc.title || sc.response || 'Custom tag',
      })),
  ];

  return {
    rank: {
      xp: Number(lvl.xp || 0),
      level: levelNum,
      totalXp: Number(lvl.total_xp || 0),
      xpToNextLevel: xpForNext,
      leaderboardPosition: xpBoard.find((u) => u.userId === userId)?.rank || null,
    },
    economy: {
      wallet,
      bank,
      maxBank,
      dailyStreak: Number(ecoData.dailyStreak || 0),
      currencyName: guildConfig.economySettings?.currencyName || 'coins',
      currencySymbol: guildConfig.economySettings?.currencySymbol || '$',
    },
    xpLeaderboard: xpBoard,
    economyLeaderboard: ecoBoard,
    transcripts,
    giveaways: activeGiveaways,
    birthdays: birthdayList,
    customCommands: mergedCustomCommands,
  };
}

export async function getGuildSyncStatus(guildId) {
  const p = getPool();
  if (!p) {
    return { lastSyncedAt: null, lastSyncStatus: 'synced', lastSyncError: null };
  }
  await ensureBillingSchema().catch(() => {});
  const res = await p
    .query(
      `SELECT guild_id, last_synced_at, last_sync_status, last_sync_error
       FROM guild_sync_status WHERE guild_id = $1 LIMIT 1`,
      [guildId]
    )
    .catch(() => ({ rows: [] }));
  const row = res.rows[0];
  if (!row) {
    return { lastSyncedAt: null, lastSyncStatus: 'synced', lastSyncError: null };
  }
  return {
    lastSyncedAt: row.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
    lastSyncStatus: row.last_sync_status || 'synced',
    lastSyncError: row.last_sync_error || null,
  };
}

export async function upsertGuildSyncStatus(guildId, { status = 'synced', error = null } = {}) {
  const p = getPool();
  if (!p) {
    return { lastSyncedAt: new Date().toISOString(), lastSyncStatus: status, lastSyncError: error };
  }
  await ensureBillingSchema().catch(() => {});
  const safeStatus = String(status || 'synced').slice(0, 32);
  const safeError = error ? String(error).slice(0, 800) : null;
  const res = await p
    .query(
      `INSERT INTO guild_sync_status (guild_id, last_synced_at, last_sync_status, last_sync_error)
       VALUES ($1, NOW(), $2, $3)
       ON CONFLICT (guild_id) DO UPDATE SET
         last_synced_at = NOW(),
         last_sync_status = EXCLUDED.last_sync_status,
         last_sync_error = EXCLUDED.last_sync_error
       RETURNING last_synced_at, last_sync_status, last_sync_error`,
      [guildId, safeStatus, safeError]
    )
    .catch(() => ({ rows: [] }));
  const row = res.rows[0];
  return {
    lastSyncedAt: row?.last_synced_at ? new Date(row.last_synced_at).toISOString() : new Date().toISOString(),
    lastSyncStatus: row?.last_sync_status || safeStatus,
    lastSyncError: row?.last_sync_error || safeError,
  };
}

export async function addDashboardAuditLog({
  guildId,
  userId,
  userTag,
  module,
  summary,
  status = 'synced',
  detail = null,
}) {
  const p = getPool();
  const syncStatus = await upsertGuildSyncStatus(guildId, {
    status,
    error: status === 'synced' ? null : detail || summary,
  }).catch(() => ({ lastSyncedAt: new Date().toISOString(), lastSyncStatus: status, lastSyncError: detail }));

  if (!p) {
    return { entry: null, syncStatus };
  }
  await ensureBillingSchema().catch(() => {});
  const res = await p
    .query(
      `INSERT INTO dashboard_audit_logs (guild_id, user_id, user_tag, module, summary, status, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, guild_id, user_id, user_tag, module, summary, status, detail, created_at`,
      [
        guildId,
        String(userId || '0').slice(0, 20),
        String(userTag || 'Admin').slice(0, 120),
        String(module || 'general').slice(0, 64),
        String(summary || 'Updated settings').slice(0, 500),
        String(status || 'synced').slice(0, 32),
        detail ? String(detail).slice(0, 800) : null,
      ]
    )
    .catch(() => ({ rows: [] }));

  const r = res.rows[0];
  return {
    entry: r
      ? {
          id: r.id,
          guildId: r.guild_id,
          userId: r.user_id,
          userTag: r.user_tag,
          module: r.module,
          summary: r.summary,
          status: r.status,
          detail: r.detail || null,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        }
      : null,
    syncStatus,
  };
}

export async function getDashboardAuditLogs(guildId, limit = 60) {
  const p = getPool();
  if (!p) return [];
  await ensureBillingSchema().catch(() => {});
  const safeLimit = Math.min(Math.max(Number(limit) || 60, 1), 200);
  const res = await p
    .query(
      `SELECT id, guild_id, user_id, user_tag, module, summary, status, detail, created_at
       FROM dashboard_audit_logs
       WHERE guild_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [guildId, safeLimit]
    )
    .catch(() => ({ rows: [] }));
  return res.rows.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    userId: r.user_id,
    userTag: r.user_tag,
    module: r.module,
    summary: r.summary,
    status: r.status,
    detail: r.detail || null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
  }));
}


