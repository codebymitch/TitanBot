import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/utils/embeds.js';
import {
    buildGreetEmbed,
    getGreetFeature,
    renderGreetPayload,
    stripAssetAttachments,
} from '../src/utils/greetMessages.js';
import {
    buildGreetEditorComponents,
    createGreetDraft,
    getUploadedAttachment,
    readModalText,
} from '../src/commands/Welcome/modules/greet_editor.js';

const user = {
    id: '123456789012345678',
    username: 'Ari',
    tag: 'Ari#0001',
    toString: () => '<@123456789012345678>',
    displayAvatarURL: () => 'https://cdn.example.test/avatar.png',
};
const guild = {
    id: '223456789012345678',
    name: 'Example Server',
    memberCount: 42,
    iconURL: () => 'https://cdn.example.test/server.png',
};

test('formats welcome, server, avatar, moderator, and reason variables', () => {
    const feature = {
        type: 'text',
        message:
            '{user.mention}|{user.id}|{server.name}|{server.memberCount}|{server.icon}|{user.avatar}|{moderator}|{reason}',
    };
    const payload = renderGreetPayload(
        feature,
        { user, guild, moderator: 'Mod', reason: 'Spam' },
        user.id,
    );

    assert.equal(
        payload.content,
        '<@123456789012345678>|123456789012345678|Example Server|42|https://cdn.example.test/server.png|https://cdn.example.test/avatar.png|Mod|Spam',
    );
    assert.deepEqual(payload.allowedMentions, {
        users: [user.id],
        parse: [],
    });
});

test('formats server boost count and tier variables', () => {
    const boostGuild = { ...guild, premiumSubscriptionCount: 7, premiumTier: 2 };
    const payload = renderGreetPayload(
        { type: 'text', message: 'Boosts: {server.boostCount} | Tier: {server.boostTier}' },
        { user, guild: boostGuild },
        user.id,
    );
    assert.equal(payload.content, 'Boosts: 7 | Tier: 2');

    const fallback = renderGreetPayload(
        { type: 'text', message: '{server.boostCount}/{server.boostTier}' },
        { user, guild },
        user.id,
    );
    assert.equal(fallback.content, '0/0');
});

test('builds an embed from independently configurable sections', () => {
    const feature = {
        type: 'embed',
        embed: {
            color: '#57F287',
            author: { name: '{server.name}', iconUrl: '{server.icon}' },
            title: 'Welcome {user.username}',
            titleUrl: 'https://example.test/welcome',
            description: 'Hello {user.mention}, {server.memberCount} members!',
            thumbnailUrl: '{user.avatar}',
            imageUrl: 'https://cdn.example.test/banner.png',
            footer: { text: 'Reason: {reason}', iconUrl: '{user.avatar}' },
            timestamp: true,
            fields: [{ name: 'Moderator', value: '{moderator}', inline: true }],
        },
    };
    const embed = buildGreetEmbed(feature, {
        user,
        guild,
        moderator: 'Mod',
        reason: 'Spam',
    }).toJSON();

    assert.equal(embed.color, 0x57f287);
    assert.equal(embed.author.name, 'Example Server');
    assert.equal(embed.author.icon_url, 'https://cdn.example.test/server.png');
    assert.equal(embed.title, 'Welcome Ari');
    assert.equal(embed.url, 'https://example.test/welcome');
    assert.equal(embed.description, 'Hello <@123456789012345678>, 42 members!');
    assert.equal(embed.thumbnail.url, 'https://cdn.example.test/avatar.png');
    assert.equal(embed.image.url, 'https://cdn.example.test/banner.png');
    assert.equal(embed.footer.text, 'Reason: Spam');
    assert.equal(embed.fields[0].value, 'Mod');
    assert.ok(embed.timestamp);
});

test('loads feature settings independently and keeps legacy values available', () => {
    const config = {
        enabled: true,
        channelId: 'welcome-channel',
        welcomeMessage: 'Old welcome',
        goodbyeEnabled: true,
        goodbyeChannelId: 'goodbye-channel',
        leaveMessage: 'Old goodbye',
        greetMessages: {
            ban: {
                enabled: true,
                channelId: 'ban-channel',
                type: 'text',
                message: 'Banned: {reason}',
            },
        },
    };

    assert.equal(getGreetFeature(config, 'welcome').channelId, 'welcome-channel');
    assert.equal(getGreetFeature(config, 'welcome').message, 'Old welcome');
    assert.equal(getGreetFeature(config, 'goodbye').channelId, 'goodbye-channel');
    assert.equal(getGreetFeature(config, 'ban').channelId, 'ban-channel');
    assert.equal(getGreetFeature(config, 'ban').enabled, true);
});

test('exposes a booster greet feature and lists it on the dashboard', () => {
    const defaults = getGreetFeature({}, 'booster');
    assert.equal(defaults.enabled, true);
    assert.equal(defaults.type, 'embed');
    assert.match(defaults.message, /boosting/);

    const stored = getGreetFeature(
        {
            greetMessages: {
                booster: { enabled: true, channelId: 'boost-channel', type: 'text', message: 'Boost!' },
            },
        },
        'booster',
    );
    assert.equal(stored.enabled, true);
    assert.equal(stored.channelId, 'boost-channel');
    assert.equal(stored.message, 'Boost!');

    const rows = buildGreetEditorComponents('booster', stored, '323456789012345678');
    const eventMenu = rows[0].toJSON().components[0];
    assert.deepEqual(
        eventMenu.options.map(option => option.value),
        ['welcome', 'goodbye', 'ban', 'booster'],
    );
});

