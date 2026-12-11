import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelSelectMenuBuilder,
    ChannelType,
    EmbedBuilder,
    FileUploadBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    PermissionFlagsBits,
    RoleSelectMenuBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { botConfig, getColor } from '../../../config/bot.js';
import { logger } from '../../../utils/logger.js';
import { logEvent } from '../../../utils/moderation.js';
import { successEmbed, infoEmbed } from '../../../utils/embeds.js';
import { sanitizeInput } from '../../../utils/validation.js';
import { scheduleSay, parseSchedule, formatSchedule } from '../../../handlers/scheduledSay.js';

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

const TOKEN_LENGTH = 16;
const TOKEN_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const MAX_MESSAGE = 2000;
const MAX_TITLE = 256;
const MAX_DESCRIPTION = 4000;
const MAX_FOOTER = 2048;
const MAX_URL = 2048;
const MAX_AUTHOR_NAME = 256;

const COLOR_PRESETS = [
    ['Blurple', '#5865F2'],
    ['Green', '#57F287'],
    ['Yellow', '#FEE75C'],
    ['Fuchsia', '#EB459E'],
    ['Red', '#ED4245'],
    ['Orange', '#E67E22'],
    ['Blue', '#3498DB'],
    ['White', '#FFFFFF'],
];

const EMBED_PARTS = [
    ['author', 'Author'],
    ['title', 'Title and title URL'],
    ['description', 'Description'],
    ['thumbnail', 'Thumbnail'],
    ['image', 'Main image'],
    ['footer', 'Footer and footer icon'],
    ['color', 'Custom embed color'],
    ['timestamp', 'Timestamp on/off'],
    ['field_new', 'Add embed field'],
];

function generateToken() {
    let token = '';
    for (let i = 0; i < TOKEN_LENGTH; i++) {
        token += TOKEN_CHARS.charAt(Math.floor(Math.random() * TOKEN_CHARS.length));
    }
    return token;
}

function truncate(value, max) {
    const text = String(value ?? '');
    return text.length > max ? text.slice(0, max) : text;
}

function isValidHttpUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}

// Placeholder yang sama seperti autoreply: {user}, {username}, {server}, {channel}
function renderTemplate(template, interaction) {
    const author = interaction.user;
    const member = interaction.member;
    const guild = interaction.guild;
    const channel = interaction.channel;
    const replacements = {
        user: `<@${author.id}>`,
        username: member?.displayName || author.globalName || author.username || 'User',
        server: guild?.name || 'Server',
        channel: channel?.name || 'channel',
    };
    return String(template || '').replace(/\{(user|username|server|channel)\}/gi, (_, key) => {
        return replacements[key.toLowerCase()];
    });
}

function readUploadUrl(submitted, id) {
    const files = submitted.fields.fields.get(id)?.attachments;
    const file = files?.first?.() ?? files?.at?.(0);
    return file?.url || null;
}

function updateLogReason(pending) {
    if (pending.responseType === 'embed') {
        const embed = pending.embed || {};
        const hasImage = Boolean(embed.image || embed.thumbnail);
        pending.logReason = embed.description || embed.title || (hasImage ? '[image]' : '');
    } else {
        pending.logReason = pending.message || (pending.textImage?.url ? '[image]' : '');
    }
}

// Susun payload akhir yang akan dikirim. Ping role ditambahkan sebagai mention.
function buildOutgoingPayload(pending, interaction) {
    const pingMention = pending.ping && pending.pingRoleId ? `<@&${pending.pingRoleId}>` : '';
    const allowedMentions = { roles: pingMention ? [pending.pingRoleId] : [] };

    if (pending.responseType === 'embed') {
        const embed = { ...pending.embed };
        if (embed.description) embed.description = renderTemplate(embed.description, interaction);
        const payload = { embeds: [embed], allowedMentions };
        if (pingMention) payload.content = pingMention;
        return payload;
    }

    const content = renderTemplate(pending.message, interaction);
    const payload = { allowedMentions };
    const composed = pingMention ? `${pingMention}\n${content}`.trim() : content;
    if (composed) payload.content = composed;
    if (pending.textImage?.url) payload.embeds = [{ image: { url: pending.textImage.url } }];
    return payload;
}

// ---------------------------------------------------------------------------
// Dashboard components
// ---------------------------------------------------------------------------

