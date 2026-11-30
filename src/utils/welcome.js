// welcome.js

import { logger } from './logger.js';

const DEFAULT_TEMPLATES = {
    welcome: 'Welcome {user} to {server}!',
    goodbye: '{user.tag} has left the server.',
};

function replaceAll(message, token, value) {
    if (value === undefined || value === null) {
        return message;
    }
    return message.split(token).join(String(value));
}

export function truncateForEmbedField(value, maxLength = 1024) {
    const text = String(value ?? '').trim();
    if (!text) {
        return '—';
    }
    return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

export function formatWelcomeMessage(message, data) {
    if (typeof message !== 'string' || !message) {
        return '';
    }
    if (!data || typeof data !== 'object') {
        return message;
    }

    const user = data?.user;
    const guild = data?.guild;
    const member = data?.member;

    if (!user || typeof user !== 'object') {
        logger.warn('Invalid user object passed to formatWelcomeMessage');
    }
    if (!guild || typeof guild !== 'object') {
        logger.warn('Invalid guild object passed to formatWelcomeMessage');
    }

    const userMention = typeof user?.toString === 'function' ? user.toString() : 'User';
    const memberCount = guild?.memberCount !== undefined && guild?.memberCount !== null
        ? String(guild.memberCount)
        : '0';
    const displayName = member?.displayName || user?.globalName || user?.username || 'User';

    const tokens = {
        '{user}': userMention,
        '{user.mention}': userMention,
        '{user.tag}': user?.tag || 'Unknown#0000',
        '{user.username}': user?.username || 'Unknown',
        '{username}': user?.username || 'Unknown',
        '{user.displayName}': displayName,
        '{displayName}': displayName,
        '{user.discriminator}': user?.discriminator || '0000',
        '{user.id}': user?.id || 'unknown',
        '{server}': guild?.name || 'Server',
        '{server.name}': guild?.name || 'Server',
        '{guild.name}': guild?.name || 'Server',
        '{guild.id}': guild?.id || 'unknown',
        '{guild.memberCount}': memberCount,
        '{memberCount}': memberCount,
        '{membercount}': memberCount,
    };

    let result = message;
    for (const [token, value] of Object.entries(tokens)) {
        if (value === undefined || value === null) continue;
        result = replaceAll(result, token, String(value));
    }

    return result;
}

export function formatGoodbyeMessage(message, data) {
    return formatWelcomeMessage(message || DEFAULT_TEMPLATES.goodbye, data);
}

export function getDefaultWelcomeMessage() {
    return DEFAULT_TEMPLATES.welcome;
}

export function getDefaultGoodbyeMessage() {
    return DEFAULT_TEMPLATES.goodbye;
}
