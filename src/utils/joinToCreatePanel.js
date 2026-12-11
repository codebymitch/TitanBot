import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { createEmbed } from './embeds.js';

// Default panel artwork used when a server has not configured its own image.
const DEFAULT_PANEL_IMAGE_URL = 'https://i.supaimg.com/e6a0e633-3e0b-472f-bba3-c79e34b9385b/923420b7-824d-4dca-a84b-53b5672b5f99.png';

const PANEL_ROWS = [
    [
        { id: 'lock', emoji: '🔒', style: ButtonStyle.Secondary },
        { id: 'unlock', emoji: '🔓', style: ButtonStyle.Secondary },
        { id: 'hide', emoji: '🙈', style: ButtonStyle.Secondary },
        { id: 'show', emoji: '👁️', style: ButtonStyle.Secondary },
    ],
    [
        { id: 'name', emoji: '✏️', style: ButtonStyle.Secondary },
        { id: 'status', emoji: '📝', style: ButtonStyle.Secondary },
        { id: 'limit', emoji: '👥', style: ButtonStyle.Secondary },
        { id: 'bitrate', emoji: '🎵', style: ButtonStyle.Secondary },
    ],
    [
        { id: 'trust', emoji: '✅', style: ButtonStyle.Secondary },
        { id: 'invite', emoji: '📨', style: ButtonStyle.Secondary },
        { id: 'block', emoji: '🚫', style: ButtonStyle.Secondary },
        { id: 'unblock', emoji: '♻️', style: ButtonStyle.Secondary },
    ],
    [
        { id: 'kick', emoji: '👢', style: ButtonStyle.Secondary },
        { id: 'claim', emoji: '👑', style: ButtonStyle.Secondary },
        { id: 'transfer', emoji: '🔁', style: ButtonStyle.Secondary },
        { id: 'chat', emoji: '💬', style: ButtonStyle.Secondary },
    ],
    [
        { id: 'reset', emoji: '🔄', style: ButtonStyle.Secondary },
        { id: 'delete', emoji: '🗑️', style: ButtonStyle.Secondary },
        { id: 'info', emoji: 'ℹ️', style: ButtonStyle.Secondary },
    ],
];

/**
 * Build the public control panel message for temporary voice channels.
 * @param {string|null} imageUrl Custom image URL. Falls back to the default artwork when empty.
 * @param {{ buffer: Buffer, name: string }|null} file Uploaded image to embed inline instead of a URL.
 * @returns {{ embeds: import('discord.js').EmbedBuilder[], components: import('discord.js').ActionRowBuilder[], files?: import('discord.js').AttachmentBuilder[] }}
 */
export function createJoinToCreatePanel(imageUrl = null, file = null) {
    const customImage = typeof imageUrl === 'string' ? imageUrl.trim() : '';
    const resolvedImage = customImage.length > 0 ? customImage : DEFAULT_PANEL_IMAGE_URL;

    const embed = createEmbed({
        title: '**ManayVoice Interface**',
        description: 'Manage your temporary voice channel with ease. create, customize, and control your own room',
        color: '#0xD8F4DC',
        image: file ? `attachment://${file.name}` : resolvedImage,
        footer: 'Klaim, transfer, dan reset hanya tersedia untuk temporary room.',
    });

    const components = PANEL_ROWS.map((row) =>
        new ActionRowBuilder().addComponents(
            row.map((button) =>
                new ButtonBuilder()
                    .setCustomId(`jtc-control:${button.id}`)
                    .setEmoji(button.emoji)
                    .setStyle(button.style)
            )
        )
    );

    const payload = {
        embeds: [embed],
        components,
    };

    if (file) {
        payload.files = [new AttachmentBuilder(file.buffer, { name: file.name })];
    }

    return payload;
}

export default createJoinToCreatePanel;
