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

function formatRoleColor(value) {
    return Number.isInteger(value) && value >= 0
        ? `#${value.toString(16).padStart(6, '0').toUpperCase()}`
        : null;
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
        .setTitle('🌙 MANAY — BOOSTER CUSTOM ROLE')
        .setDescription([
            '🌙 Buat dan kelola role personal khusus Server Booster.',
            '',
            '🚀 **Create Role** — Buat role dengan nama dan warna pilihanmu.',
            '🎨 **Edit Role** — Ubah nama, warna, dan emoji.',
            '🖼️ **Upload Icon** — Pasang gambar role langsung melalui tombol.',
            '🗑️ **Delete Role** — Hapus custom role sendiri.',
            'ℹ️ **Info Role** — Lihat informasi custom role milikmu.',
            '',
            '🌈 Server tanpa Enhanced Role Styles memakai satu warna HEX solid. Jika tersedia, dua warna HEX diterapkan sebagai Gradient asli.',
            '😀 Emoji pada role memerlukan dukungan **Discord Role Icons**.',
            '🖼️ Ikon gambar memerlukan dukungan **Discord Role Icons**.',
            '⬆️ Role baru ditempatkan setinggi mungkin, tepat di bawah role tertinggi bot.',
        ].join('\n'))
        .setFooter({ text: 'Manay • Booster Custom Role System' })
        .setTimestamp();
}

export function buildBoosterRoleTutorialEmbed() {
    return new EmbedBuilder()
        .setColor(getColor('primary'))
        .setTitle('📖 TUTORIAL — CUSTOM ROLE')
        .setDescription([
            '🚀 **1. Membuat custom role**',
            '➡️ Tekan **Create Role**, lalu isi nama role dan warna HEX.',
            '🎨 Tanpa Enhanced Role Styles, isi satu warna untuk role solid. Jika server mendukungnya, isi dua warna untuk gradient, contoh `F47FFF` dan `8B5CF6`.',
            '😀 Emoji Unicode pada role memerlukan dukungan Discord Role Icons.',
            '⬆️ Role baru ditempatkan tepat di bawah role tertinggi bot agar berada di bagian atas daftar role.',
            '',
            '🎨 **2. Mengatur warna**',
            '🌈 Enhanced Role Styles aktif: bot menerapkan dua warna sebagai Gradient asli. Tanpa fitur tersebut: bot memakai satu warna solid.',
            '',
            '🖌️ **3. Mengubah custom role**',
            '➡️ Tekan **Edit Role** untuk mengganti nama, warna, atau emoji Unicode.',
            '',
            '🖼️ **4. Memasang gambar role**',
            '➡️ Tekan **Upload Icon**, pilih gambar pada formulir, lalu tekan **Kirim**. Fitur ini memerlukan dukungan Role Icons dari Discord.',
            '',
            '🗑️ **5. Menghapus custom role**',
            '➡️ Tekan **Delete Role** dan konfirmasi untuk menghapus role milikmu.',
            '',
            '📌 **Ketentuan**',
            '✅ Hanya Server Booster aktif yang dapat menggunakan fitur ini.',
            '👤 Setiap booster hanya dapat memiliki satu custom role.',
            '🚀 Saat status boost berakhir atau kamu keluar dari server, custom role otomatis dihapus.',
            '🛡️ Gunakan nama, emoji, dan gambar yang sesuai dengan peraturan server.',
        ].join('\n'))
        .setFooter({ text: 'MANAY • Booster Custom Role' });
}

