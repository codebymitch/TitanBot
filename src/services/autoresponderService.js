// autoresponderService.js — manages per-guild autoresponders

import { PermissionFlagsBits } from 'discord.js';
import { getAutorespondersKey } from '../utils/database.js';
import { createEmbed } from '../utils/embeds.js';
import { resolveCustomEmojis } from '../utils/welcome.js';
import { logger } from '../utils/logger.js';

export const MAX_AUTORESPONDERS_PER_GUILD = 50;
export const MAX_TRIGGER_LENGTH = 100;
export const MAX_RESPONSE_LENGTH = 1800;

export const MATCH_TYPES = [
    { name: 'Contains', value: 'contains' },
    { name: 'Exact match', value: 'exact' },
    { name: 'Starts with', value: 'starts_with' },
    { name: 'Ends with', value: 'ends_with' },
    { name: 'Wildcard (*)', value: 'wildcard' },
];

const VALID_MATCH_TYPES = new Set(MATCH_TYPES.map((m) => m.value));

// In-memory cooldown tracker: `${guildId}:${ruleId}:${channelId}` -> expiresAt timestamp
const cooldownMap = new Map();

function generateRuleId(existing = []) {
    const usedIds = new Set(existing.map((rule) => String(rule.id)));
    let candidate = Math.floor(1000 + Math.random() * 9000);
    while (usedIds.has(String(candidate))) {
        candidate = Math.floor(1000 + Math.random() * 9000);
    }
    return String(candidate);
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatAutoresponderText(template, message) {
    let text = String(template ?? '');
    const replacements = {
        '{user}': message.author.toString(),
        '{username}': message.author.username,
        '{server}': message.guild?.name || 'this server',
        '{channel}': message.channel?.toString() || '',
        '{memberCount}': String(message.guild?.memberCount ?? 0),
    };

    for (const [token, value] of Object.entries(replacements)) {
        text = text.split(token).join(value);
    }

    return resolveCustomEmojis(text, message.guild);
}

export async function getAutoresponders(client, guildId) {
    try {
        if (!client?.db || typeof client.db.get !== 'function') {
            logger.warn(`Database unavailable for getAutoresponders in guild ${guildId}`);
            return [];
        }

        const raw = await client.db.get(getAutorespondersKey(guildId), []);
        return Array.isArray(raw) ? raw : [];
    } catch (error) {
        logger.error(`Error loading autoresponders for guild ${guildId}:`, error);
        return [];
    }
}

export async function saveAutoresponders(client, guildId, rules) {
    if (!client?.db || typeof client.db.set !== 'function') {
        throw new Error('database is unavailable right now!');
    }

    const sanitized = Array.isArray(rules) ? rules : [];
    await client.db.set(getAutorespondersKey(guildId), sanitized);
    return sanitized;
}

export function normalizeMatchType(matchType = 'contains') {
    const normalized = String(matchType || 'contains').toLowerCase();
    return VALID_MATCH_TYPES.has(normalized) ? normalized : 'contains';
}

export async function addAutoresponder(client, guildId, input) {
    const trigger = String(input.trigger ?? '').trim();
    const response = String(input.response ?? '').trim();
    const matchType = normalizeMatchType(input.matchType);
    const caseSensitive = Boolean(input.caseSensitive);
    const asEmbed = Boolean(input.asEmbed);
    const cooldown = Math.max(0, Math.min(3600, Number(input.cooldown ?? 3) || 0));
    const channelId = input.channelId || null;

    if (!trigger || trigger.length > MAX_TRIGGER_LENGTH) {
        throw new Error(`oopsies! trigger must be between 1 and ${MAX_TRIGGER_LENGTH} characters!`);
    }
    if (!response || response.length > MAX_RESPONSE_LENGTH) {
        throw new Error(`oopsies! response must be between 1 and ${MAX_RESPONSE_LENGTH} characters!`);
    }

    const rules = await getAutoresponders(client, guildId);
    if (rules.length >= MAX_AUTORESPONDERS_PER_GUILD) {
        throw new Error(`waaa! you reached the max of **${MAX_AUTORESPONDERS_PER_GUILD}** autoresponders! remove one first!`);
    }

    const duplicate = rules.find(
        (rule) =>
            rule.trigger.toLowerCase() === trigger.toLowerCase() &&
            rule.matchType === matchType &&
            (rule.channelId || null) === channelId
    );
    if (duplicate) {
        throw new Error(`uh oh! there is already an autoresponder for \`${trigger}\` (ID \`${duplicate.id}\`)!`);
    }

    const newRule = {
        id: generateRuleId(rules),
        trigger,
        response,
        matchType,
        caseSensitive,
        asEmbed,
        cooldown,
        channelId,
        enabled: true,
        createdBy: input.createdBy || null,
        createdAt: Date.now(),
    };

    rules.push(newRule);
    await saveAutoresponders(client, guildId, rules);
    return newRule;
}

function findRuleIndex(rules, target) {
    const query = String(target ?? '').trim();
    if (!query) return -1;

    const byId = rules.findIndex((rule) => String(rule.id) === query);
    if (byId !== -1) return byId;

    return rules.findIndex((rule) => rule.trigger.toLowerCase() === query.toLowerCase());
}

export async function removeAutoresponder(client, guildId, target) {
    const rules = await getAutoresponders(client, guildId);
    const index = findRuleIndex(rules, target);
    if (index === -1) {
        return null;
    }

    const [removed] = rules.splice(index, 1);
    await saveAutoresponders(client, guildId, rules);
    return removed;
}

export async function toggleAutoresponder(client, guildId, target) {
    const rules = await getAutoresponders(client, guildId);
    const index = findRuleIndex(rules, target);
    if (index === -1) {
        return null;
    }

    rules[index] = {
        ...rules[index],
        enabled: rules[index].enabled === false,
    };
    await saveAutoresponders(client, guildId, rules);
    return rules[index];
}

export async function editAutoresponder(client, guildId, target, updates = {}) {
    const rules = await getAutoresponders(client, guildId);
    const index = findRuleIndex(rules, target);
    if (index === -1) {
        return null;
    }

    const current = rules[index];
    const next = { ...current };

    if (updates.response !== undefined && updates.response !== null) {
        const response = String(updates.response).trim();
        if (!response || response.length > MAX_RESPONSE_LENGTH) {
            throw new Error(`oopsies! response must be between 1 and ${MAX_RESPONSE_LENGTH} characters!`);
        }
        next.response = response;
    }

    if (updates.matchType !== undefined && updates.matchType !== null) {
        next.matchType = normalizeMatchType(updates.matchType);
    }

    if (typeof updates.caseSensitive === 'boolean') {
        next.caseSensitive = updates.caseSensitive;
    }

    if (typeof updates.asEmbed === 'boolean') {
        next.asEmbed = updates.asEmbed;
    }

    if (updates.cooldown !== undefined && updates.cooldown !== null) {
        next.cooldown = Math.max(0, Math.min(3600, Number(updates.cooldown) || 0));
    }

    if (updates.clearChannel === true) {
        next.channelId = null;
    } else if (updates.channelId !== undefined && updates.channelId !== null) {
        next.channelId = updates.channelId;
    }

    next.updatedAt = Date.now();
    rules[index] = next;
    await saveAutoresponders(client, guildId, rules);
    return next;
}

export async function clearAutoresponders(client, guildId) {
    const rules = await getAutoresponders(client, guildId);
    const count = rules.length;
    await saveAutoresponders(client, guildId, []);
    return count;
}

export function doesMessageMatchRule(content, rule) {
    if (!content || !rule?.trigger) return false;

    const haystack = rule.caseSensitive ? content : content.toLowerCase();
    const needle = rule.caseSensitive ? rule.trigger : rule.trigger.toLowerCase();

    switch (rule.matchType) {
        case 'exact':
            return haystack.trim() === needle.trim();
        case 'starts_with':
            return haystack.startsWith(needle);
        case 'ends_with':
            return haystack.endsWith(needle);
        case 'wildcard': {
            const pattern = `^${escapeRegex(needle).replace(/\\\*/g, '.*')}$`;
            try {
                const regex = new RegExp(pattern, rule.caseSensitive ? 's' : 'is');
                return regex.test(haystack.trim());
            } catch {
                return false;
            }
        }
        case 'contains':
        default:
            return haystack.includes(needle);
    }
}

export async function handleAutoresponders(message, client) {
    try {
        if (!message?.guild || message.author?.bot || !message.content) {
            return false;
        }

        const rules = await getAutoresponders(client, message.guild.id);
        if (!rules.length) {
            return false;
        }

        const now = Date.now();
        const match = rules.find((rule) => {
            if (!rule || rule.enabled === false) return false;
            if (rule.channelId && rule.channelId !== message.channel.id) return false;
            if (!doesMessageMatchRule(message.content, rule)) return false;

            const cooldownSec = Number(rule.cooldown ?? 0);
            if (cooldownSec > 0) {
                const key = `${message.guild.id}:${rule.id}:${message.channel.id}`;
                const expiresAt = cooldownMap.get(key) || 0;
                if (now < expiresAt) return false;
            }
            return true;
        });

        if (!match) {
            return false;
        }

        const me = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
        const permissions = me ? message.channel.permissionsFor(me) : null;
        if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
            return false;
        }

        const cooldownSec = Number(match.cooldown ?? 0);
        if (cooldownSec > 0) {
            const key = `${message.guild.id}:${match.id}:${message.channel.id}`;
            cooldownMap.set(key, now + cooldownSec * 1000);
        }

        const formatted = formatAutoresponderText(match.response, message);

        if (match.asEmbed && permissions.has(PermissionFlagsBits.EmbedLinks)) {
            const embed = createEmbed({
                description: formatted,
                color: 'primary',
            });
            await message.channel.send({
                embeds: [embed],
                allowedMentions: { parse: ['users'] },
            }).catch((error) => {
                logger.debug(`Autoresponder embed send failed in guild ${message.guild.id}:`, error.message);
            });
        } else {
            await message.channel.send({
                content: formatted.slice(0, 2000),
                allowedMentions: { parse: ['users'] },
            }).catch((error) => {
                logger.debug(`Autoresponder send failed in guild ${message.guild.id}:`, error.message);
            });
        }

        return true;
    } catch (error) {
        logger.error('Error handling autoresponders:', error);
        return false;
    }
}
