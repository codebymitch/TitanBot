import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createReactionRoleMessage,
    normalizeReactionRolePanel,
    validateReactionRolePanelConfig,
    isValidReactionRoleImage,
} from '../src/services/reactionRoleService.js';
import {
    applyReactionRoleSelection,
    toggleReactionRole,
} from '../src/services/reactionRoleAssignmentService.js';
import { buildReactionRolePanelPayload, getPanelEmojiKey, getReactionEmojiIdentifier } from '../src/utils/reactionRolePanel.js';
import { handleReactionRoleEvent } from '../src/events/messageReactionAdd.js';
import reactRolesCommand from '../src/commands/Reaction_roles/reactroles.js';
import { getPrefixRestriction } from '../src/config/commands/prefixRestrictions.js';

const guildId = '11111111111111111';
const channelId = '22222222222222222';
const messageId = '33333333333333333';
const roleIds = [
    '44444444444444441',
    '44444444444444442',
    '44444444444444443',
    '44444444444444444',
    '44444444444444445',
    '44444444444444446',
];

function makeRole(id, name = `role-${id.slice(-2)}`, position = 1) {
    return {
        id,
        name,
        position,
        managed: false,
        permissions: { has: () => false },
    };
}

function makeGuild(initialRoleIds = roleIds) {
    const roles = new Map(initialRoleIds.map((id) => [id, makeRole(id)]));
    const granted = new Set();
    const botMember = {
        permissions: { has: () => true },
        roles: { highest: { position: 10 } },
    };
    const member = {
        roles: {
            cache: { has: (id) => granted.has(id) },
            add: async (role) => granted.add(role.id),
            remove: async (role) => granted.delete(role.id),
        },
    };
    const guild = {
        id: guildId,
        roles: { cache: { get: (id) => roles.get(id) || null } },
        members: { me: botMember, fetchMe: async () => botMember },
    };
    return { guild, member, granted, roles };
}

test('legacy panels normalize to dropdown and multiple-role behavior', () => {
    const panel = normalizeReactionRolePanel({
        guildId,
        channelId,
        messageId,
        roles: [roleIds[0], roleIds[1]],
    });

    assert.equal(panel.mode, 'dropdown');
    assert.equal(panel.selectionMode, 'multiple');
    assert.equal(panel.roles.length, 2);
    assert.ok(panel.roleSettings[roleIds[0]].emoji);
});

test('reaction mode rejects duplicate or malformed emoji mappings', () => {
    assert.throws(() => validateReactionRolePanelConfig({
        roles: [roleIds[0], roleIds[1]],
        mode: 'reaction',
        roleSettings: {
            [roleIds[0]]: { emoji: '🌟' },
            [roleIds[1]]: { emoji: '🌟' },
        },
    }), /Duplicate reaction emoji/i);

    assert.throws(() => validateReactionRolePanelConfig({
        roles: [roleIds[0]],
        mode: 'button',
        roleSettings: { [roleIds[0]]: { emoji: 'not-an-emoji' } },
    }), /Invalid reaction role emoji/i);
});

test('custom emoji values normalize for Discord reactions and panel keys', () => {
    assert.equal(getReactionEmojiIdentifier('<:party:55555555555555555>'), 'party:55555555555555555');
    assert.equal(getPanelEmojiKey('<a:party:55555555555555555>'), 'custom:55555555555555555');
    assert.equal(getPanelEmojiKey('🌟'), 'unicode:🌟');
});

test('reaction add grants and reaction remove revokes the mapped role', async () => {
    const { guild, member, granted } = makeGuild([roleIds[0]]);
    guild.members.fetch = async () => member;
    const panel = {
        guildId,
        channelId,
        messageId,
        roles: [roleIds[0]],
        mode: 'reaction',
        selectionMode: 'multiple',
        roleSettings: { [roleIds[0]]: { label: 'Star', emoji: '🌟' } },
    };
    const client = { db: { get: async () => panel } };
    const reaction = {
        partial: false,
        message: { id: messageId, guild },
        emoji: { id: null, name: '🌟' },
    };
    const user = { id: '66666666666666666', bot: false };

    await handleReactionRoleEvent(reaction, user, client, true);
    assert.deepEqual([...granted], [roleIds[0]]);
    await handleReactionRoleEvent(reaction, user, client, false);
    assert.deepEqual([...granted], []);
});

test('panel creation persists mode, selection policy, appearance and role settings', async () => {
    const { guild } = makeGuild([roleIds[0]]);
    const records = new Map();
    const client = {
        guilds: { cache: { get: () => guild } },
        db: {
            set: async (key, value) => records.set(key, structuredClone(value)),
        },
    };

    const saved = await createReactionRoleMessage(
        client,
        guildId,
        channelId,
        messageId,
        [roleIds[0]],
        {
            mode: 'button',
            selectionMode: 'single',
            title: 'Choose a role',
            description: 'Toggle your role',
            color: '#5865F2',
            showRoleList: false,
            roleSettings: { [roleIds[0]]: { label: 'Member', emoji: '🌟' } },
        },
    );

    assert.equal(saved.mode, 'button');
    assert.equal(saved.selectionMode, 'single');
    assert.equal(saved.roleSettings[roleIds[0]].label, 'Member');
    assert.equal(records.get(`guild:${guildId}:reaction_roles:${messageId}`).showRoleList, false);
});

