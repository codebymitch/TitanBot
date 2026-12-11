import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import { formatWelcomeMessage } from './welcome.js';

// Shared embed defaults: every greet type shows the member avatar as thumbnail,
// a "Powered by Manay" footer, and a timestamp that the user can turn off.
const DEFAULT_EMBED_FOOTER = { text: 'Powered by Manay' };
const DEFAULT_EMBED_THUMBNAIL = '{user.avatar}';
const DEFAULT_EMBED_TIMESTAMP = true;

const DEFAULTS = {
    welcome: {
        enabled: true,
        type: 'embed',
        ping: true,
        channelId: null,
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
        enabled: true,
        type: 'embed',
        ping: true,
        channelId: null,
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
        enabled: true,
        type: 'embed',
        ping: true,
        // `channelId` is the private log channel, `publicChannelId` the public one.
        channelId: null,
        publicChannelId: null,
        showModerator: true,
        showReason: true,
        showMemberId: true,
        showDate: true,
        showGuild: true,
        message: '{user.mention} was banned by {moderator}. Reason: {reason}',
        embed: {
            color: '#ED4245',
            description: '{user.mention} was banned by {moderator}.',
            thumbnailUrl: DEFAULT_EMBED_THUMBNAIL,
            footer: { ...DEFAULT_EMBED_FOOTER },
            timestamp: DEFAULT_EMBED_TIMESTAMP,
        },
    },
    booster: {
        enabled: true,
        type: 'embed',
        ping: true,
        channelId: null,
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

// Uploaded images are stored as base64 (`{ name, data }`) so they outlive Discord's
// short-lived interaction attachment URLs. Each slot maps to one embed image field.
const ASSET_SLOTS = ['imageAsset', 'thumbnailAsset', 'authorIconAsset', 'footerIconAsset'];
const EPHEMERAL_ATTACHMENT_RE = /\/ephemeral-attachments\//i;

function assetAttachmentUrl(asset) {
    return typeof asset?.data === 'string' && asset.data
        ? `attachment://${asset.name || 'image.png'}`
        : null;
}

// Collect the stored images as attachments so `attachment://` references resolve.
function collectAssetFiles(source = {}) {
    const files = [];
    for (const slot of ASSET_SLOTS) {
        const asset = source?.[slot];
        if (typeof asset?.data === 'string' && asset.data) {
            files.push(
                new AttachmentBuilder(Buffer.from(asset.data, 'base64'), {
                    name: asset.name || 'image.png',
                }),
            );
        }
    }
    return files;
}

// A link that was saved before this fix may point at an expired upload. Drop it.
function sanitizeImageUrl(value) {
    if (typeof value !== 'string' || !value) return null;
    return EPHEMERAL_ATTACHMENT_RE.test(value) ? null : value;
}

function sanitizeGreetFeature(feature) {
    const embed = feature?.embed;
    if (!embed) return feature;
    embed.imageUrl = sanitizeImageUrl(embed.imageUrl);
    embed.thumbnailUrl = sanitizeImageUrl(embed.thumbnailUrl);
    if (embed.author) embed.author = { ...embed.author, iconUrl: sanitizeImageUrl(embed.author.iconUrl) };
    if (embed.footer) embed.footer = { ...embed.footer, iconUrl: sanitizeImageUrl(embed.footer.iconUrl) };
    return feature;
}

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
    return sanitizeGreetFeature(resolveGreetFeature(config, kind));
}

function resolveGreetFeature(config, kind) {
    const stored = config?.greetMessages?.[kind];
    if (stored && typeof stored === 'object') {
        return {
            ...createDefaultGreetFeature(kind),
            ...stored,
            ping: stored.ping === undefined ? true : Boolean(stored.ping),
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
            channelId: config?.channelId || null,
            message: config?.welcomeMessage || DEFAULTS.welcome.message,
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
            channelId: config?.goodbyeChannelId || null,
            message: config?.leaveMessage || DEFAULTS.goodbye.message,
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
        const authorIconAsset = assetAttachmentUrl(source.authorIconAsset);
        if (authorIconAsset) {
            author.icon_url = authorIconAsset;
        } else {
            const authorIcon = formatGreetText(source.author?.iconUrl || '', data);
            if (authorIcon) {
                try {
                    const url = new URL(authorIcon);
                    if (['http:', 'https:'].includes(url.protocol)) author.icon_url = url.toString();
                } catch {
                    // Invalid URLs are omitted from the outgoing embed.
                }
            }
        }
        embed.data.author = author;
    }

    const thumbnailAsset = assetAttachmentUrl(source.thumbnailAsset);
    if (thumbnailAsset) {
        embed.data.thumbnail = { url: thumbnailAsset };
    } else if (source.thumbnailUrl) {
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
    const imageAsset = assetAttachmentUrl(source.imageAsset);
    if (imageAsset) {
        embed.data.image = { url: imageAsset };
    } else if (source.imageUrl) {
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
        const footerIconAsset = assetAttachmentUrl(source.footerIconAsset);
        if (footerIconAsset) {
            footer.icon_url = footerIconAsset;
        } else if (source.footer?.iconUrl) {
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
        const payload = {
            embeds: [buildGreetEmbed(feature, data)],
            allowedMentions,
        };
        const files = collectAssetFiles(feature?.embed || {});
        if (files.length) payload.files = files;
        return payload;
    }
    return {
        content: formatGreetText(feature.message || '', data).slice(0, 2000),
        allowedMentions,
    };
}

// Drop stored images when the bot lacks "Attach Files", so the rest of the greet
// (text and embed) can still be sent instead of failing the whole message.
export function stripAssetAttachments(payload) {
    if (!payload?.files?.length) return payload;
    const stripped = { ...payload };
    delete stripped.files;
    stripped.embeds = (payload.embeds || []).map(embed => {
        const json = typeof embed.toJSON === 'function' ? embed.toJSON() : { ...embed };
        for (const section of ['image', 'thumbnail']) {
            if (json?.[section]?.url?.startsWith('attachment://')) delete json[section];
        }
        if (json?.author?.icon_url?.startsWith('attachment://')) delete json.author.icon_url;
        if (json?.footer?.icon_url?.startsWith('attachment://')) delete json.footer.icon_url;
        return json;
    });
    return stripped;
}
