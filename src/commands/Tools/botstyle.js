import {
    MessageFlags,
    PermissionFlagsBits,
    Routes,
    SlashCommandBuilder,
} from 'discord.js';
import { logger } from '../../utils/logger.js';

const FONTS = {
    default: { id: 11, label: 'Default' },
    tempo: { id: 1, label: 'Tempo' },
    sakura: { id: 3, label: 'Sakura' },
    jellybean: { id: 4, label: 'Jellybean' },
    modern: { id: 6, label: 'Modern' },
    medieval: { id: 7, label: 'Medieval' },
    '8bit': { id: 8, label: '8-bit' },
    vampyre: { id: 10, label: 'Vampyre' },
};

const EFFECTS = {
    none: { id: 0, label: 'Tanpa efek', colors: 0 },
    solid: { id: 1, label: 'Solid', colors: 1 },
    gradient: { id: 2, label: 'Gradient', colors: 2 },
    neon: { id: 3, label: 'Neon', colors: 1 },
    toon: { id: 4, label: 'Toon', colors: 1 },
    pop: { id: 5, label: 'Pop', colors: 1 },
    glow: { id: 6, label: 'Glow', colors: 1 },
};

function parseHex(value) {
    const match = String(value ?? '').trim().match(/^#?([0-9a-f]{6})$/i);
    return match ? Number.parseInt(match[1], 16) : null;
}

const data = new SlashCommandBuilder()
    .setName('botstyle')
    .setDescription('Atur gaya nama tampilan bot (display name style) di server ini')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(option => option
        .setName('font')
        .setDescription('Pilih font gaya nama')
        .setRequired(false)
        .addChoices(...Object.entries(FONTS).map(([value, { label }]) => ({ name: label, value }))))
    .addStringOption(option => option
        .setName('effect')
        .setDescription('Pilih efek warna nama')
        .setRequired(false)
        .addChoices(...Object.entries(EFFECTS).map(([value, { label }]) => ({ name: label, value }))))
    .addStringOption(option => option
        .setName('color1')
        .setDescription('Warna pertama (HEX, contoh: FF2E63)')
        .setRequired(false))
    .addStringOption(option => option
        .setName('color2')
        .setDescription('Warna kedua untuk Gradient (HEX, contoh: 8B17E4)')
        .setRequired(false))
    .addBooleanOption(option => option
        .setName('reset')
        .setDescription('Kembalikan nama bot ke gaya default')
        .setRequired(false));

export default {
    slashOnly: true,
    data,

    async execute(interaction) {
        if (!interaction.guild) {
            await interaction.reply({
                content: '⚠️ Perintah ini hanya dapat digunakan di dalam server.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        const reset = interaction.options.getBoolean('reset') ?? false;
        const fontKey = interaction.options.getString('font');
        const effectKey = interaction.options.getString('effect');
        const color1Raw = interaction.options.getString('color1');
        const color2Raw = interaction.options.getString('color2');

        const body = {};

        if (reset) {
            body.display_name_font_id = FONTS.default.id;
            body.display_name_effect_id = EFFECTS.none.id;
            body.display_name_colors = [];
        } else {
            if (fontKey) {
                body.display_name_font_id = FONTS[fontKey]?.id;
            }
            if (effectKey) {
                const effect = EFFECTS[effectKey];
                body.display_name_effect_id = effect.id;
                if (effect.colors === 0) {
                    body.display_name_colors = [];
                }
            }

            const colors = [];
            if (color1Raw) {
                const c1 = parseHex(color1Raw);
                if (c1 === null) {
                    await interaction.reply({
                        content: '🎨 Warna pertama tidak valid. Gunakan 6 digit HEX, contoh `FF2E63`.',
                        flags: MessageFlags.Ephemeral,
                    });
                    return;
                }
                colors.push(c1);
            }
            if (color2Raw) {
                const c2 = parseHex(color2Raw);
                if (c2 === null) {
                    await interaction.reply({
                        content: '🎨 Warna kedua tidak valid. Gunakan 6 digit HEX, contoh `8B17E4`.',
                        flags: MessageFlags.Ephemeral,
                    });
                    return;
                }
                colors.push(c2);
            }
            if (colors.length > 0) {
                body.display_name_colors = colors;
            }
        }

        if (Object.keys(body).length === 0) {
            await interaction.reply({
                content: '⚠️ Pilih setidaknya satu opsi: font, effect, color1, color2, atau reset.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            await interaction.client.rest.patch(
                Routes.guildMember(interaction.guild.id, '@me'),
                { body },
            );

            const fontLabel = body.display_name_font_id !== undefined
                ? Object.values(FONTS).find(f => f.id === body.display_name_font_id)?.label ?? 'Default'
                : '(tetap)';
            const effectLabel = body.display_name_effect_id !== undefined
                ? Object.values(EFFECTS).find(e => e.id === body.display_name_effect_id)?.label ?? 'Tanpa efek'
                : '(tetap)';
            const colorsLabel = body.display_name_colors && body.display_name_colors.length > 0
                ? body.display_name_colors.map(c => `#${c.toString(16).padStart(6, '0').toUpperCase()}`).join(' → ')
                : 'default';

            await interaction.editReply({
                content: `✅ Gaya nama bot di server ini diperbarui.\n` +
                    `• Font: **${fontLabel}**\n` +
                    `• Efek: **${effectLabel}**\n` +
                    `• Warna: \`${colorsLabel}\`\n\n` +
                    `Pastikan opsi **Display Name Styles** diaktifkan di Pengaturan Aksesibilitas Discord kamu untuk melihat efeknya.`,
                allowedMentions: { parse: [] },
            });
        } catch (error) {
            logger.error('Failed to update bot display name style:', error);
            await interaction.editReply({
                content: `⚠️ Gagal memperbarui gaya nama bot. ${error.message || 'Coba lagi nanti.'}`,
            });
        }
    },
};
