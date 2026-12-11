// reactionRoleService.js

import { logger } from '../utils/logger.js';
import { createError, ErrorTypes } from '../utils/errorHandler.js';
import { getReactionRoleKey, getReactionRolesPrefix } from '../utils/database/keys.js';

const MAX_ROLES_PER_MESSAGE = 25;

const DANGEROUS_PERMISSIONS = [
    'Administrator',
    'ManageGuild',
    'ManageRoles',
    'ManageChannels',
    'ManageWebhooks',
    'BanMembers',
    'KickMembers',
    'MentionEveryone',
];

const DEFAULT_ROLE_EMOJIS = [
    '🎭', '🎟️', '🏷️', '🎨', '🎮', '🎵', '📚', '⚽', '🌟', '🔥',
    '🌈', '💎', '🛡️', '⚔️', '🧪', '🪄', '🌙', '☀️', '🍀', '🎯',
    '🚀', '🧩', '🦊', '🐼', '🐉',
];

const PANEL_MODES = new Set(['dropdown', 'button', 'reaction']);
const PANEL_SELECTION_MODES = new Set(['single', 'multiple']);

function emojiConfigKey(emoji) {
    const value = String(emoji ?? '').trim();
    const customEmoji = value.match(/^<a?:[^:>]+:(\d+)>$/) || value.match(/^[^:]+:(\d+)$/);
    return customEmoji ? `custom:${customEmoji[1]}` : `unicode:${value}`;
}

export function isValidReactionRoleEmoji(emoji) {
    const value = String(emoji ?? '').trim();
    if (/^<a?:[A-Za-z0-9_]{2,32}:\d{17,20}>$/.test(value) || /^[A-Za-z0-9_]{2,32}:\d{17,20}$/.test(value)) {
        return true;
    }

    if (!value || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value)) {
        return false;
    }
    const segments = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)];
    return segments.length === 1;
}

export function isValidReactionRoleImage(image) {
    return typeof image === 'string' && /^https?:\/\//i.test(image.trim());
}

export function normalizeReactionRolePanel(data = {}) {
    const sourceRoles = Array.isArray(data.roles)
        ? data.roles
        : (data.roles && typeof data.roles === 'object' ? Object.values(data.roles) : []);
    const roles = [...new Set(sourceRoles.filter((roleId) => typeof roleId === 'string'))];
    const roleSettings = { ...(data.roleSettings || {}) };

    if (!Array.isArray(data.roles) && data.roles && typeof data.roles === 'object') {
        for (const [emoji, roleId] of Object.entries(data.roles)) {
            if (!roleSettings[roleId]) roleSettings[roleId] = { emoji, label: '' };
        }
    }

    const usedEmojiKeys = new Set(
        Object.values(roleSettings)
            .map((setting) => setting?.emoji)
            .filter((emoji) => typeof emoji === 'string' && emoji.trim())
            .map(emojiConfigKey),
    );
    roles.forEach((roleId, index) => {
        const setting = roleSettings[roleId] || {};
        let emoji = typeof setting.emoji === 'string' ? setting.emoji.trim() : '';
        if (!emoji) {
            emoji = DEFAULT_ROLE_EMOJIS.find((candidate) => !usedEmojiKeys.has(emojiConfigKey(candidate)))
                || DEFAULT_ROLE_EMOJIS[index % DEFAULT_ROLE_EMOJIS.length];
        }
        usedEmojiKeys.add(emojiConfigKey(emoji));
        roleSettings[roleId] = {
            label: typeof setting.label === 'string' ? setting.label : '',
            emoji,
        };
    });

    return {
        ...data,
        roles,
        roleSettings,
        mode: PANEL_MODES.has(data.mode) ? data.mode : 'dropdown',
        selectionMode: PANEL_SELECTION_MODES.has(data.selectionMode) ? data.selectionMode : 'multiple',
        title: typeof data.title === 'string' ? data.title : '',
        description: typeof data.description === 'string' ? data.description : '',
        color: data.color ?? null,
        image: typeof data.image === 'string' && data.image.trim() ? data.image.trim() : null,
        authorName: typeof data.authorName === 'string' ? data.authorName.trim() : '',
        authorIconUrl: isValidReactionRoleImage(data.authorIconUrl) ? data.authorIconUrl.trim() : null,
        thumbnail: isValidReactionRoleImage(data.thumbnail) ? data.thumbnail.trim() : null,
        footerText: typeof data.footerText === 'string' ? data.footerText.trim() : '',
        footerIconUrl: isValidReactionRoleImage(data.footerIconUrl) ? data.footerIconUrl.trim() : null,
        showRoleList: data.showRoleList !== false,
    };
}

