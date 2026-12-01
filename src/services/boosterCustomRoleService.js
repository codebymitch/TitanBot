import {
    EmbedBuilder,
    PermissionFlagsBits,
} from 'discord.js';
import { logger } from '../utils/logger.js';
import { Mutex } from '../utils/mutex.js';
import { getColor } from '../config/bot.js';
import { getBoosterCustomRoleKey } from '../utils/database/keys.js';

export const BOOSTER_ROLE_ICON_MAX_BYTES = 256 * 1024;

export function getBoosterRoleKey(guildId, userId) {
    return getBoosterCustomRoleKey(guildId, userId);
}

export function parseHexColor(value) {
    const match = String(value ?? '').trim().match(/^#?([0-9a-f]{6})$/i);
    if (!match) return null;

    const hex = `#${match[1].toUpperCase()}`;
    return { hex, value: Number.parseInt(match[1], 16) };
}

export function isUnicodeEmoji(value) {
    if (!value) return true;
    if (value.length > 32 || /<a?:\w+:\d+>/.test(value)) return false;
    const segments = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)];
    return segments.length === 1 && /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(value);
}

export function buildBoosterRolePanel() {
    return new EmbedBuilder()
        .setColor(getColor('primary'))
        .setTitle('🌙 MOONVEIL — BOOSTER CUSTOM ROLE')
        .setDescription([
            'Buat dan kelola role personal khusus Server Booster.',
            '',
            '🚀 **Create Role** — Buat role dengan nama dan dua warna.',
            '🎨 **Edit Role** — Ubah nama, warna, dan emoji.',
            '🖼️ **Upload Icon** — Pasang gambar role langsung melalui tombol.',
            '🗑️ **Delete Role** — Hapus custom role sendiri.',
            'ℹ️ **Info Role** — Lihat informasi custom role milikmu.',
            '',
            'Dua warna wajib diisi dan diterapkan sebagai Gradient asli.',
            'Pastikan server sudah mengaktifkan **Enhanced Role Styles**. Role Icon memerlukan dukungan **Discord Role Icons**.',
        ].join('\n'))
        .setFooter({ text: 'Manay • Booster Custom Role System' })
        .setTimestamp();
}

export function buildBoosterRoleTutorialEmbed() {
    return new EmbedBuilder()
        .setColor(getColor('primary'))
        .setTitle('📖 TUTORIAL — CUSTOM ROLE')
        .setDescription([
            '**1. Membuat custom role**',
            'Tekan **Create Role**, lalu isi nama role dan dua kode warna HEX.',
            'Contoh: `F47FFF` dan `8B5CF6`.',
            '',
            '**2. Mengatur warna**',
            'Kedua warna wajib diisi. Bot menerapkan keduanya sebagai Gradient asli pada role Discord. Fitur ini memerlukan Enhanced Role Styles yang aktif di server.',
            '',
            '**3. Mengubah custom role**',
            'Tekan **Edit Role** untuk mengganti nama, warna, atau emoji Unicode.',
            '',
            '**4. Memasang gambar role**',
            'Tekan **Upload Icon**, pilih gambar pada formulir, lalu tekan Submit. Fitur ini memerlukan dukungan Role Icons dari Discord.',
            '',
            '**5. Menghapus custom role**',
            'Tekan **Delete Role** dan konfirmasi untuk menghapus role milikmu.',
            '',
            '**Ketentuan**',
            '• Hanya Server Booster aktif yang dapat menggunakan fitur ini.',
            '• Setiap booster hanya dapat memiliki satu custom role.',
            '• Saat status boost berakhir atau kamu keluar dari server, custom role otomatis dihapus.',
            '• Gunakan nama, emoji, dan gambar yang sesuai dengan peraturan server.',
        ].join('\n'))
        .setFooter({ text: 'MOONVEIL • Booster Custom Role' });
}

export function buildBoosterRoleInfoEmbed(role, record, owner) {
    const firstColor = role.colors?.primaryColor;
    const secondColor = role.colors?.secondaryColor;
    const firstHex = Number.isInteger(firstColor) ? `#${firstColor.toString(16).padStart(6, '0').toUpperCase()}` : 'Not set';
    const secondHex = Number.isInteger(secondColor) ? `#${secondColor.toString(16).padStart(6, '0').toUpperCase()}` : 'Not set';
    const roleIcon = role.iconURL({ size: 256 });

    const embed = new EmbedBuilder()
        .setColor(Number.isInteger(firstColor) ? firstColor : getColor('primary'))
        .setTitle('ℹ️ Your Custom Role')
        .setDescription(`Managed for ${owner}.`)
        .addFields(
            { name: 'Role Name', value: `\`${role.name}\``, inline: true },
            { name: 'Role ID', value: `\`${role.id}\``, inline: true },
            { name: 'Role Owner', value: `<@${record.userId}>`, inline: true },
            { name: 'Gradient Color 1', value: `\`${firstHex}\``, inline: true },
            { name: 'Gradient Color 2', value: `\`${secondHex}\``, inline: true },
            { name: 'Role Emoji', value: role.unicodeEmoji || 'Not set', inline: true },
            { name: 'Role Icon', value: roleIcon ? `[View icon](${roleIcon})` : 'Not set', inline: true },
            { name: 'Creation Date', value: `<t:${Math.floor(role.createdTimestamp / 1000)}:F>`, inline: true },
        )
        .setFooter({ text: `Created ${new Date(record.createdAt).toLocaleDateString()}` });

    if (roleIcon) embed.setThumbnail(roleIcon);
    return embed;
}

