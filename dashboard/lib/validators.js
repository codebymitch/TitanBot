// dashboard/lib/validators.js — strict Zod validation schemas for dashboard API inputs

import { z } from 'zod';

export const SnowflakeSchema = z.string().regex(/^\d{17,20}$/, 'Invalid Discord Snowflake ID');
export const EntityIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, 'Invalid identifier');

const SafeRecordKey = z
  .string()
  .min(1)
  .max(64)
  .refine((k) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype', 'Forbidden key');

const boundedRecord = (valSchema, maxEntries = 300) =>
  z.record(SafeRecordKey, valSchema).refine(
    (obj) => Object.keys(obj).length <= maxEntries,
    `Too many entries (max ${maxEntries})`
  );

export const ResolveStatusBodySchema = z.object({
  status: z.enum(['open', 'resolved', 'appealed', 'deleted']).default('resolved'),
  note: z.string().max(500).optional(),
}).strict();

export const ConfigPatchBodySchema = z.object({
  domain: z.enum([
    'all',
    'general',
    'automod',
    'tickets',
    'welcome',
    'leveling',
    'economy',
    'music',
    'commands',
    'custom_commands',
    'logging',
    'verification',
    'birthdays',
    'templates',
    'roles',
    'layout',
    'pro_features',
  ]).default('all'),
  patch: z.object({
    prefix: z.string().min(1).max(10).optional(),
    modRole: SnowflakeSchema.nullable().optional(),
    adminRole: SnowflakeSchema.nullable().optional(),
    autoRole: SnowflakeSchema.nullable().optional(),
    welcomeChannel: SnowflakeSchema.nullable().optional(),
    welcomeMessage: z.string().max(2000).optional(),
    dmOnClose: z.boolean().optional(),
    maxTicketsPerUser: z.number().int().min(1).max(50).optional(),
    ticketCategoryId: SnowflakeSchema.nullable().optional(),
    ticketClosedCategoryId: SnowflakeSchema.nullable().optional(),
    ticketStaffRoleId: SnowflakeSchema.nullable().optional(),
    ticketPanelChannelId: SnowflakeSchema.nullable().optional(),
    ticketLogsChannelId: SnowflakeSchema.nullable().optional(),
    ticketTranscriptChannelId: SnowflakeSchema.nullable().optional(),
    ticketPanelMessage: z.string().max(2000).optional(),
    ticketButtonLabel: z.string().min(1).max(80).optional(),
    tickets: z.object({
      enablePriority: z.boolean().optional(),
      autoHelperEnabled: z.boolean().optional(),
      permanentTranscripts: z.boolean().optional(),
      faqEntries: z.array(z.object({
        id: z.string().max(64).optional(),
        keywords: z.string().trim().min(1).max(200),
        answer: z.string().trim().min(1).max(1500),
      })).max(25).optional(),
    }).optional(),
    birthdayChannelId: SnowflakeSchema.nullable().optional(),
    birthdayRoleId: SnowflakeSchema.nullable().optional(),
    disabledCommands: boundedRecord(z.boolean()).optional(),
    disabledCategories: boundedRecord(z.boolean()).optional(),
    commandRestrictions: boundedRecord(z.object({
      allowedRoles: z.array(SnowflakeSchema).max(50).default([]),
      blockedRoles: z.array(SnowflakeSchema).max(50).default([]),
      allowedChannels: z.array(SnowflakeSchema).max(50).default([]),
      blockedChannels: z.array(SnowflakeSchema).max(50).default([]),
    })).optional(),
    automod: z.object({
      enabled: z.boolean().optional(),
      mode: z.enum(['medium', 'custom', 'off']).optional(),
      configuredInDashboard: z.boolean().optional(),
      aiSmartEnabled: z.boolean().optional(),
      aiSensitivity: z.enum(['balanced', 'strict', 'relaxed']).optional(),
      spamEnabled: z.boolean().optional(),
      spamThreshold: z.number().int().min(2).max(30).optional(),
      spamWindowSec: z.number().int().min(2).max(60).optional(),
      repeatSpamThreshold: z.number().int().min(2).max(20).optional(),
      repeatSpamWindowSec: z.number().int().min(2).max(60).optional(),
      mentionsEnabled: z.boolean().optional(),
      maxMentions: z.number().int().min(1).max(50).optional(),
      linksEnabled: z.boolean().optional(),
      invitesBlocked: z.boolean().optional(),
      allowedDomains: z.array(z.string().max(128)).max(100).optional(),
      badWordsEnabled: z.boolean().optional(),
      badWords: z.array(z.string().max(64)).max(200).optional(),
      capsEnabled: z.boolean().optional(),
      capsPercent: z.number().int().min(50).max(100).optional(),
      raidEnabled: z.boolean().optional(),
      raidThreshold: z.number().int().min(3).max(100).optional(),
      raidWindowSec: z.number().int().min(3).max(120).optional(),
      raidAction: z.enum(['timeout', 'kick', 'alert']).optional(),
      punishment: z.enum(['escalate', 'delete', 'warn', 'timeout']).optional(),
      timeoutMinutes: z.number().int().min(1).max(40320).optional(),
      mutedRoleId: SnowflakeSchema.nullable().optional(),
      ignoredChannelIds: z.array(SnowflakeSchema).max(100).optional(),
      ignoredRoleIds: z.array(SnowflakeSchema).max(100).optional(),
      warnEscalation: z.object({
        enabled: z.boolean(),
        threshold: z.number().int().min(2).max(20),
        action: z.enum(['timeout', 'kick', 'ban']),
        durationMinutes: z.number().int().min(1).max(40320),
      }).optional(),
    }).optional(),
    music: z.object({
      djRoleId: SnowflakeSchema.nullable().optional(),
      defaultVolume: z.number().int().min(0).max(100).optional(),
      restrictedChannelIds: z.array(SnowflakeSchema).max(50).optional(),
      twentyFourSeven: z.boolean().optional(),
    }).optional(),
    leveling: z.object({
      enabled: z.boolean().optional(),
      voiceXpEnabled: z.boolean().optional(),
      voiceXpPerMinute: z.number().int().min(1).max(120).optional(),
      xpPerMessage: z.object({
        min: z.number().int().min(1).max(500),
        max: z.number().int().min(1).max(1000),
      }).optional(),
      xpCooldown: z.number().int().min(0).max(3600).optional(),
      levelUpMessage: z.string().max(500).optional(),
      levelUpChannel: SnowflakeSchema.nullable().optional(),
      ignoredChannels: z.array(SnowflakeSchema).max(100).optional(),
      ignoredRoles: z.array(SnowflakeSchema).max(100).optional(),
      roleRewards: boundedRecord(SnowflakeSchema, 100).optional(),
      announceLevelUp: z.boolean().optional(),
      xpMultiplier: z.number().min(0.1).max(10).optional(),
    }).optional(),
    economySettings: z.object({
      enabled: z.boolean().optional(),
      currencyName: z.string().min(1).max(32).optional(),
      currencySymbol: z.string().min(1).max(8).optional(),
      dailyAmount: z.number().int().min(0).max(1000000).optional(),
      workMin: z.number().int().min(0).max(100000).optional(),
      workMax: z.number().int().min(0).max(1000000).optional(),
      startingBalance: z.number().int().min(0).max(1000000).optional(),
      bailMultiplier: z.number().min(0.1).max(10).optional(),
      minBet: z.number().int().min(1).max(100000).optional(),
      defaultBet: z.number().int().min(1).max(1000000).optional(),
      casinoEnabled: z.boolean().optional(),
    }).optional(),
    logging: z.object({
      enabled: z.boolean().optional(),
      channels: z.object({
        audit: SnowflakeSchema.nullable().optional(),
        applications: SnowflakeSchema.nullable().optional(),
        reports: SnowflakeSchema.nullable().optional(),
      }).optional(),
      ignore: z.object({
        users: z.array(SnowflakeSchema).max(100).optional(),
        channels: z.array(SnowflakeSchema).max(100).optional(),
      }).optional(),
      enabledEvents: boundedRecord(z.boolean(), 60).optional(),
    }).optional(),
    verification: z.object({
      enabled: z.boolean().optional(),
      channelId: SnowflakeSchema.nullable().optional(),
      roleId: SnowflakeSchema.nullable().optional(),
      message: z.string().max(2000).optional(),
      buttonText: z.string().max(80).optional(),
      autoVerify: z.object({
        enabled: z.boolean().optional(),
        criteria: z.enum(['account_age', 'server_size', 'none']).optional(),
        accountAgeDays: z.number().int().min(1).max(365).nullable().optional(),
        roleId: SnowflakeSchema.nullable().optional(),
      }).optional(),
    }).optional(),
    templates: z.object({
      welcomeMessage: z.string().max(2000).optional(),
      boostMessage: z.string().max(2000).optional(),
      boostChannelId: SnowflakeSchema.nullable().optional(),
      rulesEmbeds: z.array(z.object({
        channelId: SnowflakeSchema.nullable().optional(),
        messageId: SnowflakeSchema.nullable().optional(),
        title: z.string().max(256).optional(),
        description: z.string().max(4000).optional(),
        footer: z.string().max(500).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      })).max(10).optional(),
      infoGuides: z.array(z.object({
        channelId: SnowflakeSchema.nullable().optional(),
        messageId: SnowflakeSchema.nullable().optional(),
        title: z.string().max(256).optional(),
        description: z.string().max(4000).optional(),
        footer: z.string().max(500).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      })).max(10).optional(),
      customEmbeds: z.array(z.object({
        channelId: SnowflakeSchema.nullable().optional(),
        messageId: SnowflakeSchema.nullable().optional(),
        title: z.string().max(256).optional(),
        description: z.string().max(4000).optional(),
        footer: z.string().max(500).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      })).max(25).optional(),
      ticketPanel: z.object({
        title: z.string().max(256).optional(),
        description: z.string().max(4096).optional(),
        footer: z.string().max(2048).optional(),
        buttonLabel: z.string().max(80).optional(),
      }).optional(),
    }).optional(),
    customCommands: z.array(z.object({
      id: z.string().min(1).max(64),
      trigger: z.string().min(1).max(32).regex(/^[a-zA-Z0-9_-]+$/, 'Trigger must be alphanumeric, dash, or underscore'),
      response: z.string().max(3500).default(''),
      embedTitle: z.string().max(256).nullable().optional(),
      embedDescription: z.string().max(2000).nullable().optional(),
      embedColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
      allowedRoles: z.array(SnowflakeSchema).max(25).default([]),
      cooldownSec: z.number().int().min(0).max(3600).default(3),
      enabled: z.boolean().default(true),
      deleteTrigger: z.boolean().default(false),
    })).max(500).optional(),
    proFeatures: z.object({
      aiAutoModEnabled: z.boolean().optional(),
      ticketAutoHelperEnabled: z.boolean().optional(),
      ticketFaqEntries: z.array(z.object({
        id: z.string().max(64),
        keywords: z.string().trim().min(1).max(200),
        answer: z.string().trim().min(1).max(1500),
      })).max(25).optional(),
      voiceXpEnabled: z.boolean().optional(),
      voiceXpPerMinute: z.number().int().min(1).max(120).optional(),
      proMultiplierEnabled: z.boolean().optional(),
      permanentTranscriptsEnabled: z.boolean().optional(),
      scheduledEmbeds: z.array(z.object({
        id: z.string().max(64),
        channelId: SnowflakeSchema,
        title: z.string().trim().min(1).max(256),
        description: z.string().trim().min(1).max(3500),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        intervalMinutes: z.number().int().min(15).max(10080),
        enabled: z.boolean().default(true),
        lastSentAt: z.number().nullable().optional(),
      })).max(15).optional(),
      socialFeeds: z.array(z.object({
        id: z.string().max(64),
        platform: z.enum(['youtube', 'twitch', 'instagram']),
        handle: z.string().trim().min(1).max(120),
        channelId: SnowflakeSchema,
        customMessage: z.string().max(500).optional(),
        enabled: z.boolean().default(true),
        lastItemId: z.string().max(256).nullable().optional(),
      })).max(15).optional(),
    }).optional(),
  }).strict(),
});

const SafeHttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^https?:\/\//i.test(v), 'URL must start with http:// or https://');

export const ActionPayloadSchemas = {
  'deploy-ticket-panel': z.object({
    channelId: SnowflakeSchema,
    panelTitle: z.string().min(1).max(256).optional(),
    panelMessage: z.string().min(1).max(2000).optional(),
    buttonLabel: z.string().min(1).max(80).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    footer: z.string().max(500).optional(),
    updateExisting: z.boolean().optional(),
  }),
  'deploy-reaction-role': z.object({
    channelId: SnowflakeSchema,
    title: z.string().min(1).max(256),
    description: z.string().min(1).max(2000),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    roleIds: z.array(SnowflakeSchema).min(1).max(25),
    roleEmojis: z.record(z.string().max(64)).optional(),
  }),
  'delete-reaction-role': z.object({
    messageId: SnowflakeSchema,
  }),
  'create-channel': z.object({
    name: z.string().trim().min(1).max(100),
    type: z.enum(['text', 'voice', 'category']).default('text'),
    parentId: SnowflakeSchema.nullable().optional(),
    topic: z.string().max(1024).optional(),
  }),
  'create-role': z.object({
    name: z.string().trim().min(1).max(100),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    hoist: z.boolean().default(false),
    mentionable: z.boolean().default(false),
  }),
  'launch-giveaway': z.object({
    channelId: SnowflakeSchema,
    prize: z.string().min(1).max(256),
    duration: z.string().regex(/^\d+[smhd]$/i, 'Use format like 30m, 2h, 3d'),
    winners: z.number().int().min(1).max(10),
  }),
  'control-giveaway': z.object({
    action: z.enum(['end', 'reroll', 'delete']),
    messageId: SnowflakeSchema,
  }),
  'test-welcome': z.object({
    channelId: SnowflakeSchema.nullable().optional(),
  }),
  'test-goodbye': z.object({
    channelId: SnowflakeSchema.nullable().optional(),
  }),
  'test-rules': z.object({
    channelId: SnowflakeSchema.nullable().optional(),
    title: z.string().max(256).optional(),
    description: z.string().max(4000).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    footer: z.string().max(500).optional(),
    rulesEmbeds: z
      .array(
        z.object({
          title: z.string().min(1).max(256),
          description: z.string().min(1).max(4000),
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          footer: z.string().max(500).optional(),
        })
      )
      .max(4)
      .optional(),
  }),
  'test-ticket': z.object({
    channelId: SnowflakeSchema.nullable().optional(),
    panelTitle: z.string().max(256).optional(),
    panelMessage: z.string().max(2000).optional(),
    buttonLabel: z.string().max(80).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    footer: z.string().max(500).optional(),
  }),
  'test-levelup': z.object({
    channelId: SnowflakeSchema.nullable().optional(),
    template: z.string().max(500).optional(),
  }),
  'update-welcome': z.object({
    enabled: z.boolean().optional(),
    channelId: SnowflakeSchema.nullable().optional(),
    welcomeMessage: z.string().max(2000).optional(),
    welcomePing: z.boolean().optional(),
    welcomeImage: z.string().max(500).nullable().optional(),
    welcomeEmbed: z.object({
      title: z.string().max(256).optional(),
      description: z.string().max(2000).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      footer: z.string().max(500).optional(),
      thumbnail: z.boolean().optional(),
    }).optional(),
    goodbyeEnabled: z.boolean().optional(),
    goodbyeChannelId: SnowflakeSchema.nullable().optional(),
    leaveMessage: z.string().max(2000).optional(),
    goodbyePing: z.boolean().optional(),
    leaveEmbed: z.object({
      title: z.string().max(256).optional(),
      description: z.string().max(2000).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      footer: z.string().max(500).optional(),
      thumbnail: z.boolean().optional(),
    }).optional(),
    boostEnabled: z.boolean().optional(),
    boostChannelId: SnowflakeSchema.nullable().optional(),
    boostMessage: z.string().max(2000).optional(),
    roleIds: z.array(SnowflakeSchema).max(10).optional(),
    botRoleIds: z.array(SnowflakeSchema).max(10).optional(),
    autoRoleDelay: z.number().int().min(0).max(300).optional(),
  }),
  'mod-action': z.object({
    action: z.enum(['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban']),
    targetUserId: SnowflakeSchema,
    reason: z.string().min(1).max(500),
    durationMinutes: z.number().int().min(1).max(40320).optional(),
    deleteDays: z.number().int().min(0).max(7).optional(),
  }),
  'deploy-verification-panel': z.object({
    channelId: SnowflakeSchema,
    roleId: SnowflakeSchema,
    message: z.string().min(1).max(2000).optional(),
    buttonText: z.string().min(1).max(80).optional(),
  }),
  'manage-counter': z.object({
    action: z.enum(['create', 'refresh', 'delete']),
    type: z.enum(['members', 'members_only', 'bots']).optional(),
    channelType: z.enum(['voice', 'text']).optional(),
    categoryId: SnowflakeSchema.nullable().optional(),
    counterId: z.string().max(128).optional(),
  }),
  'music-control': z.object({
    action: z.enum(['pause', 'resume', 'skip', 'stop', 'volume', 'loop', 'shuffle']),
    volume: z.number().int().min(0).max(100).optional(),
    mode: z.enum(['none', 'track', 'queue']).optional(),
  }),
  'manage-ticket': z.object({
    channelId: SnowflakeSchema,
    action: z.enum(['close', 'delete']),
    reason: z.string().max(300).optional(),
  }),
  'update-jtc': z.object({
    enabled: z.boolean().optional(),
    channelNameTemplate: z.string().max(100).optional(),
    userLimit: z.number().int().min(0).max(99).optional(),
    bitrate: z.number().int().min(8000).max(384000).optional(),
    triggerChannels: z.array(SnowflakeSchema).max(10).optional(),
  }),
  'set-birthday': z.object({
    userId: SnowflakeSchema,
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
  }),
  'delete-birthday': z.object({
    userId: SnowflakeSchema,
  }),
  'save-message-template': z.object({
    templateKey: z.enum(['rules', 'ticket', 'info_guide', 'custom_embed']),
    channelId: SnowflakeSchema.nullable().optional(),
    messageId: SnowflakeSchema.nullable().optional(),
    title: z.string().min(1).max(256),
    description: z.string().min(1).max(4000),
    footer: z.string().max(500).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    buttonLabel: z.string().max(80).optional(),
    rulesEmbeds: z
      .array(
        z.object({
          title: z.string().min(1).max(256),
          description: z.string().min(1).max(4000),
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          footer: z.string().max(500).optional(),
        })
      )
      .max(4)
      .optional(),
    imageUrl: SafeHttpUrlSchema.nullable().optional(),
    thumbnailUrl: SafeHttpUrlSchema.nullable().optional(),
    linkButtons: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(80),
          url: SafeHttpUrlSchema,
        })
      )
      .max(5)
      .optional(),
    publishNow: z.boolean().default(true),
  }),
  'run-one-click-setup': z.object({
    mode: z.enum(['full', 'panels_only']).default('full'),
    notifyChannel: z.boolean().default(false),
  }),
  'apply-fallen-angel-defaults': z.object({
    scope: z.enum(['all', 'tickets', 'rules', 'welcome', 'reaction-roles', 'automod', 'leveling']).default('all'),
    deployPanels: z.boolean().default(true),
  }),
  'update-channel-locks': z.object({
    enforceChannels: z.boolean().optional(),
    economyChannelId: SnowflakeSchema.nullable().optional(),
    crimeChannelId: SnowflakeSchema.nullable().optional(),
    casinoChannelId: SnowflakeSchema.nullable().optional(),
    gamesChannelId: SnowflakeSchema.nullable().optional(),
    puzzleChannelId: SnowflakeSchema.nullable().optional(),
    partyChannelId: SnowflakeSchema.nullable().optional(),
    eventsChannelId: SnowflakeSchema.nullable().optional(),
    giveawaysChannelId: SnowflakeSchema.nullable().optional(),
    ticketChannelId: SnowflakeSchema.nullable().optional(),
    transcriptsChannelId: SnowflakeSchema.nullable().optional(),
    staffChannelId: SnowflakeSchema.nullable().optional(),
    modLogsChannelId: SnowflakeSchema.nullable().optional(),
    memberLogsChannelId: SnowflakeSchema.nullable().optional(),
    welcomeChannelId: SnowflakeSchema.nullable().optional(),
    rulesChannelId: SnowflakeSchema.nullable().optional(),
    boostsChannelId: SnowflakeSchema.nullable().optional(),
    levelChannelId: SnowflakeSchema.nullable().optional(),
    selfrolesChannelId: SnowflakeSchema.nullable().optional(),
    birthdaysChannelId: SnowflakeSchema.nullable().optional(),
    musicChannelId: SnowflakeSchema.nullable().optional(),
    jtcChannelId: SnowflakeSchema.nullable().optional(),
  }),
  'sync-progression-roles': z.object({
    includeLevelTiers: z.boolean().default(true),
    includeAchievements: z.boolean().default(true),
    levelTierRoles: z.record(SnowflakeSchema.nullable()).optional(),
    achievementRoles: z.record(SnowflakeSchema.nullable()).optional(),
    createMissing: z.boolean().default(false),
  }),
  'upsert-custom-command': z.object({
    name: z.string().min(1).max(32),
    title: z.string().max(200).nullable().optional(),
    response: z.string().min(1).max(3500),
  }),
  'delete-custom-command': z.object({
    name: z.string().min(1).max(32),
  }),
};