export function validateReactionRolePanelConfig(panelData) {
    const panel = normalizeReactionRolePanel(panelData);
    if (!panel.roles.length || panel.roles.length > MAX_ROLES_PER_MESSAGE) {
        throw createError(
            `Invalid reaction role count: ${panel.roles.length}`,
            ErrorTypes.VALIDATION,
            `A panel must contain between 1 and ${MAX_ROLES_PER_MESSAGE} roles.`,
            { roleCount: panel.roles.length, limit: MAX_ROLES_PER_MESSAGE },
        );
    }

    for (const roleId of panel.roles) {
        const emoji = panel.roleSettings[roleId]?.emoji;
        if (emoji && !isValidReactionRoleEmoji(emoji)) {
            throw createError(
                'Invalid reaction role emoji',
                ErrorTypes.VALIDATION,
                'Use one Unicode emoji or a valid custom emoji such as `<:name:emoji_id>`.',
                { roleId, emoji },
            );
        }
    }

    if (panel.mode === 'reaction') {
        const usedEmojis = new Set();
        for (const roleId of panel.roles) {
            const emoji = panel.roleSettings[roleId]?.emoji?.trim();
            if (!emoji) {
                throw createError(
                    'Reaction panel role is missing an emoji',
                    ErrorTypes.VALIDATION,
                    'Every role in reaction mode must have an emoji. Set one in the dashboard.',
                    { roleId },
                );
            }
            const key = emoji.replace(/^<a?:[^:>]+:(\d+)>$/, 'custom:$1').replace(/^([^:]+):(\d+)$/, 'custom:$2');
            if (usedEmojis.has(key)) {
                throw createError(
                    'Duplicate reaction emoji',
                    ErrorTypes.VALIDATION,
                    'Each role in reaction mode must use a different emoji.',
                    { roleId, emoji },
                );
            }
            usedEmojis.add(key);
        }
    }
    return panel;
}

function validateGuildId(guildId) {
    if (!guildId || typeof guildId !== 'string' || !/^\d{17,19}$/.test(guildId)) {
        throw createError(
            `Invalid guild ID: ${guildId}`,
            ErrorTypes.VALIDATION,
            'Invalid server ID provided.',
            { guildId }
        );
    }
}

function validateMessageId(messageId) {
    if (!messageId || typeof messageId !== 'string' || !/^\d{17,19}$/.test(messageId)) {
        throw createError(
            `Invalid message ID: ${messageId}`,
            ErrorTypes.VALIDATION,
            'Invalid message ID provided.',
            { messageId }
        );
    }
}

function validateRoleId(roleId) {
    if (!roleId || typeof roleId !== 'string' || !/^\d{17,19}$/.test(roleId)) {
        throw createError(
            `Invalid role ID: ${roleId}`,
            ErrorTypes.VALIDATION,
            'Invalid role ID provided.',
            { roleId }
        );
    }
}

export function hasDangerousPermissions(role) {
    if (!role || !role.permissions) return false;
    
    for (const permission of DANGEROUS_PERMISSIONS) {
        if (role.permissions.has(permission)) {
            return true;
        }
    }
    return false;
}

async function validateRoleSafety(client, guildId, roleId) {
    const guild = client.guilds?.cache?.get(guildId) || await client.guilds?.fetch?.(guildId).catch(() => null);
    if (!guild) {
        throw createError(
            `Guild not found for role validation: ${guildId}`,
            ErrorTypes.VALIDATION,
            'Server not found while validating reaction roles.',
            { guildId, roleId }
        );
    }

    const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
    if (!role) {
        throw createError(
            `Role not found: ${roleId}`,
            ErrorTypes.VALIDATION,
            'One or more selected roles no longer exist.',
            { guildId, roleId }
        );
    }

    if (role.managed || role.id === guild.id) {
        throw createError(
            `Role cannot be self-assigned: ${roleId}`,
            ErrorTypes.PERMISSION,
            'Managed roles and @everyone cannot be assigned through reaction roles.',
            { guildId, roleId, roleName: role.name },
        );
    }

    if (hasDangerousPermissions(role)) {
        throw createError(
            `Dangerous role permission detected: ${roleId}`,
            ErrorTypes.PERMISSION,
            'For security reasons, high-privilege roles cannot be assigned through reaction roles.',
            { guildId, roleId, roleName: role.name, dangerousPermissions: DANGEROUS_PERMISSIONS }
        );
    }

    const botHighestRole = guild.members.me?.roles?.highest;
    if (!botHighestRole || role.position >= botHighestRole.position) {
        throw createError(
            `Role above bot hierarchy: ${roleId}`,
            ErrorTypes.PERMISSION,
            'I cannot assign this role because it is equal to or above my highest role.',
            { guildId, roleId, rolePosition: role.position, botRolePosition: botHighestRole?.position }
        );
    }
}

