// schemas.js

import { z } from 'zod';
import { createError, ErrorTypes } from './errorHandler.js';

export const LogIgnoreSchema = z
  .object({
    users: z.array(z.string()).default([]),
    channels: z.array(z.string()).default([])
  })
  .default({ users: [], channels: [] });

export const LoggingChannelsSchema = z
  .object({
    audit: z.string().nullable().optional(),
    applications: z.string().nullable().optional(),
    reports: z.string().nullable().optional(),
  })
  .default({ audit: null, applications: null, reports: null });

export const LoggingConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    channels: LoggingChannelsSchema.optional(),
    ignore: LogIgnoreSchema.optional(),
    enabledEvents: z.record(z.boolean()).default({}),
    // legacy flat fields — accepted on parse, stripped on normalize
    channelId: z.string().nullable().optional(),
  })
  .default({ enabled: false, enabledEvents: {} });

const TicketLoggingSchema = z
  .object({
    lifecycleChannelId: z.string().nullable().optional(),
    transcriptChannelId: z.string().nullable().optional()
  })
  .optional();

const AutoVerifyConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    criteria: z.enum(['account_age', 'server_size', 'none']).default('none'),
    accountAgeDays: z.number().int().min(1).max(365).nullable().optional(),
    roleId: z.string().nullable().optional()
  })
  .optional();

const VerificationConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    channelId: z.string().nullable().optional(),
    messageId: z.string().nullable().optional(),
    roleId: z.string().optional(),
    message: z.string().optional(),
    buttonText: z.string().default('Verify'),
    autoVerify: AutoVerifyConfigSchema
  })
  .optional();

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizePlainObject(value, depth = 0) {
  if (depth > 16) return null;
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.normalize('NFKC');
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePlainObject(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      clean[k] = sanitizePlainObject(v, depth + 1);
    }
    return clean;
  }
  return undefined;
}

const SnowflakeSchema = z.string().regex(/^\d{17,20}$/);

export const AutoModConfigSchema = z.object({
  enabled: z.boolean().default(true),
  mode: z.enum(['medium', 'custom', 'off']).default('medium'),
  configuredInDashboard: z.boolean().default(false),
  spamEnabled: z.boolean().default(true),
  spamThreshold: z.number().int().min(2).max(30).default(6),
  spamWindowSec: z.number().int().min(2).max(60).default(5),
  repeatSpamThreshold: z.number().int().min(2).max(20).default(4),
  repeatSpamWindowSec: z.number().int().min(2).max(60).default(8),
  mentionsEnabled: z.boolean().default(false),
  maxMentions: z.number().int().min(1).max(50).default(5),
  linksEnabled: z.boolean().default(false),
  invitesBlocked: z.boolean().default(false),
  allowedDomains: z.array(z.string().max(128)).max(100).default([]),
  badWordsEnabled: z.boolean().default(true),
  badWords: z.array(z.string().max(64)).max(200).default([]),
  capsEnabled: z.boolean().default(false),
  capsPercent: z.number().int().min(50).max(100).default(80),
  raidEnabled: z.boolean().default(false),
  raidThreshold: z.number().int().min(3).max(100).default(10),
  raidWindowSec: z.number().int().min(3).max(120).default(10),
  raidAction: z.enum(['timeout', 'kick', 'alert']).default('timeout'),
  punishment: z.enum(['escalate', 'delete', 'warn', 'timeout']).default('escalate'),
  timeoutMinutes: z.number().int().min(1).max(40320).default(5),
  mutedRoleId: SnowflakeSchema.nullable().optional().default(null),
  ignoredChannelIds: z.array(SnowflakeSchema).max(100).default([]),
  ignoredRoleIds: z.array(SnowflakeSchema).max(100).default([]),
  warnEscalation: z.object({
    enabled: z.boolean().default(false),
    threshold: z.number().int().min(2).max(20).default(3),
    action: z.enum(['timeout', 'kick', 'ban']).default('timeout'),
    durationMinutes: z.number().int().min(1).max(40320).default(30),
  }).default({ enabled: false, threshold: 3, action: 'timeout', durationMinutes: 30 }),
}).optional();

export const MusicConfigSchema = z.object({
  djRoleId: SnowflakeSchema.nullable().optional().default(null),
  defaultVolume: z.number().int().min(0).max(100).default(75),
  restrictedChannelIds: z.array(SnowflakeSchema).max(50).default([]),
  twentyFourSeven: z.boolean().default(false),
}).optional();

export const CommandRestrictionSchema = z.object({
  allowedRoles: z.array(SnowflakeSchema).max(50).default([]),
  blockedRoles: z.array(SnowflakeSchema).max(50).default([]),
  allowedChannels: z.array(SnowflakeSchema).max(50).default([]),
  blockedChannels: z.array(SnowflakeSchema).max(50).default([]),
});

