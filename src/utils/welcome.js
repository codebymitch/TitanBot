// welcome.js

import { applyGreetPlaceholders } from './greetPlaceholders.js';

const DEFAULT_TEMPLATES = {
    welcome: 'Welcome {user} to {server}!',
    goodbye: '{user.tag} has left the server.'
};

export function truncateForEmbedField(value, maxLength = 1024) {
    const text = String(value ?? '').trim();
    if (!text) {
        return '—';
    }
    return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

/**
 * Replace placeholders in a welcome/goodbye/ban/booster message.
 *
 * All token handling (including safe removal of unknown placeholders) lives in
 * `greetPlaceholders.js` so the whole greet system shares one implementation.
 * `data` accepts: user, member, guild, channel, moderator, reason, ban, booster.
 */
export function formatWelcomeMessage(message, data) {
    if (typeof message !== 'string' || !message) return '';
    if (!data || typeof data !== 'object') return message;
    return applyGreetPlaceholders(message, data);
}

export function getDefaultWelcomeMessage() {
    return DEFAULT_TEMPLATES.welcome;
}

export function getDefaultGoodbyeMessage() {
    return DEFAULT_TEMPLATES.goodbye;
}
