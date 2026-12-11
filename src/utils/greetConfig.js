// Unified configuration layer for the Welcome Dashboard system.
//
// Everything the dashboard edits lives in one per-guild record (key
// `guild:{guildId}:welcome`): the four greet features, the general settings and
// the usage statistics. Feature data is stored under `greetMessages.{kind}` and
// mirrored into the legacy flat fields so the join/leave events keep working.

import { getWelcomeConfig, saveWelcomeConfig } from './database.js';
import { createDefaultGreetFeature, getGreetFeature } from './greetMessages.js';

export const GREET_KINDS = ['welcome', 'goodbye', 'ban', 'booster'];

export const GREET_KIND_META = {
    welcome: { label: 'Welcome', emoji: '🟢', description: 'When a member joins the server' },
    goodbye: { label: 'Goodbye', emoji: '🔴', description: 'When a member leaves the server' },
    ban: { label: 'Ban', emoji: '🔨', description: 'When a member is banned' },
    booster: { label: 'Booster', emoji: '🚀', description: 'When a member boosts the server' },
};

export const DEFAULT_GENERAL = {
    color: '#5865F2',
    footerText: 'Powered by Manay',
    authorName: '',
    authorIconUrl: '',
    timestamp: true,
    language: 'en',
    managerRoleId: null,
};

export const DEFAULT_STATS = {
    welcome: 0,
    goodbye: 0,
    ban: 0,
    booster: 0,
    lastAt: null,
};

export const LANGUAGES = [
    { label: 'English', value: 'en' },
    { label: 'Bahasa Indonesia', value: 'id' },
];

function mergeDefaults(defaults, stored) {
    return { ...defaults, ...(stored && typeof stored === 'object' ? stored : {}) };
}

/** Read the full dashboard config for a guild (features + general + statistics). */
export async function getGreetConfig(client, guildId) {
    const raw = await getWelcomeConfig(client, guildId);
    const config = {
        welcome: getGreetFeature(raw, 'welcome'),
        goodbye: getGreetFeature(raw, 'goodbye'),
        ban: getGreetFeature(raw, 'ban'),
        booster: getGreetFeature(raw, 'booster'),
        general: mergeDefaults(DEFAULT_GENERAL, raw?.greetGeneral),
        stats: mergeDefaults(DEFAULT_STATS, raw?.greetStats),
    };
    return config;
}

/** Number of features that are enabled and have a destination channel. */
export function countActiveFeatures(config) {
    return GREET_KINDS.filter(kind => {
        const feature = config?.[kind];
        return feature?.enabled && feature?.channelId;
    }).length;
}

/** Persist a single feature, keeping the legacy flat fields in sync. */
export async function saveGreetFeature(client, guildId, kind, feature) {
    const current = await getWelcomeConfig(client, guildId);
    const clean = structuredClone(feature);
    const next = {
        ...current,
        greetMessages: {
            ...(current.greetMessages || {}),
            [kind]: clean,
        },
    };

    if (kind === 'welcome') {
        next.enabled = Boolean(clean.enabled);
        next.welcomePing = Boolean(clean.ping);
        next.channelId = clean.channelId || null;
        next.welcomeMessage = clean.message;
        next.welcomeEmbed = clean.embed;
        next.welcomeImage = clean.embed?.imageUrl || null;
    } else if (kind === 'goodbye') {
        next.goodbyeEnabled = Boolean(clean.enabled);
        next.goodbyePing = Boolean(clean.ping);
        next.goodbyeChannelId = clean.channelId || null;
        next.leaveMessage = clean.message;
        next.leaveEmbed = clean.embed;
    } else if (kind === 'booster') {
        next.boosterEnabled = Boolean(clean.enabled);
        next.boosterPing = Boolean(clean.ping);
        next.boosterChannelId = clean.channelId || null;
        next.boosterMessage = clean.message;
        next.boosterEmbed = clean.embed;
    } else if (kind === 'ban') {
        next.banMessagesEnabled = Boolean(clean.enabled);
        next.banLogChannelId = clean.channelId || null;
        next.banPublicChannelId = clean.publicChannelId || null;
    }

    return saveWelcomeConfig(client, guildId, next);
}

/** Persist the general settings. */
export async function saveGreetGeneral(client, guildId, general) {
    const current = await getWelcomeConfig(client, guildId);
    return saveWelcomeConfig(client, guildId, {
        ...current,
        greetGeneral: { ...(current.greetGeneral || {}), ...general },
    });
}

/** Increment the counter for a greet event so the Statistics page is meaningful. */
export async function recordGreetEvent(client, guildId, kind) {
    try {
        const current = await getWelcomeConfig(client, guildId);
        const stats = mergeDefaults(DEFAULT_STATS, current.greetStats);
        stats[kind] = (stats[kind] || 0) + 1;
        stats.lastAt = Date.now();
        await saveWelcomeConfig(client, guildId, { ...current, greetStats: stats });
    } catch {
        // Statistics are best-effort and must never break the greet message itself.
    }
}

/** Reset every dashboard configuration back to defaults. */
export async function resetGreetConfig(client, guildId) {
    const current = await getWelcomeConfig(client, guildId);
    return saveWelcomeConfig(client, guildId, {
        ...current,
        enabled: false,
        channelId: null,
        welcomeMessage: null,
        welcomeEmbed: null,
        welcomeImage: null,
        welcomePing: false,
        goodbyeEnabled: false,
        goodbyeChannelId: null,
        leaveMessage: null,
        leaveEmbed: null,
        goodbyePing: false,
        boosterEnabled: false,
        boosterChannelId: null,
        boosterMessage: null,
        boosterEmbed: null,
        banMessagesEnabled: false,
        banLogChannelId: null,
        banPublicChannelId: null,
        greetMessages: {},
        greetGeneral: {},
        greetStats: {},
    });
}

/** Serialise a guild's greet configuration to a portable JSON string. */
export async function exportGreetConfig(client, guildId) {
    const raw = await getWelcomeConfig(client, guildId);
    return JSON.stringify(
        {
            version: 1,
            greetMessages: raw.greetMessages || {},
            greetGeneral: raw.greetGeneral || {},
        },
        null,
        2,
    );
}

/**
 * Import a previously exported configuration. Returns the list of feature kinds
 * that were applied so the caller can report what changed.
 */
export async function importGreetConfig(client, guildId, json) {
    const parsed = JSON.parse(json);
    const greetMessages = parsed?.greetMessages;
    if (!greetMessages || typeof greetMessages !== 'object') {
        throw new Error('The imported data does not contain any greet configuration.');
    }

    const applied = [];
    for (const kind of GREET_KINDS) {
        if (greetMessages[kind] && typeof greetMessages[kind] === 'object') {
            const feature = { ...createDefaultGreetFeature(kind), ...structuredClone(greetMessages[kind]) };
            await saveGreetFeature(client, guildId, kind, feature);
            applied.push(kind);
        }
    }

    if (parsed?.greetGeneral && typeof parsed.greetGeneral === 'object') {
        await saveGreetGeneral(client, guildId, parsed.greetGeneral);
    }

    return applied;
}