export const BillingCheckoutBodySchema = z.object({
  guildId: SnowflakeSchema,
  billingCycle: z.enum(['monthly', 'yearly']).default('monthly'),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
  timezone: z.string().max(64).optional(),
  autoScaleTier: z.boolean().optional(),
}).strict();

export const BillingUpgradeTierSchema = z.object({
  guildId: SnowflakeSchema,
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
}).strict();

export const BotProfileBodySchema = z.object({
  nick: z.string().trim().max(32).nullable().optional(),
  bio: z.string().trim().max(190).nullable().optional(),
  statusText: z.string().trim().max(128).nullable().optional(),
  presenceStatus: z.enum(['online', 'idle', 'dnd', 'invisible']).optional(),
  avatarDataUri: z
    .string()
    .max(600_000)
    .refine(
      (v) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v),
      'Avatar must be a valid base64 image data URI'
    )
    .nullable()
    .optional(),
}).strict();

export const PremiumCardsBodySchema = z.object({
  welcomeCardArtUrl: SafeHttpUrlSchema.nullable().optional(),
  goodbyeCardArtUrl: SafeHttpUrlSchema.nullable().optional(),
  levelUpCardArtUrl: SafeHttpUrlSchema.nullable().optional(),
  cardFont: z.enum(['Space Grotesk', 'Inter', 'JetBrains Mono', 'Outfit', 'Georgia']).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
}).strict();