export async function getReactionRoleMessage(client, guildId, messageId) {
    try {
        validateGuildId(guildId);
        validateMessageId(messageId);
        
        const key = getReactionRoleKey(guildId, messageId);
        const data = await client.db.get(key);
        return data || null;
    } catch (error) {
        if (error.name === 'TitanBotError') {
            throw error;
        }
        logger.error(`Error getting reaction role message ${messageId} in guild ${guildId}:`, error);
        throw createError(
            `Database error retrieving reaction role message`,
            ErrorTypes.DATABASE,
            'Failed to retrieve reaction role data. Please try again.',
            { guildId, messageId, originalError: error.message }
        );
    }
}

export async function createReactionRoleMessage(client, guildId, channelId, messageId, roleIds, config = {}) {
    try {
        validateGuildId(guildId);
        validateMessageId(messageId);
        
        if (!channelId || typeof channelId !== 'string' || !/^\d{17,19}$/.test(channelId)) {
            throw createError(
                `Invalid channel ID: ${channelId}`,
                ErrorTypes.VALIDATION,
                'Invalid channel ID provided.',
                { channelId }
            );
        }
        
        if (!Array.isArray(roleIds) || roleIds.length === 0) {
            throw createError(
                'No roles provided',
                ErrorTypes.VALIDATION,
                'You must provide at least one role.',
                { roleIds }
            );
        }
        
        if (roleIds.length > MAX_ROLES_PER_MESSAGE) {
            throw createError(
                `Too many roles: ${roleIds.length}`,
                ErrorTypes.VALIDATION,
                `You can only add up to ${MAX_ROLES_PER_MESSAGE} roles per reaction role message.`,
                { roleIds, limit: MAX_ROLES_PER_MESSAGE }
            );
        }
        if (new Set(roleIds).size !== roleIds.length) {
            throw createError(
                'Duplicate roles in panel',
                ErrorTypes.VALIDATION,
                'Each role can only be added once to a panel.',
                { roleIds },
            );
        }

        for (const roleId of roleIds) {
            validateRoleId(roleId);
            await validateRoleSafety(client, guildId, roleId);
        }
        
        const reactionRoleData = validateReactionRolePanelConfig({
            ...config,
            guildId,
            channelId,
            messageId,
            roles: roleIds,
            createdAt: config.createdAt || new Date().toISOString(),
        });

        const key = getReactionRoleKey(guildId, messageId);
        await client.db.set(key, reactionRoleData);
        
        logger.info(`Created reaction role message ${messageId} in guild ${guildId} with ${roleIds.length} roles`);
        return reactionRoleData;
    } catch (error) {
        if (error.name === 'TitanBotError') {
            throw error;
        }
        logger.error(`Error creating reaction role message in guild ${guildId}:`, error);
        throw createError(
            `Database error creating reaction role message`,
            ErrorTypes.DATABASE,
            'Failed to save reaction role data. Please try again.',
            { guildId, messageId, originalError: error.message }
        );
    }
}

export async function addReactionRole(client, guildId, messageId, emoji, roleId) {
    try {
        validateGuildId(guildId);
        validateMessageId(messageId);
        validateRoleId(roleId);
        await validateRoleSafety(client, guildId, roleId);
        
        const key = getReactionRoleKey(guildId, messageId);
        const data = normalizeReactionRolePanel(await getReactionRoleMessage(client, guildId, messageId) || {
            messageId,
            guildId,
            channelId: '',
            roles: [],
        });

        if (!data.roles.includes(roleId)) data.roles.push(roleId);
        data.roleSettings[roleId] = { ...data.roleSettings[roleId], emoji: String(emoji), label: data.roleSettings[roleId]?.label || '' };
        data.mode = 'reaction';
        validateReactionRolePanelConfig(data);
        
        await client.db.set(key, data);
        logger.info(`Added reaction role for emoji ${emoji} to message ${messageId} in guild ${guildId}`);
        return true;
    } catch (error) {
        if (error.name === 'TitanBotError') {
            throw error;
        }
        logger.error(`Error adding reaction role in guild ${guildId}:`, error);
        throw createError(
            `Database error adding reaction role`,
            ErrorTypes.DATABASE,
            'Failed to add reaction role. Please try again.',
            { guildId, messageId, originalError: error.message }
        );
    }
}

