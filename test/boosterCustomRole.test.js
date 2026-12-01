import assert from 'node:assert/strict';
import test from 'node:test';
import { PermissionFlagsBits } from 'discord.js';
import boosterRoleCommand from '../src/commands/Tools/boosterrole.js';
import boosterRoleButtons from '../src/interactions/buttons/boosterCustomRole.js';
import boosterRoleModals from '../src/interactions/modals/boosterCustomRole.js';
import {
    areRoleIconsSupported,
    buildBoosterRolePanel,
    buildBoosterRoleInfoEmbed,
    buildBoosterRoleTutorialEmbed,
    createBoosterRole,
    deleteBoosterRole,
    editBoosterRole,
    getBoosterRequirementError,
    isGradientStyleSupported,
    isUnicodeEmoji,
    parseHexColor,
    readAndValidateRoleIcon,
} from '../src/services/boosterCustomRoleService.js';

test('HEX colors accept optional hash and reject malformed values', () => {
    assert.deepEqual(parseHexColor('F47FFF'), { hex: '#F47FFF', value: 0xf47fff });
    assert.deepEqual(parseHexColor('#8b5cf6'), { hex: '#8B5CF6', value: 0x8b5cf6 });
    for (const value of ['#FFF', 'GGGGGG', 'F47FFF00', '']) {
        assert.equal(parseHexColor(value), null);
    }
});

test('role emoji accepts one Unicode emoji and rejects custom emoji or plain text', () => {
    assert.equal(isUnicodeEmoji('🌙'), true);
    assert.equal(isUnicodeEmoji('🏳️‍🌈'), true);
    assert.equal(isUnicodeEmoji(''), true);
    assert.equal(isUnicodeEmoji('moon'), false);
    assert.equal(isUnicodeEmoji('<:moon:123456789012345678>'), false);
    assert.equal(isUnicodeEmoji('🌙✨'), false);
});