export const CustomCommandSchema = z.object({
  id: z.string().min(1).max(64),
  trigger: z.string().min(1).max(32),
  response: z.string().max(2000).default(''),
  embedTitle: z.string().max(256).nullable().optional().default(null),
  embedDescription: z.string().max(2000).nullable().optional().default(null),
  embedColor: z.string().max(16).nullable().optional().default('#5865F2'),
  allowedRoles: z.array(SnowflakeSchema).max(25).default([]),
  cooldownSec: z.number().int().min(0).max(3600).default(3),
  enabled: z.boolean().default(true),
  deleteTrigger: z.boolean().default(false),
});

export const LevelingConfigSchema = z.object({
  enabled: z.boolean().default(true),
  xpPerMessage: z.object({
    min: z.number().int().min(1).max(500).default(15),
    max: z.number().int().min(1).max(1000).default(25),
  }).default({ min: 15, max: 25 }),
  xpCooldown: z.number().int().min(0).max(3600).default(20),
  levelUpMessage: z.string().max(500).default('{user} has leveled up to level {level}!'),
  levelUpChannel: SnowflakeSchema.nullable().optional().default(null),
  ignoredChannels: z.array(SnowflakeSchema).max(100).default([]),
  ignoredRoles: z.array(SnowflakeSchema).max(100).default([]),
  blacklistedUsers: z.array(SnowflakeSchema).max(500).default([]),
  roleRewards: z.record(SnowflakeSchema).default({}),
  announceLevelUp: z.boolean().default(true),
  xpMultiplier: z.number().min(0.1).max(10).default(1),
}).optional();

export const EconomySettingsSchema = z.object({
  enabled: z.boolean().default(true),
  currencyName: z.string().min(1).max(32).default('coins'),
  currencySymbol: z.string().min(1).max(8).default('$'),
  dailyAmount: z.number().int().min(0).max(1000000).default(100),
  workMin: z.number().int().min(0).max(100000).default(10),
  workMax: z.number().int().min(0).max(1000000).default(100),
  startingBalance: z.number().int().min(0).max(1000000).default(0),
}).optional();

export const GuildConfigSchema = z
  .object({
    prefix: z.string().min(1).max(10).optional(),
    modRole: z.string().nullable().optional(),
    adminRole: z.string().nullable().optional(),
    logChannelId: z.string().nullable().optional(),
    welcomeChannel: z.string().nullable().optional(),
    welcomeMessage: z.string().max(2000).optional(),
    autoRole: z.string().nullable().optional(),
    dmOnClose: z.boolean().optional(),
    reportChannelId: z.string().nullable().optional(),
    birthdayChannelId: z.string().nullable().optional(),
    birthdayRoleId: z.string().nullable().optional(),
    premiumRoleId: z.string().nullable().optional(),
    logIgnore: LogIgnoreSchema.optional(),
    disabledCommands: z.record(z.boolean()).optional(),
    disabledCategories: z.record(z.boolean()).optional(),
    commandRestrictions: z.record(CommandRestrictionSchema).optional(),
    logging: LoggingConfigSchema.optional(),
    ticketLogging: TicketLoggingSchema.optional(),
    enableLogging: z.boolean().optional(),
    verification: VerificationConfigSchema,
    automod: AutoModConfigSchema,
    music: MusicConfigSchema,
    leveling: LevelingConfigSchema,
    economySettings: EconomySettingsSchema,
    giveawayCreatorRoles: z.array(SnowflakeSchema).max(50).optional(),
    templates: z.object({
      welcomeMessage: z.string().max(2000).optional(),
      boostMessage: z.string().max(2000).optional(),
      rulesEmbeds: z.array(z.any()).max(10).optional(),
      ticketPanel: z.object({
        title: z.string().max(256).optional(),
        description: z.string().max(4096).optional(),
        footer: z.string().max(2048).optional(),
        buttonLabel: z.string().max(80).optional(),
      }).optional(),
    }).optional(),
    customCommands: z.array(CustomCommandSchema).max(100).optional(),
  })
  .passthrough();