export async function deleteReactionRoleMessage(client, guildId, messageId) {
    try {
        validateGuildId(guildId);
        validateMessageId(messageId);
        
        const key = getReactionRoleKey(guildId, messageId);
        const data = await getReactionRoleMessage(client, guildId, messageId);
        
        if (!data) {
            
            logger.debug(`Reaction role message ${messageId} does not exist in guild ${guildId}, nothing to delete`);
            return true;
        }
        
        await client.db.delete(key);
        logger.info(`Deleted reaction role message ${messageId} in guild ${guildId}`);
        return true;
    } catch (error) {
        if (error.name === 'TitanBotError') {
            throw error;
        }
        logger.error(`Error deleting reaction role message in guild ${guildId}:`, error);
        throw createError(
            `Database error deleting reaction role message`,
            ErrorTypes.DATABASE,
            'Failed to delete reaction role message. Please try again.',
            { guildId, messageId, originalError: error.message }
        );
    }
}

export async function removeReactionRole(client, guildId, messageId, emoji) {
    try {
        validateGuildId(guildId);
        validateMessageId(messageId);
        
        const key = getReactionRoleKey(guildId, messageId);
        const data = await getReactionRoleMessage(client, guildId, messageId);
        
        if (!data) {
            return false;
        }

        const panel = normalizeReactionRolePanel(data);
        const roleId = panel.roles.find((id) => panel.roleSettings[id]?.emoji === emoji);
        if (!roleId) return false;
        panel.roles = panel.roles.filter((id) => id !== roleId);
        delete panel.roleSettings[roleId];

        if (panel.roles.length === 0) {
            await client.db.delete(key);
            logger.info(`Removed last reaction role from message ${messageId}, deleted message data`);
        } else {
            await client.db.set(key, panel);
            logger.info(`Removed reaction role for emoji ${emoji} from message ${messageId}`);
        }
        
        return true;
    } catch (error) {
        if (error.name === 'TitanBotError') {
            throw error;
        }
        logger.error(`Error removing reaction role in guild ${guildId}:`, error);
        throw createError(
            `Database error removing reaction role`,
            ErrorTypes.DATABASE,
            'Failed to remove reaction role. Please try again.',
            { guildId, messageId, originalError: error.message }
        );
    }
}

export async function getAllReactionRoleMessages(client, guildId) {
    try {
        validateGuildId(guildId);
        
        const prefix = getReactionRolesPrefix(guildId);
        
        let keys;
        try {
            keys = await client.db.list(prefix);
            
            if (keys && typeof keys === 'object') {
                if (Array.isArray(keys)) {
                    
                } else if (keys.value && Array.isArray(keys.value)) {
                    keys = keys.value;
                } else {
                    const allKeys = await client.db.list();
                    
                    if (Array.isArray(allKeys)) {
                        keys = allKeys.filter(key => key.startsWith(prefix));
                    } else if (allKeys.value && Array.isArray(allKeys.value)) {
                        keys = allKeys.value.filter(key => key.startsWith(prefix));
                    } else {
                        return [];
                    }
                }
            } else {
                return [];
            }
        } catch (listError) {
            logger.error(`Error listing reaction role keys for guild ${guildId}:`, listError);
            throw createError(
                'Database error listing reaction roles',
                ErrorTypes.DATABASE,
                'Failed to retrieve reaction role list. Please try again.',
                { guildId, originalError: listError.message }
            );
        }
        
        if (!keys || keys.length === 0) {
            return [];
        }

        const messages = [];
        
        for (const key of keys) {
            try {
                const data = await client.db.get(key);
                
                if (data) {
                    let actualData;
                    if (data && data.ok && data.value) {
                        actualData = data.value;
                    } else if (data && data.value) {
                        actualData = data.value;
                    } else {
                        actualData = data;
                    }
                    
                    if (actualData && actualData.messageId && actualData.channelId) {
                        messages.push(actualData);
                    } else if (actualData) {
                        logger.warn(`Skipping malformed reaction role data for guild ${guildId}:`, actualData);
                    }
                }
            } catch (dataError) {
                logger.warn(`Error getting data for reaction role key ${key}:`, dataError);
                
            }
        }

        return messages;
    } catch (error) {
        if (error.name === 'TitanBotError') {
            throw error;
        }
        logger.error(`Error getting all reaction role messages for guild ${guildId}:`, error);
        throw createError(
            'Database error retrieving reaction roles',
            ErrorTypes.DATABASE,
            'Failed to retrieve reaction role messages. Please try again.',
            { guildId, originalError: error.message }
        );
    }
}

