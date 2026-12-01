import assert from 'node:assert/strict';
import test from 'node:test';
import { PermissionFlagsBits } from 'discord.js';
import boosterRoleCommand from '../src/commands/Tools/boosterrole.js';
import boosterRoleButtons from '../src/interactions/buttons/boosterCustomRole.js';
import boosterRoleModals from '../src/interactions/modals/boosterCustomRole.js';
import {
    BOOSTER_ROLE_BLUE,
    areRoleIconsSupported,
    buildBoosterRolePanel,
    buildBoosterRoleInfoEmbed,
    buildBoosterRoleTutorialEmbed,
    createBoosterRole,
    deleteBoosterRole,
    editBoosterRole,
    getBoosterRequirementError,
    isUnicodeEmoji,
    readAndValidateRoleIcon,
} from '../src/services/boosterCustomRoleService.js';

test('role emoji accepts one Unicode emoji and rejects custom emoji or plain text', () => {
    assert.equal(isUnicodeEmoji('🌙'), true);
    assert.equal(isUnicodeEmoji('🏳️‍🌈'), true);
    assert.equal(isUnicodeEmoji(''), true);
    assert.equal(isUnicodeEmoji('moon'), false);
    assert.equal(isUnicodeEmoji('<:moon:123456789012345678>'), false);
    assert.equal(isUnicodeEmoji('🌙✨'), false);
});

test('solid custom roles use the configured blue without gradient support', () => {
    assert.equal(BOOSTER_ROLE_BLUE, 0x3498db);
    assert.equal(areRoleIconsSupported({ features: ['ROLE_ICONS'] }), true);
    assert.equal(areRoleIconsSupported({ features: [] }), false);
});

test('booster actions require an active boost, persistent database and Manage Roles', () => {
    const base = {
        guild: {
            members: {
                me: {
                    permissions: { has: permission => permission === PermissionFlagsBits.ManageRoles },
                },
            },
        },
        client: { db: { isAvailable: () => true } },
        member: { premiumSince: new Date() },
    };
    assert.equal(getBoosterRequirementError(base), null);
    assert.match(getBoosterRequirementError({ ...base, member: { premiumSince: null } }), /Server Booster aktif/);
    assert.match(getBoosterRequirementError({ ...base, client: { db: { isAvailable: () => false } } }), /PostgreSQL/);
    assert.match(getBoosterRequirementError({
        ...base,
        guild: { members: { me: { permissions: { has: () => false } } } },
    }), /Manage Roles/);
});

test('panel and interaction handlers expose the complete booster role interface', () => {
    const panel = buildBoosterRolePanel().toJSON();
    const description = panel.description;
    assert.equal(panel.title, '🌙 MANAY — BOOSTER CUSTOM ROLE');
    for (const feature of ['Create Role', 'Edit Role', 'Upload Icon', 'Delete Role', 'Info Role']) {
        assert.match(description, new RegExp(feature));
    }
    assert.match(description, /warna biru/i);
    assert.doesNotMatch(description, /HEX|Enhanced Role Styles/);
    assert.match(description, /Role Icons/);

    const tutorial = buildBoosterRoleTutorialEmbed().toJSON();
    assert.equal(tutorial.title, '📖 TUTORIAL — CUSTOM ROLE');
    assert.match(tutorial.description, /warna biru/i);
    assert.doesNotMatch(tutorial.description, /F47FFF|8B5CF6/);
    assert.match(tutorial.description, /Hanya Server Booster aktif/);

    assert.equal(boosterRoleCommand.data.name, 'boosterrole');
    assert.equal(
        boosterRoleCommand.data.toJSON().default_member_permissions,
        String(PermissionFlagsBits.ManageGuild),
    );
    for (const name of [
        'booster_role_create',
        'booster_role_edit',
        'booster_role_icon',
        'booster_role_delete',
        'booster_role_info',
        'booster_role_delete_confirm',
        'booster_role_delete_cancel',
    ]) {
        assert.equal(boosterRoleButtons.some(handler => handler.name === name && typeof handler.execute === 'function'), true);
    }
    for (const name of [
        'booster_role_create_modal',
        'booster_role_edit_modal',
        'booster_role_icon_modal',
    ]) {
        assert.equal(boosterRoleModals.some(handler => handler.name === name && typeof handler.execute === 'function'), true);
    }
});

test('button prompts use Indonesian copy with emoji', async () => {
    const interactionBase = {
        guild: {
            members: {
                me: { permissions: { has: () => true } },
            },
        },
        member: { premiumSince: new Date() },
        client: { db: { isAvailable: () => true } },
    };

    let createModalPayload;
    const createHandler = boosterRoleButtons.find(handler => handler.name === 'booster_role_create');
    await createHandler.execute({
        ...interactionBase,
        customId: 'booster_role_create',
        showModal: async modal => {
            createModalPayload = modal.toJSON();
        },
    });
    assert.equal(createModalPayload.title, '🚀 Buat Custom Role');
    assert.match(JSON.stringify(createModalPayload), /Nama Role/);
    assert.doesNotMatch(JSON.stringify(createModalPayload), /HEX|Gradient/);

    let modalPayload;
    const editHandler = boosterRoleButtons.find(handler => handler.name === 'booster_role_edit');
    await editHandler.execute({
        ...interactionBase,
        customId: 'booster_role_edit',
        showModal: async modal => {
            modalPayload = modal.toJSON();
        },
    });
    assert.equal(modalPayload.title, '🎨 Edit Custom Role');
    assert.match(JSON.stringify(modalPayload), /Nama Role/);
    assert.match(JSON.stringify(modalPayload), /Emoji Unicode/);
    assert.doesNotMatch(JSON.stringify(modalPayload), /HEX|Gradient/);
    assert.match(JSON.stringify(modalPayload), /HAPUS/);

    let deletePayload;
    const deleteHandler = boosterRoleButtons.find(handler => handler.name === 'booster_role_delete');
    await deleteHandler.execute({
        ...interactionBase,
        customId: 'booster_role_delete',
        reply: async payload => {
            deletePayload = payload;
        },
    });
    assert.equal(deletePayload.embeds[0].data.title, '🗑️ Hapus Custom Role?');
    assert.deepEqual(
        deletePayload.components[0].components.map(button => button.data.label),
        ['✅ Ya, Hapus', '❌ Batal'],
    );
});

