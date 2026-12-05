import { EmbedBuilder } from 'discord.js';
import { formatWelcomeMessage } from './welcome.js';

// Shared embed defaults: every greet type shows the member avatar as thumbnail,
// a "Powered by Manay" footer, and a timestamp that the user can turn off.
const DEFAULT_EMBED_FOOTER = { text: 'Powered by Manay' };
const DEFAULT_EMBED_THUMBNAIL = '{user.avatar}';
const DEFAULT_EMBED_TIMESTAMP = true;

const DEFAULTS = {
    welcome: {
        enabled: false,
        type: 'text',
        message: 'Welcome {user.mention} to {server.name}!',
        embed: {
            color: '#5865F2',
            description: 'Welcome {user.mention} to {server.name}!',
            thumbnailUrl: DEFAULT_EMBED_THUMBNAIL,
            footer: { ...DEFAULT_EMBED_FOOTER },
            timestamp: DEFAULT_EMBED_TIMESTAMP,
        },
    },
    goodbye: {
        enabled: false,
        type: 'text',
        message: '{user} has left {server.name}.',
        embed: {
            color: '#5865F2',
            description: '{user} has left {server.name}.',
            thumbnailUrl: DEFAULT_EMBED_THUMBNAIL,
            footer: { ...DEFAULT_EMBED_FOOTER },
            timestamp: DEFAULT_EMBED_TIMESTAMP,
        },
    },
    ban: {
        enabled: false,
        type: 'text',
        message: '{user.mention} was banned by {moderator}. Reason: {reason}',
        embed: {
            color: '#ED4245',
            description: '{user.mention} was banned by {moderator}.',
            fields: [{ name: 'Reason', value: '{reason}', inline: false }],
            thumbnailUrl: DEFAULT_EMBED_THUMBNAIL,
            footer: { ...DEFAULT_EMBED_FOOTER },
            timestamp: DEFAULT_EMBED_TIMESTAMP,
        },
    },
    booster: {
        enabled: false,
        type: 'text',
        message: 'Thank you {user.mention} for boosting {server.name}!',
        embed: {
            color: '#EB459E',
            description: 'Thank you {user.mention} for boosting {server.name}!',
            thumbnailUrl: DEFAULT_EMBED_THUMBNAIL,
            footer: { ...DEFAULT_EMBED_FOOTER },
            timestamp: DEFAULT_EMBED_TIMESTAMP,
        },
    },
};

// Old auto-added fields ("User" and "Member Count") are stripped from saved configs.
const LEGACY_AUTO_FIELDS = new Set(['user', 'member count']);
function stripLegacyFields(fields) {
    return (Array.isArray(fields) ? fields : []).filter(
        field => !LEGACY_AUTO_FIELDS.has(String(field?.name || '').trim().toLowerCase()),
    );
}

export function createDefaultGreetFeature(kind) {
    const fallback = DEFAULTS[kind];
    return fallback ? structuredClone(fallback) : structuredClone(DEFAULTS.welcome);
}

export function getGreetFeature(config, kind) {
    const stored = config?.greetMessages?.[kind];
    if (stored && typeof stored === 'object') {
        return {
            ...createDefaultGreetFeature(kind),
            ...stored,
            ping: Boolean(stored.ping),
            embed: {
                ...createDefaultGreetFeature(kind).embed,
                ...(stored.embed || {}),
                fields: kind === 'ban' ? (Array.isArray(stored.embed?.fields) ? stored.embed.fields : []) : stripLegacyFields(stored.embed?.fields),
            },
        };
    }

    if (kind === 'welcome') {
        const legacyEmbed = config?.welcomeEmbed || {};
        return {
            ...createDefaultGreetFeature(kind),
            enabled: Boolean(config?.enabled),
            ping: Boolean(config?.welcomePing),
            channelId: config?.channelId || null,
            message: config?.welcomeMessage || DEFAULTS.welcome.message,
            type: 'text',
            embed: {
                ...createDefaultGreetFeature(kind).embed,
                ...legacyEmbed,
                footer:
                    typeof legacyEmbed.footer === 'string'
                        ? { text: legacyEmbed.footer }
                        : legacyEmbed.footer?.text
                          ? legacyEmbed.footer
                          : { ...DEFAULT_EMBED_FOOTER },
                thumbnailUrl:
                    typeof legacyEmbed.thumbnail === 'string'
                        ? legacyEmbed.thumbnail
                        : legacyEmbed.thumbnail?.url || DEFAULT_EMBED_THUMBNAIL,
                imageUrl:
                    config?.welcomeImage ||
                    (typeof legacyEmbed.image === 'string'
                        ? legacyEmbed.image
                        : legacyEmbed.image?.url) ||
                    null,
                timestamp: legacyEmbed.timestamp === undefined ? DEFAULT_EMBED_TIMESTAMP : Boolean(legacyEmbed.timestamp),
            },
        };
    }
    if (kind === 'goodbye') {
        const legacyEmbed = config?.leaveEmbed || {};
        return {
            ...createDefaultGreetFeature(kind),
            enabled: Boolean(config?.goodbyeEnabled),
            ping: Boolean(config?.goodbyePing),
            channelId: config?.goodbyeChannelId || null,
            message: config?.leaveMessage || DEFAULTS.goodbye.message,
            type: 'embed',
            embed: {
                ...createDefaultGreetFeature(kind).embed,
                ...legacyEmbed,
                footer:
                    typeof legacyEmbed.footer === 'string'
                        ? { text: legacyEmbed.footer }
                        : legacyEmbed.footer?.text
                          ? legacyEmbed.footer
                          : { ...DEFAULT_EMBED_FOOTER },
                thumbnailUrl:
                    typeof legacyEmbed.thumbnail === 'string'
                        ? legacyEmbed.thumbnail
                        : legacyEmbed.thumbnail?.url || DEFAULT_EMBED_THUMBNAIL,
                imageUrl:
                    typeof legacyEmbed.image === 'string'
                        ? legacyEmbed.image
                        : legacyEmbed.image?.url || null,
                fields: stripLegacyFields(legacyEmbed.fields),
                timestamp: legacyEmbed.timestamp === undefined ? DEFAULT_EMBED_TIMESTAMP : Boolean(legacyEmbed.timestamp),
            },
        };
    }
    return createDefaultGreetFeature(kind);
}