export async function setReactionRoleChannel(client, guildId, messageId, channelId) {
    try {
        validateGuildId(guildId);
        validateMessageId(messageId);
        
        if (!channelId || typeof channelId !== 'string' || !/^\d{17,19}$/.test(channelId)) {
            throw createError(
                `Invalid channel ID: ${channelId}`,
                ErrorTypes.VALIDATION,
                'Invalid channel ID provided.',
                { channelId }
            );
        }
        
        const key = getReactionRoleKey(guildId, messageId);
        const data = await getReactionRoleMessage(client, guildId, messageId) || {
            messageId,
            guildId,
            channelId: '',
            roles: []
        };

        data.channelId = channelId;
        await client.db.set(key, data);
        logger.info(`Set channel ${channelId} for reaction role message ${messageId}`);
        return true;
    } catch (error) {
        if (error.name === 'TitanBotError') {
            throw error;
        }
        logger.error(`Error setting channel for reaction role message ${messageId}:`, error);
        throw createError(
            `Database error setting reaction role channel`,
            ErrorTypes.DATABASE,
            'Failed to update reaction role channel. Please try again.',
            { guildId, messageId, channelId, originalError: error.message }
        );
    }
}

export async function reconcileReactionRoleMessages(client, guildId = null) {
    const summary = {
        scannedGuilds: 0,
        scannedMessages: 0,
        removedMessages: 0,
        errors: 0
    };

    try {
        const targetGuildIds = guildId
            ? [guildId]
            : Array.from(client.guilds.cache.keys());

        for (const targetGuildId of targetGuildIds) {
            summary.scannedGuilds += 1;

            let reactionRoleMessages = [];
            try {
                reactionRoleMessages = await getAllReactionRoleMessages(client, targetGuildId);
            } catch (error) {
                summary.errors += 1;
                logger.warn(`Failed to fetch reaction role messages for reconciliation in guild ${targetGuildId}:`, error);
                continue;
            }

            if (!reactionRoleMessages.length) {
                continue;
            }

            const guild = client.guilds.cache.get(targetGuildId) || await client.guilds.fetch(targetGuildId).catch(() => null);
            if (!guild) {
                for (const reactionRoleMessage of reactionRoleMessages) {
                    summary.scannedMessages += 1;
                    await client.db.delete(getReactionRoleKey(targetGuildId, reactionRoleMessage.messageId));
                    summary.removedMessages += 1;
                }
                logger.info(`Removed ${reactionRoleMessages.length} stale reaction role message(s) for unavailable guild ${targetGuildId}`);
                continue;
            }

            for (const reactionRoleMessage of reactionRoleMessages) {
                summary.scannedMessages += 1;

                try {
                    const channel = guild.channels.cache.get(reactionRoleMessage.channelId)
                        || await guild.channels.fetch(reactionRoleMessage.channelId).catch(() => null);

                    if (!channel || !channel.isTextBased?.()) {
                        await client.db.delete(getReactionRoleKey(targetGuildId, reactionRoleMessage.messageId));
                        summary.removedMessages += 1;
                        continue;
                    }

                    const message = await channel.messages.fetch(reactionRoleMessage.messageId).catch(() => null);
                    if (!message) {
                        await client.db.delete(getReactionRoleKey(targetGuildId, reactionRoleMessage.messageId));
                        summary.removedMessages += 1;
                    }
                } catch (messageCheckError) {
                    summary.errors += 1;
                    logger.warn(
                        `Failed to validate reaction role message ${reactionRoleMessage.messageId} during reconciliation:`,
                        messageCheckError
                    );
                }
            }
        }

        logger.info(
            `Reaction role reconciliation complete: scanned ${summary.scannedMessages} message(s) across ${summary.scannedGuilds} guild(s), removed ${summary.removedMessages}, errors ${summary.errors}`
        );

        return summary;
    } catch (error) {
        logger.error('Unexpected error during reaction role reconciliation:', error);
        summary.errors += 1;
        return summary;
    }
}