export function buildBoosterRoleInfoEmbed(role, record, owner) {
    const firstColor = role.colors?.primaryColor ?? role.color;
    const secondColor = role.colors?.secondaryColor;
    const firstHex = formatRoleColor(firstColor) || 'Tidak diatur';
    const secondHex = formatRoleColor(secondColor) || 'Tidak diatur';
    const roleIcon = role.iconURL({ size: 256 });
    const colorFields = Number.isInteger(secondColor)
        ? [
            { name: '🎨 Warna Gradient 1', value: `\`${firstHex}\``, inline: true },
            { name: '🌈 Warna Gradient 2', value: `\`${secondHex}\``, inline: true },
        ]
        : [{ name: '🔵 Warna Role', value: `\`${firstHex}\``, inline: true }];

    const embed = new EmbedBuilder()
        .setColor(Number.isInteger(firstColor) ? firstColor : getColor('primary'))
        .setTitle('ℹ️ Informasi Custom Role')
        .setDescription(`Role personal milik ${owner}.`)
        .addFields(
            { name: '🏷️ Nama Role', value: `\`${role.name}\``, inline: true },
            { name: '🆔 ID Role', value: `\`${role.id}\``, inline: true },
            { name: '👤 Pemilik Role', value: `<@${record.userId}>`, inline: true },
            ...colorFields,
            { name: '😀 Emoji Role', value: role.unicodeEmoji || 'Tidak diatur', inline: true },
            { name: '🖼️ Ikon Role', value: roleIcon ? `[Lihat ikon](${roleIcon})` : 'Tidak diatur', inline: true },
            { name: '📅 Tanggal Dibuat', value: `<t:${Math.floor(role.createdTimestamp / 1000)}:F>`, inline: true },
        )
        .setFooter({ text: `Dibuat ${new Date(record.createdAt).toLocaleDateString('id-ID')}` });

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
        throw new Error('⚠️ Penyimpanan PostgreSQL sedang tidak tersedia. Fitur custom role dinonaktifkan sementara.');
    }

    return client.db.get(getBoosterRoleKey(guildId, userId), null);
}

async function saveBoosterRoleRecord(client, record) {
    if (!isPersistentDatabaseReady(client)) {
        throw new Error('⚠️ Penyimpanan PostgreSQL sedang tidak tersedia. Perubahan role belum tersimpan.');
    }

    const saved = await client.db.set(getBoosterRoleKey(record.guildId, record.userId), record);
    if (!saved) throw new Error('⚠️ Custom role tidak dapat disimpan ke database.');
}

export async function fetchOwnedRole(guild, record, userId) {
    if (!record || record.guildId !== guild.id || record.userId !== userId || !record.roleId) return null;
    return guild.roles.cache.get(record.roleId)
        || await guild.roles.fetch(record.roleId).catch(() => null);
}

export function getBoosterRequirementError(interaction, { requireManageRoles = true } = {}) {
    if (!interaction.guild || !interaction.member) return '⚠️ Fitur ini hanya dapat digunakan di dalam server.';
    if (!isActiveBooster(interaction.member)) return '🚀 Fitur ini hanya tersedia untuk Server Booster aktif.';
    if (!isPersistentDatabaseReady(interaction.client)) {
        return '⚠️ Database PostgreSQL sedang tidak tersedia. Coba lagi setelah koneksi pulih.';
    }
    if (requireManageRoles && !canBotManageRoles(interaction.guild)) {
        return '⚠️ Bot memerlukan izin **Manage Roles** untuk mengelola custom role.';
    }
    return null;
}

function requireRoleIconSupport(guild) {
    if (!areRoleIconsSupported(guild)) {
        throw new Error('🖼️ Server ini belum mendukung Discord Role Icons.');
    }
}

function requireEditableOwnedRole(role, guild) {
    if (!role) throw new Error('⚠️ Custom role milikmu tidak ditemukan. Buat role baru melalui panel.');
    if (!canBotManageRoles(guild, role)) {
        throw new Error('⚠️ Bot tidak dapat mengelola role ini. Pindahkan role tertinggi bot ke atas custom role dan berikan izin **Manage Roles**.');
    }
}