test('single selection replaces another panel role; multiple selection preserves choices', async () => {
    const { guild, member, granted } = makeGuild();
    const panel = { roles: roleIds.slice(0, 3), selectionMode: 'single' };

    await applyReactionRoleSelection({ guild, member, panelData: panel, selectedRoleIds: [roleIds[0]] });
    await applyReactionRoleSelection({ guild, member, panelData: panel, selectedRoleIds: [roleIds[1]] });
    assert.deepEqual([...granted], [roleIds[1]]);

    await toggleReactionRole({ guild, member, panelData: panel, roleId: roleIds[1] });
    assert.deepEqual([...granted], []);

    const multiplePanel = { roles: roleIds.slice(0, 3), selectionMode: 'multiple' };
    await applyReactionRoleSelection({
        guild,
        member,
        panelData: multiplePanel,
        selectedRoleIds: [roleIds[0], roleIds[1]],
    });
    await toggleReactionRole({ guild, member, panelData: multiplePanel, roleId: roleIds[0] });
    assert.deepEqual([...granted], [roleIds[1]]);
});

test('assignment refuses roles at or above the bot hierarchy', async () => {
    const { guild, member, granted, roles } = makeGuild([roleIds[0]]);
    roles.set(roleIds[0], makeRole(roleIds[0], 'too-high', 10));
    const result = await applyReactionRoleSelection({
        guild,
        member,
        panelData: { roles: [roleIds[0]] },
        selectedRoleIds: [roleIds[0]],
    });

    assert.deepEqual(result.added, []);
    assert.deepEqual(result.skipped, ['too-high']);
    assert.equal(granted.size, 0);
});

test('button panels split roles into valid rows and dropdown single mode limits selection', () => {
    const { guild } = makeGuild();
    const buttonPayload = buildReactionRolePanelPayload({
        messageId,
        title: 'Roles',
        description: 'Pick one',
        mode: 'button',
        selectionMode: 'multiple',
        roles: roleIds,
        roleSettings: Object.fromEntries(roleIds.map((id, index) => [
            id,
            { label: `Choice ${index + 1}`, emoji: '🌟' },
        ])),
    }, guild);

    assert.equal(buttonPayload.components.length, 2);
    assert.ok(buttonPayload.components.every((row) => row.toJSON().components.length <= 5));
    assert.equal(buttonPayload.components[0].toJSON().components[0].label, 'Choice 1');

    const dropdownPayload = buildReactionRolePanelPayload({
        title: 'Single choice',
        description: 'Choose one',
        mode: 'dropdown',
        selectionMode: 'single',
        roles: roleIds.slice(0, 2),
    }, guild);
    assert.equal(dropdownPayload.components[0].toJSON().components[0].max_values, 1);
});

test('panel image is normalized and rendered on the embed', () => {
    const { guild } = makeGuild();
    const panel = normalizeReactionRolePanel({
        roles: [roleIds[0]],
        image: '  https://example.com/banner.png  ',
    });
    assert.equal(panel.image, 'https://example.com/banner.png');

    const withoutImage = normalizeReactionRolePanel({ roles: [roleIds[0]], image: '   ' });
    assert.equal(withoutImage.image, null);

    const payload = buildReactionRolePanelPayload(
        { ...panel, title: 'Roles', description: 'Pick a role' },
        guild,
    );
    assert.equal(payload.embeds[0].toJSON().image.url, 'https://example.com/banner.png');

    const noImagePayload = buildReactionRolePanelPayload(
        { ...withoutImage, title: 'Roles', description: 'Pick a role' },
        guild,
    );
    assert.equal(noImagePayload.embeds[0].toJSON().image, undefined);
});

test('image URL validation accepts http(s) and rejects other values', () => {
    assert.equal(isValidReactionRoleImage('https://example.com/a.png'), true);
    assert.equal(isValidReactionRoleImage('http://example.com/a.png'), true);
    assert.equal(isValidReactionRoleImage('ftp://example.com/a.png'), false);
    assert.equal(isValidReactionRoleImage(''), false);
    assert.equal(isValidReactionRoleImage(null), false);
});

test('reaction role creation works via prefix while dashboard remains slash-only', () => {
    const command = { data: reactRolesCommand.data };
    assert.equal(getPrefixRestriction(command, ['setup'], (name) => name).blocked, false);
    assert.equal(getPrefixRestriction(command, ['dashboard'], (name) => name).blocked, true);
});
