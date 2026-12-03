import { EmbedBuilder } from 'discord.js';

export const GREET_FEATURES = {
    welcome: { label: 'Welcome', legacyChannel: 'channelId', legacyEnabled: 'enabled', legacyMessage: 'welcomeMessage', legacyEmbed: 'welcomeEmbed' },
    goodbye: { label: 'Goodbye', legacyChannel: 'goodbyeChannelId', legacyEnabled: 'goodbyeEnabled', legacyMessage: 'leaveMessage', legacyEmbed: 'leaveEmbed' },
    ban: { label: 'Ban', legacyChannel: 'banChannelId', legacyEnabled: 'banEnabled', legacyMessage: 'banMessage', legacyEmbed: 'banEmbed' },
};

export function createDefaultGreetFeature(config, feature) {
    const meta = GREET_FEATURES[feature];
    const legacyEmbed = config?.[meta.legacyEmbed] || {};
    const description = config?.[meta.legacyMessage] || legacyEmbed.description || defaultDescription(feature);
    return {
        enabled: feature === 'ban' ? false : Boolean(config?.[meta.legacyEnabled]),
        channelId: config?.[meta.legacyChannel] || null,
        type: feature === 'goodbye' && config?.goodbyeEnabled ? 'embed' : 'text',
        ping: feature === 'welcome' ? Boolean(config?.welcomePing) : Boolean(config?.goodbyePing),
        text: description,
        embed: {
            color: normalizeColor(legacyEmbed.color, feature === 'goodbye' ? 0xe74c3c : 0x5865f2),
            author: { name: '', icon: '' },
            title: legacyEmbed.title || '',
            titleUrl: '',
            description,
            thumbnail: '',
            image: typeof legacyEmbed.image === 'string' ? legacyEmbed.image : legacyEmbed.image?.url || config?.welcomeImage || '',
            footer: typeof legacyEmbed.footer === 'string' ? legacyEmbed.footer : legacyEmbed.footer?.text || '',
            footerIcon: legacyEmbed.footer?.iconURL || '',
            timestamp: false,
            fields: [],
        },
    };
}

export function getGreetFeature(config, feature) {
    return config?.greetSystems?.[feature] || createDefaultGreetFeature(config, feature);
}

export function formatGreetText(template, { user, guild, moderator, reason } = {}) {
    const values = {
        '{user}': user?.toString?.() || user?.username || 'User',
        '{user.mention}': user?.toString?.() || user?.username || 'User',
        '{user.id}': user?.id || '',
        '{user.avatar}': user?.displayAvatarURL?.({ extension: 'png', size: 256 }) || '',
        '{user.tag}': user?.tag || user?.username || 'User',
        '{user.username}': user?.username || '',
        '{server}': guild?.name || 'Server',
        '{server.name}': guild?.name || 'Server',
        '{server.memberCount}': String(guild?.memberCount ?? 0),
        '{memberCount}': String(guild?.memberCount ?? 0),
        '{server.icon}': guild?.iconURL?.({ extension: 'png', size: 256 }) || '',
        '{moderator}': moderator?.toString?.() || moderator?.username || 'Unknown moderator',
        '{reason}': reason || 'No reason provided',
    };
    return String(template || '').replace(/\{user(?:\.mention|\.id|\.avatar|\.tag|\.username)?\}|\{server(?:\.name|\.memberCount|\.icon)?\}|\{memberCount\}|\{moderator\}|\{reason\}/g, token => values[token] ?? token);
}

export function buildGreetEmbed(featureConfig, context) {
    const data = featureConfig.embed || {};
    const assets = featureConfig.embed?.assets || {};
    const format = value => formatGreetText(value, context);
    const embed = new EmbedBuilder().setColor(normalizeColor(data.color, 0x5865f2));

    if (data.author?.name) {
        const author = { name: format(data.author.name) };
        if (data.author.icon || assets.author_icon) author.iconURL = assets.author_icon ? assetAttachmentUrl(assets.author_icon, 'author_icon') : format(data.author.icon);
        embed.setAuthor(author);
    }
    if (data.title) {
        embed.setTitle(format(data.title));
        if (data.titleUrl) embed.setURL(format(data.titleUrl));
    }
    if (data.description) embed.setDescription(format(data.description).slice(0, 4096));
    if (data.thumbnail || assets.thumbnail) embed.setThumbnail(assets.thumbnail ? assetAttachmentUrl(assets.thumbnail, 'thumbnail') : format(data.thumbnail));
    if (data.image || assets.image) embed.setImage(assets.image ? assetAttachmentUrl(assets.image, 'image') : format(data.image));
    if (data.footer) {
        const footer = { text: format(data.footer) };
        if (data.footerIcon || assets.footer_icon) footer.iconURL = assets.footer_icon ? assetAttachmentUrl(assets.footer_icon, 'footer_icon') : format(data.footerIcon);
        embed.setFooter(footer);
    }
    if (data.timestamp) embed.setTimestamp();
    const fields = Array.isArray(data.fields) ? data.fields.slice(0, 25) : [];
    if (fields.length) {
        embed.addFields(fields.map(field => ({
            name: format(field.name).slice(0, 256) || '\u200b',
            value: format(field.value).slice(0, 1024) || '\u200b',
            inline: Boolean(field.inline),
        })));
    }
    return embed;
}

export function getGreetMessagePayload(featureConfig, context) {
    const files = getGreetAssetFiles(featureConfig);
    if (featureConfig.type === 'embed') {
        const ping = featureConfig.ping && context.user?.id
            ? { content: context.user.toString(), allowedMentions: { users: [context.user.id] } }
            : {};
        return { ...ping, embeds: [buildGreetEmbed(featureConfig, context)], ...(files.length ? { files } : {}) };
    }
    const content = formatGreetText(featureConfig.text, context);
    return { content: content.slice(0, 2000), allowedMentions: { parse: [], users: context.user?.id ? [context.user.id] : [] }, ...(files.length ? { files } : {}) };
}

export function getGreetAssetFiles(featureConfig) {
    const assets = featureConfig?.embed?.assets || {};
    return Object.entries(assets).filter(([, asset]) => asset?.data && asset?.contentType).map(([target, asset]) => ({
        attachment: Buffer.from(asset.data, 'base64'),
        name: `${target}.${extensionForMime(asset.contentType)}`,
    }));
}

export function assetAttachmentUrl(asset, target) {
    return `attachment://${target}.${extensionForMime(asset.contentType)}`;
}

export function normalizeColor(value, fallback = 0x5865f2) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff) return value;
    if (typeof value === 'string' && /^#?[0-9a-f]{6}$/i.test(value)) return Number.parseInt(value.replace('#', ''), 16);
    return fallback;
}

function defaultDescription(feature) {
    if (feature === 'goodbye') return '{user} has left {server.name}.';
    if (feature === 'ban') return '{user} was banned from {server.name}. Reason: {reason}';
    return 'Welcome {user.mention} to {server.name}!';
}

function extensionForMime(mimeType) {
    return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' })[mimeType] || 'png';
}