export async function createBoosterRole(interaction, { name, firstColor, secondColor, color, emoji }) {
    const { guild, user, client } = interaction;
    const requirementError = getBoosterRequirementError(interaction);
    if (requirementError) throw new Error(requirementError);

    const usesGradient = isGradientStyleSupported(guild);
    const first = parseHexColor(usesGradient ? firstColor : color);
    const second = usesGradient ? parseHexColor(secondColor) : null;
    if (!first || (usesGradient && !second)) {
        throw new Error(usesGradient
            ? '🎨 Masukkan dua warna HEX yang valid (6 digit), contoh `F47FFF` dan `8B5CF6`.'
            : '🎨 Masukkan satu warna HEX yang valid (6 digit), contoh `3498DB`.');
    }

    const cleanName = String(name ?? '').trim();
    if (!cleanName || cleanName.length > 100) throw new Error('🏷️ Nama role harus berisi 1 sampai 100 karakter.');

    const cleanEmoji = String(emoji ?? '').trim();
    if (cleanEmoji && !isUnicodeEmoji(cleanEmoji)) {
        throw new Error('😀 Masukkan satu emoji Unicode yang valid.');
    }
    if (cleanEmoji) requireRoleIconSupport(guild);

    const botHighestPosition = guild.members?.me?.roles?.highest?.position;
    const targetRolePosition = botHighestPosition - 1;
    if (!Number.isInteger(targetRolePosition) || targetRolePosition < 1) {
        throw new Error('⚠️ Pindahkan role tertinggi bot lebih tinggi agar custom role bisa ditempatkan di bagian atas.');
    }

    return Mutex.runExclusive(getBoosterRoleKey(guild.id, user.id), async () => {
        const existing = await getBoosterRoleRecord(client, guild.id, user.id);
        if (existing) {
            const existingRole = await fetchOwnedRole(guild, existing, user.id);
            if (existingRole) throw new Error('⚠️ Kamu sudah memiliki custom role. Gunakan **Edit Role** atau **Delete Role**.');
            await client.db.delete(getBoosterRoleKey(guild.id, user.id));
        }

        let role;
        try {
            const roleOptions = {
                name: cleanName,
                permissions: [],
                hoist: false,
                mentionable: false,
                reason: `Booster custom role for ${user.id}`,
            };
            if (usesGradient) {
                roleOptions.colors = { primaryColor: first.value, secondaryColor: second.value };
            } else {
                roleOptions.color = first.value;
            }
            if (cleanEmoji) roleOptions.unicodeEmoji = cleanEmoji;
            role = await guild.roles.create(roleOptions);
            role = await role.setPosition(targetRolePosition, {
                reason: `Place booster custom role below bot hierarchy for ${user.id}`,
            });

            requireEditableOwnedRole(role, guild);
            const member = await guild.members.fetch({ user: user.id, force: true });
            if (!isActiveBooster(member)) {
                throw new Error('🚀 Status boost-mu berakhir sebelum role selesai dibuat.');
            }
            await member.roles.add(role, 'Assign personal booster custom role');

            const record = {
                userId: user.id,
                guildId: guild.id,
                roleId: role.id,
                roleName: role.name,
                roleColor: usesGradient ? null : first.hex,
                gradientColors: usesGradient ? { first: first.hex, second: second.hex } : null,
                unicodeEmoji: role.unicodeEmoji || null,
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

export async function editBoosterRole(interaction, { name, firstColor, secondColor, color, emoji }) {
    const { guild, user, client } = interaction;
    const requirementError = getBoosterRequirementError(interaction);
    if (requirementError) throw new Error(requirementError);

    const requestedName = String(name ?? '').trim();
    const requestedFirstColor = String(firstColor ?? '').trim();
    const requestedSecondColor = String(secondColor ?? '').trim();
    const requestedColor = String(color ?? '').trim();
    const usesGradient = isGradientStyleSupported(guild);
    const cleanEmoji = String(emoji ?? '').trim();
    const clearsEmoji = ['none', 'hapus'].includes(cleanEmoji.toLowerCase());
    if (cleanEmoji && !clearsEmoji && !isUnicodeEmoji(cleanEmoji)) {
        throw new Error('😀 Masukkan satu emoji Unicode, kosongkan untuk mempertahankan emoji saat ini, atau ketik `HAPUS` untuk menghapusnya.');
    }

    await Mutex.runExclusive(getBoosterRoleKey(guild.id, user.id), async () => {
        const record = await getBoosterRoleRecord(client, guild.id, user.id);
        const role = await fetchOwnedRole(guild, record, user.id);
        requireEditableOwnedRole(role, guild);

        const cleanName = requestedName || role.name;
        if (!cleanName || cleanName.length > 100) throw new Error('🏷️ Nama role harus berisi 1 sampai 100 karakter.');

        const editOptions = {
            name: cleanName,
            reason: `Booster custom role edited by owner ${user.id}`,
        };
        let colorUpdate = null;
        if (usesGradient && (requestedFirstColor || requestedSecondColor)) {
            const currentFirstColor = Number.isInteger(role.colors?.primaryColor)
                ? parseHexColor(role.colors.primaryColor.toString(16).padStart(6, '0'))
                : parseHexColor(record.gradientColors?.first || record.roleColor);
            const currentSecondColor = Number.isInteger(role.colors?.secondaryColor)
                ? parseHexColor(role.colors.secondaryColor.toString(16).padStart(6, '0'))
                : parseHexColor(record.gradientColors?.second);
            const first = requestedFirstColor ? parseHexColor(requestedFirstColor) : currentFirstColor;
            const second = requestedSecondColor ? parseHexColor(requestedSecondColor) : currentSecondColor;
            if (!first || !second) {
                throw new Error('🎨 Masukkan dua warna HEX yang valid (6 digit), contoh `F47FFF` dan `8B5CF6`.');
            }
            editOptions.colors = { primaryColor: first.value, secondaryColor: second.value };
            colorUpdate = { type: 'gradient', first: first.hex, second: second.hex };
        } else if (!usesGradient && requestedColor) {
            const solid = parseHexColor(requestedColor);
            if (!solid) throw new Error('🎨 Masukkan satu warna HEX yang valid (6 digit), contoh `3498DB`.');
            editOptions.color = solid.value;
            colorUpdate = { type: 'solid', color: solid.hex };
        }
        if (cleanEmoji) {
            requireRoleIconSupport(guild);
            editOptions.unicodeEmoji = clearsEmoji ? null : cleanEmoji;
        }
        const updatedRole = await role.edit(editOptions);

        const updatedRecord = {
            ...record,
            roleName: updatedRole.name,
            unicodeEmoji: updatedRole.unicodeEmoji || null,
            roleIcon: updatedRole.icon || null,
            updatedAt: Date.now(),
        };
        if (colorUpdate?.type === 'gradient') {
            updatedRecord.roleColor = null;
            updatedRecord.gradientColors = { first: colorUpdate.first, second: colorUpdate.second };
        } else if (colorUpdate?.type === 'solid') {
            updatedRecord.roleColor = colorUpdate.color;
            updatedRecord.gradientColors = null;
        }
        await saveBoosterRoleRecord(client, updatedRecord);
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
        throw new Error('🖼️ Lampirkan satu gambar PNG, JPEG, atau WebP.');
    }
    if (attachment.size > BOOSTER_ROLE_ICON_MAX_BYTES) {
        throw new Error('🖼️ Ukuran ikon role maksimal 256 KB.');
    }

    const contentType = String(attachment.contentType ?? '').split(';')[0].toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) {
        throw new Error('🖼️ Format ikon yang didukung: PNG, JPEG, dan WebP.');
    }

    const url = new URL(attachment.url);
    if (!['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname)) {
        throw new Error('⚠️ Tautan file yang diunggah bukan lampiran Discord yang valid.');
    }

    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error('⚠️ Gambar yang diunggah tidak dapat diunduh dari Discord.');

    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > BOOSTER_ROLE_ICON_MAX_BYTES) {
        throw new Error('🖼️ Ukuran ikon role maksimal 256 KB.');
    }

    if (!response.body) throw new Error('⚠️ File gambar dari Discord tidak dapat dibaca.');
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > BOOSTER_ROLE_ICON_MAX_BYTES) {
            await reader.cancel();
            throw new Error('🖼️ Ukuran ikon role maksimal 256 KB.');
        }
        chunks.push(Buffer.from(value));
    }
    const buffer = Buffer.concat(chunks, totalBytes);
    if (!buffer.length || buffer.length > BOOSTER_ROLE_ICON_MAX_BYTES) {
        throw new Error('🖼️ Ikon harus berupa gambar yang tidak kosong dan berukuran maksimal 256 KB.');
    }
    if (getImageFormat(buffer) !== contentType) {
        throw new Error('⚠️ Isi file tidak sesuai dengan format gambar PNG, JPEG, atau WebP.');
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
            throw new Error('ℹ️ Kamu belum memiliki custom role untuk dihapus.');
        }

        const role = await fetchOwnedRole(guild, record, user.id);
        if (role) {
            requireEditableOwnedRole(role, guild);
            await role.delete(`Booster custom role deleted by owner ${user.id}`);
        }

        const removed = await client.db.delete(getBoosterRoleKey(guild.id, user.id));
        if (!removed) throw new Error('⚠️ Role sudah dihapus, tetapi datanya gagal dibersihkan dari database.');
    });
}

export async function sendBoosterRoleInfo(interaction) {
    const { guild, user, client } = interaction;
    const record = await getBoosterRoleRecord(client, guild.id, user.id);
    const role = await fetchOwnedRole(guild, record, user.id);
    if (!role || record.userId !== user.id || record.guildId !== guild.id) {
        await interaction.editReply({ content: 'ℹ️ Kamu belum membuat custom role.' });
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