// Dropdown "Edit an embed section" + color presets.
function buildPartSelect(token, embed) {
    const options = EMBED_PARTS.map(([value, label]) => ({ label, value }));

    (embed.fields || []).forEach((field, index) => {
        options.push({
            label: `Edit field ${index + 1}`,
            value: `field_edit_${index}`,
        });
    });

    COLOR_PRESETS.forEach(([label, value]) => {
        options.push({ label: `Color: ${label}`, value: `preset_${value.slice(1)}` });
    });

    return new StringSelectMenuBuilder()
        .setCustomId(`saydash_part_${token}`)
        .setPlaceholder('Edit an embed section')
        .addOptions(options.slice(0, 25));
}

function buildComponents(pending) {
    const { token, responseType } = pending;
    const rows = [];

    rows.push(
        new ActionRowBuilder().addComponents(
            new ChannelSelectMenuBuilder()
                .setCustomId(`saydash_channel_${token}`)
                .setPlaceholder(pending.channelId ? 'Change target channel' : 'Choose target channel')
                .addChannelTypes(...TEXT_CHANNEL_TYPES)
                .setMaxValues(1),
        ),
    );

    if (responseType === 'embed') {
        rows.push(new ActionRowBuilder().addComponents(buildPartSelect(token, pending.embed)));
    }

    rows.push(
        new ActionRowBuilder().addComponents(
            new RoleSelectMenuBuilder()
                .setCustomId(`saydash_pingrole_${token}`)
                .setPlaceholder('Choose role to ping (optional)')
                .setMinValues(0)
                .setMaxValues(1),
        ),
    );

    const controlRow = [
        new ButtonBuilder()
            .setCustomId(`saydash_mode_${token}`)
            .setLabel(responseType === 'embed' ? 'Use text' : 'Use embed')
            .setEmoji(responseType === 'embed' ? '📝' : '🖼️')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`saydash_ping_${token}`)
            .setLabel(pending.ping ? 'Ping: on' : 'Ping: off')
            .setEmoji(pending.ping ? '🔔' : '🔕')
            .setStyle(pending.ping ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ];

    if (responseType === 'text') {
        controlRow.push(
            new ButtonBuilder()
                .setCustomId(`saydash_edit_${token}`)
                .setLabel('Edit message')
                .setEmoji('✏️')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId(`saydash_image_${token}`)
                .setLabel(pending.textImage ? 'Image set' : 'Add image')
                .setEmoji('🖼️')
                .setStyle(pending.textImage ? ButtonStyle.Primary : ButtonStyle.Secondary),
        );
    }

    controlRow.push(
        new ButtonBuilder()
            .setCustomId(`saydash_time_${token}`)
            .setLabel('Set time')
            .setEmoji('🕒')
            .setStyle(ButtonStyle.Secondary),
    );
    rows.push(new ActionRowBuilder().addComponents(controlRow));

    const primary = new ButtonBuilder()
        .setCustomId(`saydash_confirm_${token}`)
        .setLabel(pending.sendAt ? '📅 Schedule' : '✅ Send Now')
        .setStyle(ButtonStyle.Success);

    rows.push(
        new ActionRowBuilder().addComponents(
            primary,
            new ButtonBuilder()
                .setCustomId(`saydash_cancel_${token}`)
                .setLabel('Cancel')
                .setEmoji('❌')
                .setStyle(ButtonStyle.Danger),
        ),
    );

    return rows;
}

// ---------------------------------------------------------------------------
// Section modals (embed editing)
// ---------------------------------------------------------------------------

function textRow(customId, label, value, maxLength, style = TextInputStyle.Short, required = false) {
    const input = new TextInputBuilder()
        .setCustomId(customId)
        .setLabel(label)
        .setStyle(style)
        .setMaxLength(maxLength)
        .setRequired(required);

    if (typeof value === 'string' && value.length) {
        input.setValue(value.slice(0, maxLength));
    }

    return new ActionRowBuilder().addComponents(input);
}

function addLabelText(modal, id, label, value, maxLength) {
    const input = new TextInputBuilder()
        .setCustomId(id)
        .setStyle(TextInputStyle.Short)
        .setMaxLength(maxLength)
        .setRequired(false);
    if (typeof value === 'string' && value.length) input.setValue(value.slice(0, maxLength));
    modal.addLabelComponents(
        new LabelBuilder().setLabel(label.slice(0, 45)).setTextInputComponent(input),
    );
}