export function isPersistentDatabaseReady(client) {
    return Boolean(client?.db && typeof client.db.isAvailable === 'function' && client.db.isAvailable());
}

export function isActiveBooster(member) {
    return Boolean(member?.premiumSince);
}

export function isGradientStyleSupported(guild) {
    return guild?.features?.includes('ENHANCED_ROLE_COLORS') ?? false;
}

export function areRoleIconsSupported(guild) {
    return guild?.features?.includes('ROLE_ICONS') ?? false;
}

export function canBotManageRoles(guild, role = null) {
    const me = guild?.members?.me;
    if (!me?.permissions?.has(PermissionFlagsBits.ManageRoles)) return false;
    if (!role) return true;
    return !role.managed && role.id !== guild.id && role.position < me.roles.highest.position;
}

export async function getBoosterRoleRecord(client, guildId, userId) {
    if (!isPersistentDatabaseReady(client)) {
        throw new Error('Persistent PostgreSQL storage is unavailable. Booster role actions are temporarily disabled.');
    }

    return client.db.get(getBoosterRoleKey(guildId, userId), null);
}

async function saveBoosterRoleRecord(client, record) {
    if (!isPersistentDatabaseReady(client)) {
        throw new Error('Persistent PostgreSQL storage is unavailable. Your role changes were not saved.');
    }

    const saved = await client.db.set(getBoosterRoleKey(record.guildId, record.userId), record);
    if (!saved) throw new Error('The custom role could not be saved to the database.');
}

export async function fetchOwnedRole(guild, record, userId) {
    if (!record || record.guildId !== guild.id || record.userId !== userId || !record.roleId) return null;
    return guild.roles.cache.get(record.roleId)
        || await guild.roles.fetch(record.roleId).catch(() => null);
}

export function getBoosterRequirementError(interaction, { requireManageRoles = true } = {}) {
    if (!interaction.guild || !interaction.member) return 'This feature can only be used inside a server.';
    if (!isActiveBooster(interaction.member)) return 'This feature is available only to active Server Boosters.';
    if (!isPersistentDatabaseReady(interaction.client)) {
        return 'Persistent PostgreSQL storage is unavailable. Please try again after the database connection is restored.';
    }
    if (requireManageRoles && !canBotManageRoles(interaction.guild)) {
        return 'The bot needs the **Manage Roles** permission to manage custom roles.';
    }
    return null;
}

function requireGradientSupport(guild) {
    if (!isGradientStyleSupported(guild)) {
        throw new Error('This server does not currently support Discord Enhanced Role Styles. Enable the feature before using gradient colors.');
    }
}

function requireRoleIconSupport(guild) {
    if (!areRoleIconsSupported(guild)) {
        throw new Error('This server does not currently support Discord Role Icons.');
    }
}

function requireEditableOwnedRole(role, guild) {
    if (!role) throw new Error('Your custom role could not be found. Create a new one from the panel.');
    if (!canBotManageRoles(guild, role)) {
        throw new Error('The bot cannot manage this role. Move its highest role above the custom role and grant **Manage Roles**.');
    }
}