test('solid role info displays one blue color instead of gradient fields', () => {
    const embed = buildBoosterRoleInfoEmbed({
        id: '333333333333333333',
        name: 'Role Manay',
        color: BOOSTER_ROLE_BLUE,
        colors: { primaryColor: BOOSTER_ROLE_BLUE },
        unicodeEmoji: null,
        createdTimestamp: Date.now(),
        iconURL: () => null,
    }, {
        userId: '111111111111111111',
        createdAt: Date.now(),
    }, '<@111111111111111111>').toJSON();

    assert.equal(embed.fields.find(field => field.name === '🔵 Warna Role')?.value, 'Biru solid');
    assert.equal(embed.fields.some(field => field.name.includes('Gradient')), false);
});

test('role icon upload rejects invalid format and oversize attachments before fetching', async () => {
    await assert.rejects(
        readAndValidateRoleIcon({ size: 20, contentType: 'image/gif', url: 'https://cdn.discordapp.com/icon.gif' }),
        /Format ikon yang didukung/,
    );
    await assert.rejects(
        readAndValidateRoleIcon({ size: 256 * 1024 + 1, contentType: 'image/png', url: 'https://cdn.discordapp.com/icon.png' }),
        /256 KB/,
    );
});

test('role edits persist the values returned by Discord instead of stale role data', async () => {
    const stored = [];
    const role = {
        id: '333333333333333333',
        name: 'Old name',
        position: 1,
        managed: false,
        color: BOOSTER_ROLE_BLUE,
        unicodeEmoji: '🌙',
        icon: null,
        async edit(options) {
            assert.equal(options.colors, undefined);
            assert.equal(options.unicodeEmoji, '✨');
            return { ...this, name: options.name, unicodeEmoji: options.unicodeEmoji };
        },
    };
    const record = {
        userId: '111111111111111111',
        guildId: '222222222222222222',
        roleId: role.id,
        roleName: role.name,
        createdAt: Date.now(),
    };
    const client = {
        db: {
            isAvailable: () => true,
            get: async () => record,
            set: async (_key, value) => stored.push(value),
        },
    };
    const guild = {
        id: record.guildId,
        features: ['ROLE_ICONS'],
        members: {
            me: {
                permissions: { has: () => true },
                roles: { highest: { position: 10 } },
            },
        },
        roles: {
            cache: new Map([[role.id, role]]),
            fetch: async () => role,
        },
    };

    await editBoosterRole({
        guild,
        user: { id: record.userId },
        member: { premiumSince: new Date() },
        client,
    }, {
        name: 'New name',
        emoji: '✨',
    });

    assert.equal(stored[0].roleName, 'New name');
    assert.equal(stored[0].unicodeEmoji, '✨');
    assert.equal(stored[0].roleColor, '#3498DB');
});

test('role deletion refuses a database record owned by someone else', async () => {
    let roleDeleted = false;
    const client = {
        db: {
            isAvailable: () => true,
            get: async () => ({
                userId: '999999999999999999',
                guildId: '222222222222222222',
                roleId: '333333333333333333',
            }),
            delete: async () => true,
        },
    };
    const guild = {
        id: '222222222222222222',
        members: {
            me: {
                permissions: { has: () => true },
                roles: { highest: { position: 10 } },
            },
        },
        roles: {
            cache: new Map([['333333333333333333', {
                id: '333333333333333333',
                position: 1,
                managed: false,
                async delete() {
                    roleDeleted = true;
                },
            }]]),
            fetch: async () => null,
        },
    };

    await assert.rejects(
        deleteBoosterRole({
            guild,
            user: { id: '111111111111111111' },
            member: { premiumSince: new Date() },
            client,
        }),
        /belum memiliki custom role/,
    );
    assert.equal(roleDeleted, false);
});

test('role creation rolls back if the booster loses boost before final assignment', async () => {
    let roleDeleted = false;
    const role = {
        id: '333333333333333333',
        name: 'My role',
        position: 1,
        managed: false,
        async delete() {
            roleDeleted = true;
        },
    };
    const client = {
        db: {
            isAvailable: () => true,
            get: async () => null,
            set: async () => true,
            delete: async () => true,
        },
    };
    const guild = {
        id: '222222222222222222',
        features: [],
        members: {
            me: {
                permissions: { has: () => true },
                roles: { highest: { position: 10 } },
            },
            fetch: async () => ({ premiumSince: null, roles: { add: async () => assert.fail('must not assign') } }),
        },
        roles: {
            create: async options => {
                assert.equal(options.color, BOOSTER_ROLE_BLUE);
                assert.equal(options.colors, undefined);
                return role;
            },
        },
    };

    await assert.rejects(
        createBoosterRole({
            guild,
            user: { id: '111111111111111111' },
            member: { premiumSince: new Date() },
            client,
        }, {
            name: 'My role',
        }),
        /boost-mu berakhir/i,
    );
    assert.equal(roleDeleted, true);
});