function addLabelUpload(modal, id, label) {
    const upload = new FileUploadBuilder()
        .setCustomId(id)
        .setMinValues(0)
        .setMaxValues(1)
        .setRequired(false);
    modal.addLabelComponents(
        new LabelBuilder().setLabel(label.slice(0, 45)).setFileUploadComponent(upload),
    );
}

function buildSectionModal(token, part, embed) {
    const modal = new ModalBuilder()
        .setCustomId(`saydash_modal_${token}_${part}`)
        .setTitle('Edit Embed');

    if (part === 'author') {
        modal.addComponents(
            textRow('say_author_name', 'Author name', embed.author?.name, MAX_AUTHOR_NAME),
            textRow('say_author_url', 'Author URL', embed.author?.url, MAX_URL),
            textRow('say_author_icon', 'Author icon URL', embed.author?.iconURL, MAX_URL),
        );
    } else if (part === 'title') {
        modal.addComponents(
            textRow('say_title', 'Title', embed.title, MAX_TITLE),
            textRow('say_title_url', 'Title URL', embed.url, MAX_URL),
        );
    } else if (part === 'description') {
        modal.addComponents(
            textRow('say_description', 'Description', embed.description, MAX_DESCRIPTION, TextInputStyle.Paragraph),
        );
    } else if (part === 'thumbnail' || part === 'image') {
        const isThumb = part === 'thumbnail';
        const currentUrl = isThumb ? embed.thumbnail?.url : embed.image?.url;
        addLabelText(modal, isThumb ? 'say_thumbnail' : 'say_image', isThumb ? 'Thumbnail URL (link)' : 'Image URL (link)', currentUrl, MAX_URL);
        addLabelUpload(modal, isThumb ? 'say_thumbnail_file' : 'say_image_file', isThumb ? 'Upload thumbnail (overrides link)' : 'Upload image (overrides link)');
    } else if (part === 'footer') {
        modal.addComponents(
            textRow('say_footer_text', 'Footer text', embed.footer?.text, MAX_FOOTER),
            textRow('say_footer_icon', 'Footer icon URL', embed.footer?.iconURL, MAX_URL),
        );
    } else if (part === 'color') {
        const currentHex = typeof embed.color === 'number'
            ? `#${embed.color.toString(16).padStart(6, '0')}`
            : '';
        modal.addComponents(
            textRow('say_color', 'Hex color, e.g. #5865F2', currentHex, 7),
        );
    } else if (part === 'field_new' || part.startsWith('field_edit_')) {
        const index = part === 'field_new' ? -1 : Number(part.slice('field_edit_'.length));
        const field = index >= 0 ? (embed.fields?.[index] || {}) : {};
        modal.setTitle(index >= 0 ? `Edit Field ${index + 1}` : 'Add Embed Field');
        modal.addComponents(
            textRow('say_field_name', 'Field name', field.name, 256, TextInputStyle.Short, index < 0),
            textRow('say_field_value', 'Field value', field.value, 1024, TextInputStyle.Paragraph, index < 0),
            textRow('say_field_inline', 'Inline? (true/false)', field.inline ? 'true' : 'false', 5),
        );
    }

    return modal;
}