export async function createBoosterRole(interaction, { name, firstColor, secondColor }) {
    const { guild, user, client } = interaction;
    const requirementError = getBoosterRequirementError(interaction);
    if (requirementError) throw new Error(requirementError);
    requireGradientSupport(guild);

    const first = parseHexColor(firstColor);
    const second = parseHexColor(secondColor);
    if (!first || !second) throw new Error('Use two valid six-digit HEX colors, for example `F47FFF` and `8B5CF6`.');

    const cleanName = String(name ?? '').trim();
    if (!cleanName || cleanName.length > 100) throw new Error('Role names must contain 1 to 100 characters.');

    return Mutex.runExclusive(getBoosterRoleKey(guild.id, user.id), async () => {
        const existing = await getBoosterRoleRecord(client, guild.id, user.id);
        if (existing) {
            const existingRole = await fetchOwnedRole(guild, existing, user.id);
            if (existingRole) throw new Error('You already have a custom role. Use **Edit Role** or **Delete Role** instead.');
            await client.db.delete(getBoosterRoleKey(guild.id, user.id));
        }

        let role;
        try {
            role = await guild.roles.create({
                name: cleanName,
                colors: { primaryColor: first.value, secondaryColor: second.value },
                permissions: [],
                hoist: false,
                mentionable: false,
                reason: `Booster custom role for ${user.id}`,
            });

            requireEditableOwnedRole(role, guild);
            const member = await guild.members.fetch({ user: user.id, force: true });
            if (!isActiveBooster(member)) {
                throw new Error('Your Server Boost ended before the role could be created.');
            }
            await member.roles.add(role, 'Assign personal booster custom role');

            const record = {
                userId: user.id,
                guildId: guild.id,
                roleId: role.id,
                roleName: role.name,
                gradientColors: { first: first.hex, second: second.hex },
                unicodeEmoji: null,
                roleIcon: null,
                createdAt: Date.now(),
            };
            await saveBoosterRoleRecord(client, record);
            return role;
        } catch (error) {
            if (role) {
                await role.delete('Rollback incomplete booster custom role creation').catch(() => {});
            }
            throw error;
        }
    });
}

export async function editBoosterRole(interaction, { name, firstColor, secondColor, emoji }) {
    const { guild, user, client } = interaction;
    const requirementError = getBoosterRequirementError(interaction);
    if (requirementError) throw new Error(requirementError);
    requireGradientSupport(guild);

    const requestedName = String(name ?? '').trim();
    const requestedFirstColor = String(firstColor ?? '').trim();
    const requestedSecondColor = String(secondColor ?? '').trim();
    const cleanEmoji = String(emoji ?? '').trim();
    const clearsEmoji = cleanEmoji.toLowerCase() === 'none';
    if (cleanEmoji && !clearsEmoji && !isUnicodeEmoji(cleanEmoji)) {
        throw new Error('Enter one Unicode emoji, leave it blank to keep the current emoji, or type `NONE` to clear it.');
    }

    await Mutex.runExclusive(getBoosterRoleKey(guild.id, user.id), async () => {
        const record = await getBoosterRoleRecord(client, guild.id, user.id);
        const role = await fetchOwnedRole(guild, record, user.id);
        requireEditableOwnedRole(role, guild);

        const currentFirstColor = Number.isInteger(role.colors?.primaryColor)
            ? parseHexColor(role.colors.primaryColor.toString(16).padStart(6, '0'))
            : parseHexColor(record.gradientColors?.first);
        const currentSecondColor = Number.isInteger(role.colors?.secondaryColor)
            ? parseHexColor(role.colors.secondaryColor.toString(16).padStart(6, '0'))
            : parseHexColor(record.gradientColors?.second);
        const first = requestedFirstColor ? parseHexColor(requestedFirstColor) : currentFirstColor;
        const second = requestedSecondColor ? parseHexColor(requestedSecondColor) : currentSecondColor;
        if (!first || !second) {
            throw new Error('Enter two valid six-digit HEX colors, for example `F47FFF` and `8B5CF6`.');
        }

        const cleanName = requestedName || role.name;
        if (!cleanName || cleanName.length > 100) throw new Error('Role names must contain 1 to 100 characters.');

        const editOptions = {
            name: cleanName,
            colors: { primaryColor: first.value, secondaryColor: second.value },
            reason: `Booster custom role edited by owner ${user.id}`,
        };
        if (cleanEmoji) {
            requireRoleIconSupport(guild);
            editOptions.unicodeEmoji = clearsEmoji ? null : cleanEmoji;
        }
        const updatedRole = await role.edit(editOptions);

        await saveBoosterRoleRecord(client, {
            ...record,
            roleName: updatedRole.name,
            gradientColors: { first: first.hex, second: second.hex },
            unicodeEmoji: updatedRole.unicodeEmoji || null,
            roleIcon: updatedRole.icon || null,
            updatedAt: Date.now(),
        });
    });
}

function getImageFormat(buffer) {
    if (
        buffer.length >= 8
        && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) return 'image/png';
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    if (
        buffer.length >= 12
        && buffer.toString('ascii', 0, 4) === 'RIFF'
        && buffer.toString('ascii', 8, 12) === 'WEBP'
    ) return 'image/webp';
    return null;
}

