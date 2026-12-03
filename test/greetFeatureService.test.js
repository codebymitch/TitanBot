import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildGreetEmbed,
    createDefaultGreetFeature,
    formatGreetText,
    getGreetAssetFiles,
    getGreetMessagePayload,
} from '../src/services/greetFeatureService.js';

const user = {
    id: '123',
    tag: 'member#0001',
    username: 'member',
    toString: () => '<@123>',
    displayAvatarURL: () => 'https://cdn.example/avatar.png',
};
const guild = {
    id: '456',
    name: 'Example Server',
    memberCount: 12,
    iconURL: () => 'https://cdn.example/server.png',
};

test('greet templates replace member, server, moderator, and reason tokens', () => {
    const result = formatGreetText(
        '{user}|{user.mention}|{user.id}|{server.name}|{server.memberCount}|{moderator}|{reason}',
        { user, guild, moderator: { toString: () => '<@789>' }, reason: 'Rule violation' },
    );
    assert.equal(result, '<@123>|<@123>|123|Example Server|12|<@789>|Rule violation');
});

test('welcome, goodbye, and ban defaults remain separately configurable', () => {
    const legacy = { enabled: true, channelId: 'welcome-channel', goodbyeEnabled: true, goodbyeChannelId: 'leave-channel' };
    assert.equal(createDefaultGreetFeature(legacy, 'welcome').channelId, 'welcome-channel');
    assert.equal(createDefaultGreetFeature(legacy, 'goodbye').channelId, 'leave-channel');
    assert.equal(createDefaultGreetFeature(legacy, 'ban').enabled, false);
});

test('embed renderer formats individual sections and file-backed images', () => {
    const config = {
        type: 'embed',
        embed: {
            color: '#12AB34',
            title: 'Welcome {user.username}',
            titleUrl: 'https://example.com',
            description: 'Hello {user.mention}',
            author: { name: 'Member {user.id}', icon: '' },
            footer: 'From {server.name}',
            timestamp: true,
            fields: [{ name: 'Reason', value: '{reason}', inline: true }],
            assets: { image: { contentType: 'image/png', data: Buffer.from('image-data').toString('base64') } },
        },
    };
    const payload = getGreetMessagePayload(config, { user, guild, reason: 'Test' });
    const json = payload.embeds[0].toJSON();
    assert.equal(json.title, 'Welcome member');
    assert.equal(json.description, 'Hello <@123>');
    assert.equal(json.image.url, 'attachment://image.png');
    assert.equal(json.fields[0].value, 'Test');
    assert.equal(payload.files[0].name, 'image.png');
    assert.deepEqual(getGreetAssetFiles(config)[0].attachment, Buffer.from('image-data'));
    assert.equal(buildGreetEmbed(config, { user, guild }).toJSON().color, 0x12ab34);
});