export const InstagramQuestBodySchema = z.object({
  instagramUsername: z.string().trim().min(2).max(40),
}).strict();

export const TopggQuestBodySchema = z.object({
  guildId: SnowflakeSchema.optional(),
  starRating: z.number().int().min(4).max(5).default(5),
  reviewConfirmed: z.boolean().default(true),
}).strict();

export const DropCodeRedeemBodySchema = z.object({
  code: z.string().trim().min(3).max(40),
}).strict();

export const AdminPauseInstaBodySchema = z.object({
  instagramUsername: z.string().trim().min(2).max(40),
}).strict();

export const AdminCreateCodeBodySchema = z.object({
  code: z.string().trim().min(3).max(40),
  durationDays: z.number().int().min(1).max(365).default(7),
  maxUses: z.number().int().min(1).max(10000).default(25),
  expiresInDays: z.number().int().min(1).max(365).default(30),
}).strict();

export const EmojiNameSchema = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .regex(/^[A-Za-z0-9_]+$/, 'Emoji name must use 2–32 letters, numbers, or underscores.');

export const EmojiImageDataUriSchema = z
  .string()
  .max(520_000)
  .refine(
    (v) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v),
    'Emoji image must be a base64 PNG, JPG, WEBP, or GIF under 380KB.'
  );

export const CreateGuildEmojiBodySchema = z
  .object({
    name: EmojiNameSchema,
    imageDataUri: EmojiImageDataUriSchema.optional(),
    sourceEmojiId: SnowflakeSchema.optional(),
    animated: z.boolean().optional(),
  })
  .strict()
  .refine(
    (val) => Boolean(val.imageDataUri || val.sourceEmojiId),
    'Provide an image upload or a Fallen Angel emoji to install.'
  );

export const RenameGuildEmojiBodySchema = z.object({
  name: EmojiNameSchema,
}).strict();

export const CreateAppEmojiBodySchema = z.object({
  items: z.array(
    z.object({
      name: EmojiNameSchema,
      imageDataUri: EmojiImageDataUriSchema,
    }).strict()
  ).min(1).max(25),
}).strict();