export async function readAndValidateRoleIcon(attachment) {
    if (!attachment || !Number.isFinite(attachment.size) || attachment.size <= 0) {
        throw new Error('Attach one PNG, JPEG, or WebP image.');
    }
    if (attachment.size > BOOSTER_ROLE_ICON_MAX_BYTES) {
        throw new Error('Role icons must be 256 KB or smaller.');
    }

    const contentType = String(attachment.contentType ?? '').split(';')[0].toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) {
        throw new Error('Supported role icon formats are PNG, JPEG, and WebP.');
    }

    const url = new URL(attachment.url);
    if (!['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname)) {
        throw new Error('The uploaded file URL is not a valid Discord attachment.');
    }

    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error('Could not download the uploaded image from Discord.');

    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > BOOSTER_ROLE_ICON_MAX_BYTES) {
        throw new Error('Role icons must be 256 KB or smaller.');
    }

    if (!response.body) throw new Error('Could not read the uploaded image from Discord.');
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > BOOSTER_ROLE_ICON_MAX_BYTES) {
            await reader.cancel();
            throw new Error('Role icons must be 256 KB or smaller.');
        }
        chunks.push(Buffer.from(value));
    }
    const buffer = Buffer.concat(chunks, totalBytes);
    if (!buffer.length || buffer.length > BOOSTER_ROLE_ICON_MAX_BYTES) {
        throw new Error('Role icons must be a non-empty image no larger than 256 KB.');
    }
    if (getImageFormat(buffer) !== contentType) {
        throw new Error('The uploaded file contents do not match its PNG, JPEG, or WebP image type.');
    }
    return buffer;
}

export async function uploadBoosterRoleIcon(interaction, attachment) {
    const { guild, user, client } = interaction;
    const requirementError = getBoosterRequirementError(interaction);
    if (requirementError) throw new Error(requirementError);
    requireRoleIconSupport(guild);
    const image = await readAndValidateRoleIcon(attachment);

    await Mutex.runExclusive(getBoosterRoleKey(guild.id, user.id), async () => {
        const record = await getBoosterRoleRecord(client, guild.id, user.id);
        const role = await fetchOwnedRole(guild, record, user.id);
        requireEditableOwnedRole(role, guild);

        const updatedRole = await role.setIcon(image, `Booster custom role icon uploaded by owner ${user.id}`);
        await saveBoosterRoleRecord(client, {
            ...record,
            roleIcon: updatedRole.icon || null,
            roleIconUrl: updatedRole.iconURL({ size: 256 }) || null,
            updatedAt: Date.now(),
        });
    });
}

export async function deleteBoosterRole(interaction) {
    const { guild, user, client } = interaction;
    const requirementError = getBoosterRequirementError(interaction);
    if (requirementError) throw new Error(requirementError);

    return Mutex.runExclusive(getBoosterRoleKey(guild.id, user.id), async () => {
        const record = await getBoosterRoleRecord(client, guild.id, user.id);
        if (!record || record.userId !== user.id || record.guildId !== guild.id) {
            throw new Error('You do not have a custom role to delete.');
        }

        const role = await fetchOwnedRole(guild, record, user.id);
        if (role) {
            requireEditableOwnedRole(role, guild);
            await role.delete(`Booster custom role deleted by owner ${user.id}`);
        }

        const removed = await client.db.delete(getBoosterRoleKey(guild.id, user.id));
        if (!removed) throw new Error('The role was deleted, but its database record could not be cleared.');
    });
}

export async function sendBoosterRoleInfo(interaction) {
    const { guild, user, client } = interaction;
    const record = await getBoosterRoleRecord(client, guild.id, user.id);
    const role = await fetchOwnedRole(guild, record, user.id);
    if (!role || record.userId !== user.id || record.guildId !== guild.id) {
        await interaction.editReply({ content: 'You have not created a custom role yet.' });
        return;
    }

    await interaction.editReply({
        embeds: [buildBoosterRoleInfoEmbed(role, record, `<@${user.id}>`)],
        allowedMentions: { parse: [] },
    });
}

export async function removeBoosterRoleForMember(client, guild, userId, reason) {
    const key = getBoosterRoleKey(guild.id, userId);
    try {
        if (!isPersistentDatabaseReady(client)) return false;
        return await Mutex.runExclusive(key, async () => {
            const record = await client.db.get(key, null);
            if (!record || record.guildId !== guild.id || record.userId !== userId) return false;

            const role = await fetchOwnedRole(guild, record, userId);
            if (role) {
                if (!canBotManageRoles(guild, role)) {
                    throw new Error(`Cannot delete role ${role.id}; check Manage Roles permission and role hierarchy.`);
                }
                await role.delete(reason);
            }

            const removed = await client.db.delete(key);
            if (!removed) throw new Error(`Could not clear custom role record for ${userId}.`);
            return true;
        });
    } catch (error) {
        logger.error(`Failed to remove booster custom role for ${userId} in guild ${guild.id}:`, error);
        return false;
    }
}