// Terapkan hasil modal ke objek embed. Return pesan error (string) bila invalid.
function applySectionEdit(submitted, part, embed) {
    const input = id => submitted.fields.getTextInputValue(id)?.trim() || '';

    if (part === 'author') {
        const name = input('say_author_name');
        const url = input('say_author_url');
        const icon = input('say_author_icon');
        if (url && !isValidHttpUrl(url)) return 'Author URL must be a valid http(s) link.';
        if (icon && !isValidHttpUrl(icon)) return 'Author icon URL must be a valid http(s) link.';
        if (name) {
            embed.author = { name };
            if (url) embed.author.url = url;
            if (icon) embed.author.iconURL = icon;
        } else {
            delete embed.author;
        }
    } else if (part === 'title') {
        const title = input('say_title');
        const url = input('say_title_url');
        if (url && !isValidHttpUrl(url)) return 'Title URL must be a valid http(s) link.';
        if (title) embed.title = title;
        else delete embed.title;
        if (url) embed.url = url;
        else delete embed.url;
    } else if (part === 'description') {
        const description = input('say_description');
        if (description) embed.description = description;
        else delete embed.description;
    } else if (part === 'thumbnail' || part === 'image') {
        const isThumb = part === 'thumbnail';
        const link = input(isThumb ? 'say_thumbnail' : 'say_image');
        const uploadUrl = readUploadUrl(submitted, isThumb ? 'say_thumbnail_file' : 'say_image_file');
        if (link && !uploadUrl && !isValidHttpUrl(link)) {
            return `${isThumb ? 'Thumbnail' : 'Image'} URL must be a valid http(s) link.`;
        }
        const url = uploadUrl || link;
        if (url) embed[isThumb ? 'thumbnail' : 'image'] = { url };
        else delete embed[isThumb ? 'thumbnail' : 'image'];
    } else if (part === 'footer') {
        const text = input('say_footer_text');
        const icon = input('say_footer_icon');
        if (icon && !isValidHttpUrl(icon)) return 'Footer icon URL must be a valid http(s) link.';
        if (text) {
            embed.footer = { text };
            if (icon) embed.footer.iconURL = icon;
        } else {
            delete embed.footer;
        }
    } else if (part === 'color') {
        const color = input('say_color');
        if (!/^#[0-9a-fA-F]{6}$/.test(color)) return 'Use a six-digit hex color such as `#5865F2`.';
        embed.color = parseInt(color.slice(1), 16);
    } else if (part === 'field_new' || part.startsWith('field_edit_')) {
        const index = part === 'field_new' ? -1 : Number(part.slice('field_edit_'.length));
        const name = input('say_field_name');
        const value = input('say_field_value');
        const inline = input('say_field_inline').toLowerCase() === 'true';

        if (index < 0 && (!name || !value)) return 'A field needs both a name and a value.';

        if (!embed.fields) embed.fields = [];
        if (index >= 0 && !name && !value) embed.fields.splice(index, 1);
        else if (index >= 0) embed.fields[index] = { name, value, inline };
        else if (embed.fields.length < 25) embed.fields.push({ name, value, inline });
    }

    return null;
}

// ---------------------------------------------------------------------------
// Dashboard entrypoint
// ---------------------------------------------------------------------------

export default {
    async execute(interaction, client) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const token = generateToken();
        const footerText = botConfig.embeds?.footer?.text;
        const defaultChannelId = TEXT_CHANNEL_TYPES.includes(interaction.channel?.type)
            ? interaction.channel.id
            : null;

        // Seluruh state dashboard disimpan di objek pending ini.
        const pending = {
            token,
            guildId: interaction.guildId,
            userId: interaction.user.id,
            channelId: defaultChannelId,
            responseType: 'text',
            message: '',
            textImage: null,
            ping: false,
            pingRoleId: null,
            embed: {
                color: 0x5865f2,
                ...(footerText ? { footer: { text: footerText } } : {}),
            },
            sendAt: null,
            scheduledAtText: null,
            logReason: '',
        };

        const buildPreview = (showPreview) => {
            const isEmbed = pending.responseType === 'embed';
            const channelText = pending.channelId ? `<#${pending.channelId}>` : '**Not set**';
            const pingText = pending.ping
                ? pending.pingRoleId
                    ? `On → <@&${pending.pingRoleId}>`
                    : 'On (no role selected yet)'
                : 'Off';
            const header = new EmbedBuilder()
                .setTitle('📝 Say Dashboard')
                .setColor(getColor('info'))
                .setDescription(
                    [
                        `**Target channel:** ${channelText}`,
                        `**Format:** ${isEmbed ? 'Embed' : 'Text'}`,
                        `**Ping:** ${pingText}`,
                        `**Schedule:** ${pending.sendAt ? pending.scheduledAtText : 'Not set'}`,
                        '',
                        isEmbed
                            ? 'Use the **Edit an embed section** menu to edit parts or pick a color. Switch format, toggle ping, pick a role and time below, then **Send** / **Schedule** or **Cancel**.'
                            : 'Use **✏️ Edit message** to write the content and **🖼️ Add image** to attach an image via link or upload, then **Send** or **Cancel**. Switch to **Use embed** to build an embed instead.',
                    ].join('\n'),
                );

            const embeds = [header];
            if (showPreview) {
                if (isEmbed) {
                    embeds.push(new EmbedBuilder(pending.embed));
                } else {
                    const preview = new EmbedBuilder()
                        .setTitle('Message preview')
                        .setDescription(renderTemplate(pending.message, interaction) || '\u200b')
                        .setColor(getColor('info'));
                    if (pending.textImage?.url) preview.setImage(pending.textImage.url);
                    embeds.push(preview);
                }
            }

            return { embeds, components: buildComponents(pending) };
        };

        const refresh = async (showPreview = false) => {
            await interaction.editReply(buildPreview(showPreview)).catch(() => {});
        };

        await refresh();
        const message = await interaction.fetchReply();

        // Collector diisi setelah handler didefinisikan; handler boleh memanggil
        // collector?.stop('done') saat pesan selesai terkirim/dibatalkan.
        let collector = null;

        const actionOf = customId => customId.slice('saydash_'.length, -(token.length + 1));

        const handleChannel = async item => {
            await item.deferUpdate();
            const channel = item.channels.first();
            if (!channel) return;
            const required = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
            if (pending.responseType === 'embed') required.push(PermissionFlagsBits.EmbedLinks);
            if (!channel.permissionsFor(interaction.guild.members.me)?.has(required)) {
                await item.followUp({
                    content: `I need ${required.join(', ')} in ${channel} to send there.`,
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            pending.channelId = channel.id;
            await refresh();
        };

        const handlePingRole = async item => {
            await item.deferUpdate();
            const role = item.roles.first();
            if (role) {
                pending.pingRoleId = role.id;
                pending.ping = true;
            } else {
                pending.pingRoleId = null;
            }
            await refresh();
        };

        const openSectionModal = async (item, part) => {
            const modal = buildSectionModal(token, part, pending.embed);
            try {
                await item.showModal(modal);
            } catch (error) {
                logger.error('Could not open say embed editor modal:', error);
                if (!item.replied && !item.deferred) {
                    await item.reply({ content: 'Could not open this editor form. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
                }
                return;
            }

            const submitted = await item
                .awaitModalSubmit({
                    filter: result => result.customId === modal.data.custom_id && result.user.id === interaction.user.id,
                    time: 120_000,
                })
                .catch(() => null);
            if (!submitted) return;

            await submitted.deferReply({ flags: MessageFlags.Ephemeral });
            const error = applySectionEdit(submitted, part, pending.embed);
            if (error) {
                await submitted.editReply({ content: error });
                return;
            }
            updateLogReason(pending);
            await submitted.editReply({ embeds: [successEmbed('Saved', 'Your change has been applied.')] }).catch(() => {});
            await refresh(true);
        };

        const handlePart = async item => {
            const value = item.values[0];

            if (value.startsWith('preset_')) {
                await item.deferUpdate();
                pending.embed.color = parseInt(value.slice('preset_'.length), 16);
                updateLogReason(pending);
                await refresh(true);
                return;
            }

            if (value === 'timestamp') {
                await item.deferUpdate();
                if (pending.embed.timestamp) delete pending.embed.timestamp;
                else pending.embed.timestamp = new Date().toISOString();
                updateLogReason(pending);
                await refresh(true);
                return;
            }

            await openSectionModal(item, value);
        };

        const openMessageModal = async item => {
            const modal = new ModalBuilder()
                .setCustomId(`saydash_message_modal_${token}`)
                .setTitle('Edit Message')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('say_message')
                            .setLabel('Message content')
                            .setStyle(TextInputStyle.Paragraph)
                            .setMaxLength(MAX_MESSAGE)
                            .setRequired(false)
                            .setValue(truncate(pending.message, MAX_MESSAGE)),
                    ),
                );

            try {
                await item.showModal(modal);
            } catch (error) {
                logger.error('Could not open say message modal:', error);
                if (!item.replied && !item.deferred) {
                    await item.reply({ content: 'Could not open this editor form. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
                }
                return;
            }

            const submitted = await item
                .awaitModalSubmit({
                    filter: result => result.customId === modal.data.custom_id && result.user.id === interaction.user.id,
                    time: 120_000,
                })
                .catch(() => null);
            if (!submitted) return;

            pending.message = sanitizeInput(submitted.fields.getTextInputValue('say_message') ?? '', MAX_MESSAGE);
            updateLogReason(pending);
            await submitted.reply({ content: 'Message saved.', flags: MessageFlags.Ephemeral }).catch(() => {});
            await refresh(true);
        };

        // Image untuk mode text: bisa lewat link atau upload attachment.
        const openImageModal = async item => {
            const modal = new ModalBuilder()
                .setCustomId(`saydash_img_modal_${token}`)
                .setTitle('Message Image');
            addLabelText(modal, 'say_textimage', 'Image URL (link)', pending.textImage?.url, MAX_URL);
            addLabelUpload(modal, 'say_textimage_file', 'Upload image (overrides link)');

            try {
                await item.showModal(modal);
            } catch (error) {
                logger.error('Could not open say image modal:', error);
                if (!item.replied && !item.deferred) {
                    await item.reply({ content: 'Could not open this editor form. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
                }
                return;
            }

            const submitted = await item
                .awaitModalSubmit({
                    filter: result => result.customId === modal.data.custom_id && result.user.id === interaction.user.id,
                    time: 120_000,
                })
                .catch(() => null);
            if (!submitted) return;

            await submitted.deferReply({ flags: MessageFlags.Ephemeral });
            const link = submitted.fields.getTextInputValue('say_textimage')?.trim() || '';
            const uploadUrl = readUploadUrl(submitted, 'say_textimage_file');
            if (link && !uploadUrl && !isValidHttpUrl(link)) {
                await submitted.editReply({ content: 'Image URL must be a valid http(s) link. Nothing was saved.' });
                return;
            }
            const url = uploadUrl || link;
            pending.textImage = url ? { url } : null;
            updateLogReason(pending);
            await submitted.editReply({
                embeds: [successEmbed('Saved', url ? 'The message image has been set.' : 'The message image has been removed.')],
            }).catch(() => {});
            await refresh(true);
        };

        const openTimeModal = async item => {
            const modal = new ModalBuilder()
                .setCustomId(`saydash_time_modal_${token}`)
                .setTitle('Set Schedule')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('say_time')
                            .setLabel('When? e.g. 8 desember 5.00 PM')
                            .setStyle(TextInputStyle.Short)
                            .setMaxLength(100)
                            .setRequired(true)
                            .setValue(pending.scheduledInput || ''),
                    ),
                );

            try {
                await item.showModal(modal);
            } catch (error) {
                logger.error('Could not open say schedule modal:', error);
                if (!item.replied && !item.deferred) {
                    await item.reply({ content: 'Could not open this editor form. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
                }
                return;
            }

            const submitted = await item
                .awaitModalSubmit({
                    filter: result => result.customId === modal.data.custom_id && result.user.id === interaction.user.id,
                    time: 120_000,
                })
                .catch(() => null);
            if (!submitted) return;

            const raw = submitted.fields.getTextInputValue('say_time')?.trim() || '';
            const sendAt = parseSchedule(raw);
            if (!sendAt) {
                await submitted.reply({
                    content: 'Could not parse the schedule. Try `8 desember 5.00 PM`, `2026-12-08 17:00`, or `8 dec 5pm`.',
                    flags: MessageFlags.Ephemeral,
                }).catch(() => {});
                return;
            }
            if (sendAt.getTime() <= Date.now()) {
                await submitted.reply({ content: 'Scheduled time must be in the future.', flags: MessageFlags.Ephemeral }).catch(() => {});
                return;
            }

            pending.sendAt = sendAt.getTime();
            pending.scheduledAtText = formatSchedule(sendAt);
            pending.scheduledInput = raw;
            await submitted.reply({ content: `Schedule set for **${pending.scheduledAtText}**.`, flags: MessageFlags.Ephemeral }).catch(() => {});
            await refresh();
        };

        const handleSend = async item => {
            if (!pending.channelId) {
                await item.reply({ content: 'Choose a target channel first.', flags: MessageFlags.Ephemeral });
                return;
            }
            if (pending.responseType === 'text' && !pending.message.trim() && !pending.textImage?.url) {
                await item.reply({ content: 'Write a message (**✏️ Edit message**) or add an image (**🖼️ Add image**) first.', flags: MessageFlags.Ephemeral });
                return;
            }

            await item.deferUpdate();
            updateLogReason(pending);
            const payload = buildOutgoingPayload(pending, interaction);

            if (pending.sendAt) {
                pending.payload = payload;
                scheduleSay(pending);
                await interaction.editReply({
                    embeds: [successEmbed('📅 Message Scheduled', `This message will be sent to <#${pending.channelId}> on **${pending.scheduledAtText}**.`)],
                    components: [],
                }).catch(() => {});
                collector?.stop('done');
                return;
            }

            const channel = await client.channels.fetch(pending.channelId).catch(() => null);
            if (!channel) {
                await interaction.editReply({
                    embeds: [infoEmbed('Failed', 'The target channel could not be found.')],
                    components: [],
                }).catch(() => {});
                collector?.stop('done');
                return;
            }

            let sentMessage;
            try {
                sentMessage = await channel.send(payload);
            } catch (error) {
                logger.error('Say dashboard failed to send message:', error);
                await interaction.editReply({
                    embeds: [infoEmbed('Failed', 'I could not send the message. Check my permissions in that channel.')],
                    components: [],
                }).catch(() => {});
                collector?.stop('done');
                return;
            }

            await logEvent({
                client,
                guild: interaction.guild,
                event: {
                    action: pending.responseType === 'embed' ? 'Bot Embed Sent' : 'Bot Message Sent',
                    target: `${channel} (${channel.id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason: pending.logReason.length > 200
                        ? `${pending.logReason.slice(0, 197)}...`
                        : pending.logReason,
                    metadata: {
                        channelId: channel.id,
                        messageId: sentMessage.id,
                        moderatorId: interaction.user.id,
                        responseType: pending.responseType,
                    },
                },
            }).catch(() => {});

            await interaction.editReply({
                embeds: [successEmbed('✅ Message Sent', `Successfully sent to ${channel}. [View message](${sentMessage.url})`)],
                components: [],
            }).catch(() => {});
            collector?.stop('done');
        };

        const handleButton = async item => {
            const action = actionOf(item.customId);

            if (action === 'mode') {
                await item.deferUpdate();
                const nextType = pending.responseType === 'embed' ? 'text' : 'embed';
                if (nextType === 'embed' && !pending.embed.description && pending.message) {
                    pending.embed.description = pending.message;
                }
                pending.responseType = nextType;
                updateLogReason(pending);
                await refresh(true);
                return;
            }

            if (action === 'ping') {
                await item.deferUpdate();
                pending.ping = !pending.ping;
                await refresh();
                return;
            }

            if (action === 'edit') {
                await openMessageModal(item);
                return;
            }

            if (action === 'image') {
                await openImageModal(item);
                return;
            }

            if (action === 'time') {
                await openTimeModal(item);
                return;
            }

            if (action === 'confirm') {
                await handleSend(item);
                return;
            }

            if (action === 'cancel') {
                await item.update({
                    embeds: [infoEmbed('❌ Cancelled', 'The message was not sent.')],
                    components: [],
                }).catch(() => {});
                collector?.stop('done');
                return;
            }

            if (!item.replied && !item.deferred) await item.deferUpdate();
        };

        collector = message.createMessageComponentCollector({
            filter: item =>
                item.user.id === interaction.user.id &&
                item.customId.startsWith('saydash_') &&
                item.customId.endsWith(`_${token}`),
            time: 14 * 60_000,
        });

        collector.on('collect', async item => {
            try {
                if (item.isChannelSelectMenu()) await handleChannel(item);
                else if (item.isRoleSelectMenu()) await handlePingRole(item);
                else if (item.isStringSelectMenu()) await handlePart(item);
                else if (item.isButton()) await handleButton(item);
                else if (!item.replied && !item.deferred) await item.deferUpdate();
            } catch (error) {
                logger.error(`Say dashboard component failed (${item.customId}):`, error);
                const payload = { content: 'Something went wrong with that action. Please try again.', flags: MessageFlags.Ephemeral };
                if (item.replied || item.deferred) await item.followUp(payload).catch(() => {});
                else await item.reply(payload).catch(() => {});
            }
        });

        collector.on('ignore', item => {
            if (item.isRepliable?.() && !item.replied && !item.deferred) {
                item.reply({ content: 'Only the person who opened this dashboard can use it.', flags: MessageFlags.Ephemeral }).catch(() => {});
            }
        });

        collector.on('end', async (_collected, reason) => {
            // Hanya tampilkan pesan kedaluwarsa kalau collector berhenti karena
            // waktu habis — bukan karena sudah dikirim/dibatalkan.
            if (reason !== 'time') return;
            await interaction
                .editReply({ content: 'This dashboard has expired. Run `/say` again to keep going.', components: [] })
                .catch(() => {});
        });
    },
};