test('initializes a booster draft so selecting Booster can refresh the dashboard', () => {
    const draft = createGreetDraft({});
    assert.ok(draft.booster);
    assert.equal(draft.booster.enabled, true);
    assert.equal(draft.booster.type, 'embed');
});

test('reads an uploaded attachment from the modal file input', () => {
    const attachment = { url: 'https://cdn.example.test/booster.png', name: 'booster.png' };
    const fields = {
        fields: new Map([
            ['url', { value: '' }],
            ['upload', { attachments: [attachment] }],
        ]),
    };

    assert.equal(readModalText(fields, 'url'), '');
    assert.deepEqual(getUploadedAttachment({ fields }, 'upload'), attachment);
    assert.equal(getUploadedAttachment({ fields: { fields: new Map() } }, 'upload'), null);
});

test('embeds an uploaded greet image as a durable attachment', () => {
    const feature = {
        type: 'embed',
        embed: {
            imageAsset: { name: 'image_banner.png', data: Buffer.from('banner').toString('base64') },
        },
    };
    const payload = renderGreetPayload(feature, { user, guild }, user.id);

    assert.equal(payload.embeds[0].toJSON().image.url, 'attachment://image_banner.png');
    assert.equal(payload.files.length, 1);
    assert.equal(payload.files[0].name, 'image_banner.png');
});

test('drops stored images when attached files cannot be sent', () => {
    const feature = {
        type: 'embed',
        embed: {
            imageAsset: { name: 'image_banner.png', data: Buffer.from('banner').toString('base64') },
        },
    };
    const payload = renderGreetPayload(feature, { user, guild }, user.id);
    const stripped = stripAssetAttachments(payload);

    assert.equal(stripped.files, undefined);
    assert.equal(stripped.embeds[0].image, undefined);
});

test('drops expired interaction attachment URLs when loading a feature', () => {
    const feature = getGreetFeature(
        {
            greetMessages: {
                welcome: {
                    type: 'embed',
                    embed: { imageUrl: 'https://cdn.discordapp.com/ephemeral-attachments/123' },
                },
            },
        },
        'welcome',
    );
    assert.equal(feature.embed.imageUrl, null);
});

test('builds Discord-valid dashboard component rows for text and embed editors', () => {
    const textRows = buildGreetEditorComponents(
        'welcome',
        { type: 'text', enabled: true, ping: false, message: 'Welcome' },
        '323456789012345678',
    );
    const embedRows = buildGreetEditorComponents(
        'ban',
        {
            type: 'embed',
            enabled: false,
            embed: {
                fields: Array.from({ length: 25 }, (_, index) => ({
                    name: `Field ${index + 1}`,
                    value: 'Value',
                })),
            },
        },
        '323456789012345678',
    );

    assert.ok(textRows.length <= 5);
    assert.ok(embedRows.length <= 5);
    const embedButtons = embedRows
        .flatMap(row => row.toJSON().components)
        .filter(component => component.type === 2);
    assert.ok(embedButtons.every(button => button.custom_id !== 'greet_editor_delete_field_323456789012345678'));
    for (const rows of [textRows, embedRows]) {
        const payload = rows.map(row => row.toJSON());
        assert.ok(payload.every(row => row.components.length <= 5));
        const buttonRows = payload.filter(row =>
            row.components.every(component => component.type === 2),
        );
        assert.ok(buttonRows.every(row => row.components.length >= 2));
        const selects = payload.flatMap(row =>
            row.components.filter(component => component.type === 3),
        );
        assert.ok(selects.every(select => select.options.length <= 25));
    }
});

test('defaults every greet type to an avatar thumbnail, Manay footer, and timestamp', () => {
    for (const kind of ['welcome', 'goodbye', 'ban', 'booster']) {
        const feature = getGreetFeature({}, kind);
        assert.equal(feature.ping, true, `${kind} ping`);
        assert.equal(feature.embed.thumbnailUrl, '{user.avatar}', `${kind} thumbnail`);
        assert.equal(feature.embed.footer.text, 'Powered by Manay', `${kind} footer`);
        assert.equal(feature.embed.timestamp, true, `${kind} timestamp`);
    }
});

test('renders the default thumbnail, footer, and timestamp in the embed', () => {
    const feature = getGreetFeature({}, 'welcome');
    feature.type = 'embed';
    const embed = buildGreetEmbed(feature, { user, guild }).toJSON();

    assert.equal(embed.thumbnail.url, 'https://cdn.example.test/avatar.png');
    assert.equal(embed.footer.text, 'Powered by Manay');
    assert.ok(embed.timestamp);
});

test('lets the timestamp default be turned off while keeping other defaults', () => {
    const feature = getGreetFeature({}, 'booster');
    feature.type = 'embed';
    feature.embed.timestamp = false;
    const embed = buildGreetEmbed(feature, { user, guild }).toJSON();

    assert.equal(embed.timestamp, undefined);
    assert.equal(embed.footer.text, 'Powered by Manay');
    assert.equal(embed.thumbnail.url, 'https://cdn.example.test/avatar.png');
});