export const EconomyDataSchema = z
  .object({
    wallet: z.number().nonnegative().default(0),
    bank: z.number().nonnegative().default(0),
    bankLevel: z.number().int().nonnegative().default(0),
    dailyStreak: z.number().int().nonnegative().default(0),
    lastDaily: z.number().int().nonnegative().default(0),
    lastWeekly: z.number().int().nonnegative().default(0),
    lastWork: z.number().int().nonnegative().default(0),
    lastCrime: z.number().int().nonnegative().default(0),
    lastRob: z.number().int().nonnegative().default(0),
    lastMine: z.number().int().nonnegative().default(0),
    lastGamble: z.number().int().nonnegative().default(0),
    lastFish: z.number().int().nonnegative().default(0),
    lastBeg: z.number().int().nonnegative().default(0),
    lastSlut: z.number().int().nonnegative().default(0),
    jailedUntil: z.number().int().nonnegative().default(0),
    criminalRecord: z.number().int().nonnegative().default(0),
    bailAmount: z.number().int().nonnegative().default(0),
    lastCrimeType: z.string().nullable().optional().default(null),
    lastBustedAt: z.number().int().nonnegative().default(0),
    lastDeposit: z.number().int().nonnegative().default(0),
    lastWithdraw: z.number().int().nonnegative().default(0),
    xp: z.number().int().nonnegative().default(0),
    level: z.number().int().nonnegative().default(1),
    inventory: z.record(z.any()).default({}),
    cooldowns: z.record(z.number().int().nonnegative()).default({}),
    stats: z.record(z.number().nonnegative()).default({})
  })
  .passthrough();

const DEFAULT_LOGGING = {
  enabled: false,
  channels: { audit: null, applications: null, reports: null },
  ignore: { users: [], channels: [] },
  enabledEvents: {},
};

function migrateLoggingConfig(raw = {}, legacy = {}) {
  const base = typeof raw === 'object' && raw !== null ? raw : {};
  const {
    logChannelId,
    reportChannelId,
    enableLogging,
    logIgnore,
  } = legacy;

  const auditChannel =
    base.channels?.audit ??
    base.channelId ??
    logChannelId ??
    null;

  const applicationsChannel = base.channels?.applications ?? null;

  const reportsChannel =
    base.channels?.reports ??
    reportChannelId ??
    null;

  const ignore = {
    users: base.ignore?.users ?? logIgnore?.users ?? [],
    channels: base.ignore?.channels ?? logIgnore?.channels ?? [],
  };

  let enabled = base.enabled ?? false;
  if (enableLogging === false) {
    enabled = false;
  } else if (auditChannel && base.enabled === undefined && enableLogging !== false) {
    enabled = base.enabled ?? Boolean(enableLogging);
  }

  const { channelId: _legacyChannelId, ignore: _ignore, channels: _channels, ...rest } = base;

  return {
    ...DEFAULT_LOGGING,
    ...rest,
    enabled,
    channels: {
      audit: auditChannel,
      applications: applicationsChannel,
      reports: reportsChannel,
    },
    ignore,
    enabledEvents: base.enabledEvents ?? {},
  };
}

export function stripLegacyLoggingFields(config) {
  if (!config || typeof config !== 'object') {
    return config;
  }

  const {
    logChannelId: _logChannelId,
    enableLogging: _enableLogging,
    reportChannelId: _reportChannelId,
    logIgnore: _logIgnore,
    ...rest
  } = config;

  if (rest.logging && typeof rest.logging === 'object') {
    const { channelId: _channelId, ...loggingRest } = rest.logging;
    rest.logging = loggingRest;
  }

  return rest;
}

export function normalizeGuildConfig(raw, defaults = {}) {
  const base = typeof raw === 'object' && raw !== null ? sanitizePlainObject(raw) : {};
  const merged = { ...defaults, ...base };

  merged.logging = migrateLoggingConfig(merged.logging, {
    logChannelId: merged.logChannelId,
    reportChannelId: merged.reportChannelId,
    enableLogging: merged.enableLogging,
    logIgnore: merged.logIgnore,
  });

  const parsed = GuildConfigSchema.safeParse(merged);
  const normalized = parsed.success ? parsed.data : { ...defaults, ...merged };

  normalized.logging = migrateLoggingConfig(normalized.logging, {
    logChannelId: normalized.logChannelId,
    reportChannelId: normalized.reportChannelId,
    enableLogging: normalized.enableLogging,
    logIgnore: normalized.logIgnore,
  });

  return stripLegacyLoggingFields(normalized);
}

export function normalizeEconomyData(raw, defaults = {}) {
  const base = typeof raw === 'object' && raw !== null ? sanitizePlainObject(raw) : {};
  const merged = { ...defaults, ...base };
  const parsed = EconomyDataSchema.safeParse(merged);
  return parsed.success ? parsed.data : { ...defaults, ...base };
}

export function validateGuildConfigOrThrow(rawConfig, context = {}) {
  const sanitized = sanitizePlainObject(rawConfig);
  const normalized = normalizeGuildConfig(sanitized);
  const parsed = GuildConfigSchema.safeParse(normalized);

  if (parsed.success) {
    return stripLegacyLoggingFields({
      ...normalized,
      logging: migrateLoggingConfig(normalized.logging, {}),
    });
  }

  throw createError(
    'Invalid guild configuration payload',
    ErrorTypes.VALIDATION,
    'Configuration payload is invalid. Please review provided values and try again.',
    {
      ...context,
      errorCode: 'VALIDATION_FAILED',
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code
      }))
    }
  );
}