test('Discord gradient support is checked against guild feature flags', () => {
    assert.equal(isGradientStyleSupported({ features: ['ENHANCED_ROLE_COLORS'] }), true);
    assert.equal(isGradientStyleSupported({ features: [] }), false);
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
    assert.match(description, /Buat dan kelola role personal khusus Server Booster\./);
    assert.match(description, /\*\*Edit Role\*\* - Ubah nama, warna, dan emoji/);
    assert.match(description, /\*\*Info Role\*\* - Lihat informasi custom role milikmu/);

    const tutorial = buildBoosterRoleTutorialEmbed().toJSON();
    assert.equal(tutorial.title, '📖 TUTORIAL — CUSTOM ROLE');
    for (const section of [
        '**1. Membuat custom role**',
        'Tekan **Create Role**, lalu isi nama role',
        '**2. Mengatur warna**\nKedua warna wajib diisi',
        '**3. Mengubah custom role**\nTekan **Edit Role** untuk mengganti nama, warna',
        '**4. Memasang gambar role**\nTekan tombol **Upload Icon**, pilih gambar pada formulir, lalu tekan Submit. Fitur ini memerlukan dukungan Role Icons dari Discord.',
        '**5. Menghapus custom role**\nTekan **Delete Role** jika ingin menghapus role milikmu sendiri.',
        '**Ketentuan**',
        '• Jangan gunakan nama, emoji, atau gambar yang melanggar peraturan **Manay Society**',
    ]) {
        assert.ok(tutorial.description.includes(section), `missing tutorial copy: ${section}`);
    }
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

test('booster role panel places Info Role beside Delete Role', async () => {
    let sentPayload;
    const channel = {
        isTextBased: () => true,
        permissionsFor: () => ({ has: () => true }),
        send: async payload => {
            sentPayload = payload;
        },
    };
    await boosterRoleCommand.execute({
        channel,
        guild: { members: { me: {} } },
        deferReply: async () => {},
        editReply: async () => {},
    });

    assert.equal(sentPayload.components.length, 1);
    assert.deepEqual(
        sentPayload.components[0].components.map(button => button.data.label),
        ['Create Role', 'Edit Role', 'Upload Icon', 'Delete Role', 'Info Role'],
    );
});

test('button prompts use Indonesian copy with emoji', async () => {
    const interactionBase = {
        guild: {
            features: ['ENHANCED_ROLE_COLORS', 'ROLE_ICONS'],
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
    assert.match(JSON.stringify(createModalPayload), /Warna Pertama \(HEX\)/);
    assert.match(JSON.stringify(createModalPayload), /Warna Kedua \(HEX\)/);
    assert.match(JSON.stringify(createModalPayload), /Emoji Role/);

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
    assert.match(JSON.stringify(modalPayload), /Warna Gradient Pertama/);
    assert.match(JSON.stringify(modalPayload), /Warna Gradient Kedua/);
    assert.match(JSON.stringify(modalPayload), /Emoji Unicode/);
    assert.match(JSON.stringify(modalPayload), /HAPUS/);

    let solidModalPayload;
    await createHandler.execute({
        ...interactionBase,
        guild: { ...interactionBase.guild, features: [] },
        customId: 'booster_role_create',
        showModal: async modal => {
            solidModalPayload = modal.toJSON();
        },
    });
    assert.match(JSON.stringify(solidModalPayload), /Warna Role \(HEX\)/);
    assert.doesNotMatch(JSON.stringify(solidModalPayload), /Warna Pertama|Warna Kedua/);
    assert.doesNotMatch(JSON.stringify(solidModalPayload), /Emoji Role/);

    let solidEditPayload;
    await editHandler.execute({
        ...interactionBase,
        guild: { ...interactionBase.guild, features: [] },
        customId: 'booster_role_edit',
        showModal: async modal => {
            solidEditPayload = modal.toJSON();
        },
    });
    assert.match(JSON.stringify(solidEditPayload), /Warna Role \(HEX\)/);
    assert.doesNotMatch(JSON.stringify(solidEditPayload), /Warna Gradient Pertama|Warna Gradient Kedua/);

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

test('role info displays both actual gradient colors', () => {
    const embed = buildBoosterRoleInfoEmbed({
        id: '333333333333333333',
        name: 'Role Manay',
        colors: { primaryColor: 0xf47fff, secondaryColor: 0x8b5cf6 },
        unicodeEmoji: null,
        createdTimestamp: Date.now(),
        iconURL: () => null,
    }, {
        userId: '111111111111111111',
        createdAt: Date.now(),
    }, '<@111111111111111111>').toJSON();

    assert.equal(embed.fields.find(field => field.name === '🎨 Warna Gradient 1')?.value, '`#F47FFF`');
    assert.equal(embed.fields.find(field => field.name === '🌈 Warna Gradient 2')?.value, '`#8B5CF6`');
});

test('role info displays one color for solid roles', () => {
    const embed = buildBoosterRoleInfoEmbed({
        id: '333333333333333333',
        name: 'Role Manay',
        color: 0x3498db,
        colors: {},
        unicodeEmoji: null,
        createdTimestamp: Date.now(),
        iconURL: () => null,
    }, {
        userId: '111111111111111111',
        createdAt: Date.now(),
    }, '<@111111111111111111>').toJSON();

    assert.equal(embed.fields.find(field => field.name === '🔵 Warna Role')?.value, '`#3498DB`');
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
        colors: { primaryColor: 0xf47fff, secondaryColor: 0x8b5cf6 },
        unicodeEmoji: '🌙',
        icon: null,
        async edit(options) {
            if (options.colors) {
                assert.deepEqual(options.colors, { primaryColor: 0xf47fff, secondaryColor: 0x8b5cf6 });
                this.colors = options.colors;
            }
            if (options.color !== undefined) {
                assert.equal(options.color, 0x3498db);
                this.color = options.color;
                this.colors = {};
            }
            this.name = options.name;
            if (options.unicodeEmoji !== undefined) this.unicodeEmoji = options.unicodeEmoji;
            return this;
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
            get: async () => stored.at(-1) || record,
            set: async (_key, value) => stored.push(value),
        },
    };
    const guild = {
        id: record.guildId,
        features: ['ENHANCED_ROLE_COLORS', 'ROLE_ICONS'],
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
        firstColor: 'F47FFF',
        secondColor: '8B5CF6',
        emoji: '✨',
    });

    assert.equal(stored[0].roleName, 'New name');
    assert.equal(stored[0].unicodeEmoji, '✨');
    assert.deepEqual(stored[0].gradientColors, { first: '#F47FFF', second: '#8B5CF6' });

    guild.features = [];
    await editBoosterRole({
        guild,
        user: { id: record.userId },
        member: { premiumSince: new Date() },
        client,
    }, {
        name: 'Solid name',
        color: '3498DB',
        emoji: '',
    });
    assert.equal(stored[1].roleName, 'Solid name');
    assert.equal(stored[1].roleColor, '#3498DB');
    assert.equal(stored[1].gradientColors, null);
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
        async setPosition(position) {
            assert.equal(position, 9);
            this.position = position;
            return this;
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
        features: ['ENHANCED_ROLE_COLORS'],
        members: {
            me: {
                permissions: { has: () => true },
                roles: { highest: { position: 10 } },
            },
            fetch: async () => ({ premiumSince: null, roles: { add: async () => assert.fail('must not assign') } }),
        },
        roles: {
            create: async options => {
                assert.deepEqual(options.colors, { primaryColor: 0xf47fff, secondaryColor: 0x8b5cf6 });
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
            firstColor: 'F47FFF',
            secondColor: '8B5CF6',
        }),
        /boost-mu berakhir/i,
    );
    assert.equal(roleDeleted, true);
});

test('role creation uses one solid HEX color when Enhanced Role Styles are unavailable', async () => {
    const role = {
        id: '333333333333333333',
        name: 'My role',
        color: 0x3498db,
        position: 1,
        managed: false,
        unicodeEmoji: '🌙',
        async setPosition(position) {
            assert.equal(position, 9);
            this.position = position;
            return this;
        },
    };
    let storedRecord;
    const client = {
        db: {
            isAvailable: () => true,
            get: async () => null,
            set: async (_key, record) => {
                storedRecord = record;
                return true;
            },
            delete: async () => true,
        },
    };
    const guild = {
        id: '222222222222222222',
        features: ['ROLE_ICONS'],
        members: {
            me: {
                permissions: { has: () => true },
                roles: { highest: { position: 10 } },
            },
            fetch: async () => ({
                premiumSince: new Date(),
                roles: { add: async assignedRole => assert.equal(assignedRole, role) },
            }),
        },
        roles: {
            create: async options => {
                assert.equal(options.color, 0x3498db);
                assert.equal(options.colors, undefined);
                assert.equal(options.unicodeEmoji, '🌙');
                return role;
            },
        },
    };

    await createBoosterRole({
        guild,
        user: { id: '111111111111111111' },
        member: { premiumSince: new Date() },
        client,
    }, {
        name: 'My role',
        color: '3498DB',
        emoji: '🌙',
    });

    assert.equal(storedRecord.roleColor, '#3498DB');
    assert.equal(storedRecord.gradientColors, null);
    assert.equal(storedRecord.unicodeEmoji, '🌙');
});