export function formatGreetText(text, data) {
    return formatWelcomeMessage(text, data);
}

export function buildGreetEmbed(feature, data) {
    const source = feature?.embed || {};
    const embed = new EmbedBuilder();
    const color = source.color || '#5865F2';
    const parsedColor =
        typeof color === 'number'
            ? color
            : /^#?[0-9a-f]{6}$/i.test(String(color))
              ? Number.parseInt(String(color).replace(/^#/, ''), 16)
              : NaN;
    embed.data.color =
        Number.isInteger(parsedColor) && parsedColor >= 0 && parsedColor <= 0xffffff
            ? parsedColor
            : 0x5865f2;

    const title = formatGreetText(source.title || '', data);
    const description = formatGreetText(source.description || '', data);
    if (title) embed.data.title = title.slice(0, 256);
    if (description) embed.data.description = description.slice(0, 4096);
    if (source.titleUrl) {
        const titleUrl = formatGreetText(source.titleUrl, data);
        try {
            const parsed = new URL(titleUrl);
            if (['http:', 'https:'].includes(parsed.protocol)) embed.data.url = parsed.toString();
        } catch {
            // Invalid URLs are omitted from the outgoing embed.
        }
    }

    const authorName = formatGreetText(source.author?.name || '', data);
    if (authorName) {
        const author = { name: authorName.slice(0, 256) };
        if (source.author?.url) {
            try {
                const url = new URL(formatGreetText(source.author.url, data));
                if (['http:', 'https:'].includes(url.protocol)) author.url = url.toString();
            } catch {
                // Invalid URLs are omitted from the outgoing embed.
            }
        }
        const authorIcon = formatGreetText(source.author?.iconUrl || '', data);
        if (authorIcon) {
            try {
                const url = new URL(authorIcon);
                if (['http:', 'https:'].includes(url.protocol)) author.icon_url = url.toString();
            } catch {
                // Invalid URLs are omitted from the outgoing embed.
            }
        }
        embed.data.author = author;
    }

    if (source.thumbnailUrl) {
        const thumbnailUrl = formatGreetText(source.thumbnailUrl, data);
        try {
            const parsed = new URL(thumbnailUrl);
            if (['http:', 'https:'].includes(parsed.protocol)) {
                embed.data.thumbnail = { url: parsed.toString() };
            }
        } catch {
            // Invalid URLs are omitted from the outgoing embed.
        }
    }
    if (source.imageUrl) {
        const imageUrl = formatGreetText(source.imageUrl, data);
        try {
            const parsed = new URL(imageUrl);
            if (['http:', 'https:'].includes(parsed.protocol)) {
                embed.data.image = { url: parsed.toString() };
            }
        } catch {
            // Invalid URLs are omitted from the outgoing embed.
        }
    }

    const footerText = formatGreetText(source.footer?.text || '', data);
    if (footerText) {
        const footer = { text: footerText.slice(0, 2048) };
        if (source.footer?.iconUrl) {
            try {
                const url = new URL(formatGreetText(source.footer.iconUrl, data));
                if (['http:', 'https:'].includes(url.protocol)) footer.icon_url = url.toString();
            } catch {
                // Invalid URLs are omitted from the outgoing embed.
            }
        }
        embed.data.footer = footer;
    }

    const fields = (Array.isArray(source.fields) ? source.fields : [])
        .slice(0, 25)
        .map(field => ({
            name: formatGreetText(field.name || 'Field', data).slice(0, 256) || 'Field',
            value: formatGreetText(field.value || '\u200b', data).slice(0, 1024) || '\u200b',
            inline: Boolean(field.inline),
        }));
    if (fields.length) embed.data.fields = fields;
    if (source.timestamp) embed.data.timestamp = new Date().toISOString();
    return embed;
}

export function renderGreetPayload(feature, data, userId) {
    const allowedMentions = userId
        ? { users: [userId], parse: [] }
        : { parse: [] };
    if (feature.type === 'embed') {
        return {
            embeds: [buildGreetEmbed(feature, data)],
            allowedMentions,
        };
    }
    return {
        content: formatGreetText(feature.message || '', data).slice(0, 2000),
        allowedMentions,
    };
}
