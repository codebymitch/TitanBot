// Unified Welcome Dashboard for `/welcome dashboard`.
//
// One message drives the whole system:
//   main menu  -> Welcome / Goodbye / Ban / Booster / General / Statistics / Refresh
//   feature    -> full embed + text editor (channel, format, every embed section)
//   general    -> default color/footer/author/timestamp/language/manager role,
//                 reset all, export and import
//   statistics -> how many greet messages were sent
//
// All state is kept in a single per-guild config record (see utils/greetConfig.js)
// so nothing is lost on restart, and each guild is fully independent.

import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelSelectMenuBuilder,
    ChannelType,
    ComponentType,
    EmbedBuilder,
    FileUploadBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    RoleSelectMenuBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { getColor } from '../../../config/bot.js';
import { logger } from '../../../utils/logger.js';
import { botHasPermission } from '../../../utils/permissionGuard.js';
import { fetchAttachmentImage } from '../../../utils/attachmentImage.js';
import { createDefaultGreetFeature, renderGreetPayload } from '../../../utils/greetMessages.js';
import {
    GREET_KIND_META,
    GREET_KINDS,
    LANGUAGES,
    countActiveFeatures,
    exportGreetConfig,
    getGreetConfig,
    importGreetConfig,
    resetGreetConfig,
    saveGreetFeature,
    saveGreetGeneral,
} from '../../../utils/greetConfig.js';
import { PLACEHOLDER_GROUPS } from '../../../utils/greetPlaceholders.js';

const PREFIX = 'wdash_';
const COLLECTOR_MS = 14 * 60_000;

const COLORS = [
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
    ['author', 'Author (name & URL)'],
    ['author_icon', 'Author icon'],
    ['title', 'Title & title URL'],
    ['description', 'Description'],
    ['thumbnail', 'Thumbnail'],
    ['image', 'Image banner'],
    ['footer', 'Footer & footer icon'],
    ['color', 'Custom color'],
    ['timestamp', 'Timestamp on / off'],
    ['field_new', 'Add embed field'],
    ['field_manager', 'Manage embed fields'],
];

const BAN_TOGGLES = [
    ['ban_show_moderator', 'Ban: show moderator'],
    ['ban_show_reason', 'Ban: show reason'],
    ['ban_show_id', 'Ban: show member ID'],
    ['ban_show_date', 'Ban: show date'],
    ['ban_show_guild', 'Ban: show server'],
];

const GENERAL_ITEMS = [
    ['general_color', 'Default embed color'],
    ['general_footer', 'Default footer text'],
    ['general_author', 'Default author name'],
    ['general_author_icon', 'Default author icon URL'],
    ['general_timestamp', 'Default timestamp'],
    ['general_language', 'Message language'],
    ['general_manager_role', 'Manager role (extra access)'],
];

function row(...components) {
    return new ActionRowBuilder().addComponents(...components);
}

function statusBadge(enabled) {
    return enabled ? '🟢 ON' : '🔴 OFF';
}

// ---------------------------------------------------------------------------
// Main dashboard
// ---------------------------------------------------------------------------

function buildMainEmbed(config, guild) {
    const active = countActiveFeatures(config);
    const featureLines = GREET_KINDS.map(kind => {
        const meta = GREET_KIND_META[kind];
        const feature = config[kind];
        const channel = feature?.channelId ? `<#${feature.channelId}>` : '`not set`';
        return `${meta.emoji} **${meta.label}** — ${statusBadge(feature?.enabled)} · ${channel}`;
    });

    return new EmbedBuilder()
        .setTitle('👋 Welcome Dashboard')
        .setDescription(
            [
                `Configure welcome, goodbye, ban and booster messages for **${guild.name}**.`,
                'Each feature is independent. Pick a feature below to edit its message, embed and channel.',
            ].join('\n'),
        )
        .setColor(getColor(config.general?.color || 'primary'))
        .addFields(
            { name: 'Features', value: featureLines.join('\n'), inline: false },
            { name: 'Active configurations', value: `${active} / ${GREET_KINDS.length}`, inline: true },
            { name: 'Server', value: guild.name, inline: true },
            { name: 'Manager role', value: config.general?.managerRoleId ? `<@&${config.general.managerRoleId}>` : '`Administrators only`', inline: true },
        )
        .setFooter({ text: 'Welcome Dashboard • closes after 14 minutes of inactivity' });
}

function buildMainComponents(config, guildId) {
    const featureButton = kind => {
        const meta = GREET_KIND_META[kind];
        const enabled = config[kind]?.enabled;
        return new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_open_${kind}_${guildId}`)
            .setLabel(meta.label)
            .setEmoji(meta.emoji)
            .setStyle(enabled ? ButtonStyle.Success : ButtonStyle.Secondary);
    };

    return [
        row(...GREET_KINDS.map(featureButton)),
        row(
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_view_general_${guildId}`)
                .setLabel('General')
                .setEmoji('⚙️')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_view_stats_${guildId}`)
                .setLabel('Statistics')
                .setEmoji('📊')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_view_placeholders_${guildId}`)
                .setLabel('Placeholders')
                .setEmoji('🏷️')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_refresh_${guildId}`)
                .setLabel('Refresh')
                .setEmoji('🔄')
                .setStyle(ButtonStyle.Secondary),
        ),
    ];
}

// ---------------------------------------------------------------------------
// Feature editor
// ---------------------------------------------------------------------------

function buildFeatureEmbed(kind, feature, guild) {
    const meta = GREET_KIND_META[kind];
    const channel = feature.channelId ? `<#${feature.channelId}>` : '`not set`';
    const lines = [
        `Editing **${meta.label}** for **${guild.name}**.`,
        `Status: **${feature.enabled ? 'Enabled' : 'Disabled'}** · Format: **${feature.type === 'embed' ? 'Embed' : 'Text'}**`,
        `Destination: ${channel}`,
    ];
    if (kind === 'ban') {
        lines.push(`Public channel: ${feature.publicChannelId ? `<#${feature.publicChannelId}>` : '`not set`'}`);
    }
    if (feature.type === 'embed') {
        lines.push('Use the sections menu to edit each part of the embed, then Save.');
    } else {
        lines.push('Use "Edit message" to change the plain-text message, then Save.');
    }

    const embed = new EmbedBuilder()
        .setTitle(`${meta.emoji} ${meta.label} Settings`)
        .setDescription(lines.join('\n'))
        .setColor(getColor(feature.embed?.color || 'info'))
        .setFooter({ text: 'Welcome Dashboard • changes save automatically' });

    if (kind !== 'ban') {
        embed.addFields({
            name: 'Placeholders',
            value: '`{user.mention}` `{user.name}` `{server.name}` `{server.membercount}` `{date}`',
        });
    } else {
        embed.addFields({
            name: 'Placeholders',
            value: '`{user.mention}` `{moderator}` `{reason}` `{ban.date}` `{server.name}`',
        });
    }

    return embed;
}

function buildPartsSelect(kind, guildId) {
    const options = EMBED_PARTS.map(([value, label]) => ({ label, value }));
    for (const [label, hex] of COLORS) {
        options.push({ label: `Color: ${label}`, value: `colorpreset_${hex.slice(1)}` });
    }
    if (kind === 'ban') {
        for (const [value, label] of BAN_TOGGLES) options.push({ label, value });
    }
    return new StringSelectMenuBuilder()
        .setCustomId(`${PREFIX}part_${guildId}`)
        .setPlaceholder('Edit an embed section')
        .addOptions(options.slice(0, 25));
}

function channelSelect(customId, placeholder, currentId) {
    return new ChannelSelectMenuBuilder()
        .setCustomId(customId)
        .setPlaceholder(currentId ? `${placeholder} (current: #${currentId})` : placeholder)
        .addChannelTypes(ChannelType.GuildText)
        .setMaxValues(1);
}

function buildFeatureComponents(kind, feature, guildId) {
    const components = [];

    if (kind === 'ban') {
        components.push(
            row(channelSelect(`${PREFIX}channel_${guildId}`, 'Set log channel', feature.channelId)),
            row(channelSelect(`${PREFIX}public_${guildId}`, 'Set public channel', feature.publicChannelId)),
        );
    } else {
        components.push(row(channelSelect(`${PREFIX}channel_${guildId}`, 'Set destination channel', feature.channelId)));
    }

    if (feature.type === 'embed') {
        components.push(row(buildPartsSelect(kind, guildId)));
    }

    const controls = [
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_toggle_${guildId}`)
            .setLabel(feature.enabled ? 'Disable' : 'Enable')
            .setEmoji(feature.enabled ? '⛔' : '✅')
            .setStyle(feature.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_mode_${guildId}`)
            .setLabel(feature.type === 'embed' ? 'Use text' : 'Use embed')
            .setEmoji(feature.type === 'embed' ? '📝' : '🖼️')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_ping_${guildId}`)
            .setLabel(feature.ping ? 'Ping: on' : 'Ping: off')
            .setEmoji(feature.ping ? '🔔' : '🔕')
            .setStyle(feature.ping ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ];

    if (feature.type === 'text') {
        controls.push(
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_text_${guildId}`)
                .setLabel('Edit message')
                .setEmoji('✏️')
                .setStyle(ButtonStyle.Secondary),
        );
    }

    controls.push(
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_preview_${guildId}`)
            .setLabel('Preview')
            .setEmoji('👁️')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_test_${guildId}`)
            .setLabel('Test')
            .setEmoji('🚀')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_save_${guildId}`)
            .setLabel('Save')
            .setEmoji('💾')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_reset_${guildId}`)
            .setLabel('Reset')
            .setEmoji('↩️')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`${PREFIX}btn_back_${guildId}`)
            .setLabel('Back')
            .setEmoji('⬅️')
            .setStyle(ButtonStyle.Secondary),
    );

    const perRow = Math.ceil(controls.length / Math.ceil(controls.length / 5));
    for (let index = 0; index < controls.length; index += perRow) {
        components.push(row(...controls.slice(index, index + perRow)));
    }

    return components;
}

// ---------------------------------------------------------------------------
// General settings
// ---------------------------------------------------------------------------

function buildGeneralEmbed(config, guild) {
    const general = config.general;
    return new EmbedBuilder()
        .setTitle('⚙️ General Settings')
        .setDescription(`Defaults applied across the greet system for **${guild.name}**.`)
        .setColor(getColor(general.color || 'primary'))
        .addFields(
            { name: 'Default color', value: `\`${general.color}\``, inline: true },
            { name: 'Timestamp', value: general.timestamp ? 'on' : 'off', inline: true },
            { name: 'Language', value: LANGUAGES.find(l => l.value === general.language)?.label || general.language, inline: true },
            { name: 'Default footer', value: general.footerText ? `\`${general.footerText}\`` : '`none`', inline: false },
            { name: 'Default author', value: general.authorName ? `\`${general.authorName}\`` : '`none`', inline: false },
            { name: 'Manager role', value: general.managerRoleId ? `<@&${general.managerRoleId}>` : '`Administrators only`', inline: false },
        )
        .setFooter({ text: 'Welcome Dashboard' });
}

function buildGeneralComponents(config, guildId) {
    const select = new StringSelectMenuBuilder()
        .setCustomId(`${PREFIX}general_${guildId}`)
        .setPlaceholder('Edit a general setting')
        .addOptions(GENERAL_ITEMS.map(([value, label]) => ({ label, value })));

    return [
        row(select),
        row(
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_resetall_${guildId}`)
                .setLabel('Reset all')
                .setEmoji('🗑️')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_export_${guildId}`)
                .setLabel('Export')
                .setEmoji('📤')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_import_${guildId}`)
                .setLabel('Import')
                .setEmoji('📥')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId(`${PREFIX}btn_back_${guildId}`)
                .setLabel('Back')
                .setEmoji('⬅️')
                .setStyle(ButtonStyle.Secondary),
        ),
    ];
}

// ---------------------------------------------------------------------------
// Statistics & placeholders
// ---------------------------------------------------------------------------

function buildStatsEmbed(config, guild) {
    const stats = config.stats;
    const lines = GREET_KINDS.map(kind => {
        const meta = GREET_KIND_META[kind];
        return `${meta.emoji} **${meta.label}**: ${stats[kind] || 0} sent`;
    });
    return new EmbedBuilder()
        .setTitle('📊 Statistics')
        .setDescription(`Greet messages sent in **${guild.name}**.`)
        .setColor(getColor('info'))
        .addFields(
            { name: 'Messages', value: lines.join('\n'), inline: false },
            { name: 'Last event', value: stats.lastAt ? `<t:${Math.floor(stats.lastAt / 1000)}:R>` : '`none yet`', inline: false },
        )
        .setFooter({ text: 'Welcome Dashboard' });
}

function buildPlaceholderEmbed() {
    const embed = new EmbedBuilder()
        .setTitle('🏷️ Placeholders')
        .setDescription('Use these tokens in any message or embed section. Unknown tokens are removed automatically.')
        .setColor(getColor('info'));
    for (const group of PLACEHOLDER_GROUPS) {
        embed.addFields({ name: group.label, value: group.tokens.map(t => `\`${t}\``).join(' '), inline: false });
    }
    return embed.setFooter({ text: 'Welcome Dashboard' });
}

// ---------------------------------------------------------------------------
// Modal / upload helpers
// ---------------------------------------------------------------------------

const GREET_ASSET_MAX_BYTES = 20 * 1024 * 1024;

function makeTextInput(id, value, style = TextInputStyle.Short, maxLength = 1000) {
    const input = new TextInputBuilder()
        .setCustomId(id)
        .setStyle(style)
        .setMaxLength(maxLength)
        .setRequired(false);
    if (typeof value === 'string' && value.length) input.setValue(value.slice(0, maxLength));
    return input;
}

function addTextInput(modal, id, label, value, style, maxLength) {
    modal.addLabelComponents(
        new LabelBuilder()
            .setLabel(label.slice(0, 45))
            .setTextInputComponent(makeTextInput(id, value, style, maxLength)),
    );
}

function addUpload(modal, id, label) {
    modal.addLabelComponents(
        new LabelBuilder()
            .setLabel(label.slice(0, 45))
            .setFileUploadComponent(
                new FileUploadBuilder().setCustomId(id).setMinValues(0).setMaxValues(1).setRequired(false),
            ),
    );
}

function readModalText(fields, id) {
    return fields.fields.get(id)?.value?.trim?.() || '';
}

function getUploadedAttachment(submitted, id) {
    const files = submitted.fields.fields.get(id)?.attachments;
    return files?.first?.() ?? files?.at?.(0) ?? null;
}

async function readUploadedAsset(submitted, id, slot) {
    const attachment = getUploadedAttachment(submitted, id);
    if (!attachment) return { asset: null };
    const image = await fetchAttachmentImage(attachment);
    if (!image) return { error: 'The uploaded file must be an image (PNG, JPG, GIF, or WEBP).' };
    if (image.buffer.length > GREET_ASSET_MAX_BYTES) {
        return { error: 'That image is too large. Please upload one smaller than 20 MB.' };
    }
    return { asset: { name: `${slot}_${image.name}`, data: image.buffer.toString('base64') } };
}

function readImageValue(feature, property) {
    if (property === 'author.iconUrl') return feature.embed?.author?.iconUrl || '';
    return feature.embed?.[property] || '';
}

function addImageInputs(modal, feature, property, urlLabel) {
    addTextInput(modal, 'url', urlLabel || 'Image URL (link)', readImageValue(feature, property), TextInputStyle.Short, 2048);
    addUpload(modal, 'upload', 'Upload an image (overrides the link)');
}

function isValidImageUrl(link) {
    return !link || /^https?:\/\//i.test(link);
}

// ---------------------------------------------------------------------------
// Module
// ---------------------------------------------------------------------------

export default {
    prefixOnly: false,
    async execute(interaction, config, client) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const guildId = interaction.guildId;
        const guild = interaction.guild;

        const cfg = await getGreetConfig(client, guildId);
        const draft = {};
        for (const kind of GREET_KINDS) draft[kind] = cfg[kind];

        let view = 'main';
        let kind = 'welcome';
        let showPreview = false;

        const saveFeature = async () => {
            try {
                await saveGreetFeature(client, guildId, kind, draft[kind]);
            } catch (error) {
                logger.error(`[Welcome Dashboard] failed to save ${kind} for ${guildId}:`, error);
            }
        };

        const saveGeneral = async () => {
            try {
                await saveGreetGeneral(client, guildId, cfg.general);
            } catch (error) {
                logger.error(`[Welcome Dashboard] failed to save general settings for ${guildId}:`, error);
            }
        };

        const previewPayload = () => {
            const reason = kind === 'ban' ? 'Example reason' : '';
            return renderGreetPayload(
                draft[kind],
                {
                    user: interaction.user,
                    guild,
                    member: interaction.member,
                    channel: interaction.channel,
                    moderator: interaction.user,
                    reason,
                },
                interaction.user.id,
            );
        };

        const buildView = () => {
            const embeds = [];
            let components = [];

            if (view === 'main') {
                embeds.push(buildMainEmbed({ ...cfg, ...draft }, guild));
                components = buildMainComponents({ ...cfg, ...draft }, guildId);
            } else if (GREET_KINDS.includes(view)) {
                embeds.push(buildFeatureEmbed(kind, draft[kind], guild));
                components = buildFeatureComponents(kind, draft[kind], guildId);
                if (showPreview) {
                    const payload = previewPayload();
                    if (payload.embeds?.length) embeds.push(payload.embeds[0]);
                    else {
                        embeds.push(
                            new EmbedBuilder()
                                .setTitle('Message preview')
                                .setDescription(payload.content || '\u200b')
                                .setColor(getColor('info')),
                        );
                    }
                }
            } else if (view === 'general') {
                embeds.push(buildGeneralEmbed(cfg, guild));
                components = buildGeneralComponents(cfg, guildId);
            } else if (view === 'stats') {
                embeds.push(buildStatsEmbed({ ...cfg, ...draft }, guild));
                components = [
                    row(
                        new ButtonBuilder()
                            .setCustomId(`${PREFIX}btn_back_${guildId}`)
                            .setLabel('Back')
                            .setEmoji('⬅️')
                            .setStyle(ButtonStyle.Secondary),
                    ),
                ];
            } else {
                embeds.push(buildPlaceholderEmbed());
                components = [
                    row(
                        new ButtonBuilder()
                            .setCustomId(`${PREFIX}btn_back_${guildId}`)
                            .setLabel('Back')
                            .setEmoji('⬅️')
                            .setStyle(ButtonStyle.Secondary),
                    ),
                ];
            }

            const payload = { embeds, components };
            if (view !== 'main' && GREET_KINDS.includes(view) && showPreview) {
                const payloadFiles = previewPayload();
                if (payloadFiles.files?.length) payload.files = payloadFiles.files;
                else payload.attachments = [];
            } else {
                payload.attachments = [];
            }
            return payload;
        };

        const refresh = async () => {
            await interaction.editReply(buildView()).catch(() => {});
        };

        await refresh();
        const message = await interaction.fetchReply().catch(() => null);

        // ---- feature actions -------------------------------------------------

        const openFeature = async nextKind => {
            kind = nextKind;
            view = nextKind;
            showPreview = false;
            await refresh();
        };

        const handleChannel = async item => {
            await item.deferUpdate();
            const channel = item.channels.first();
            const required = ['ViewChannel', 'SendMessages'];
            if (draft[kind].type === 'embed') required.push('EmbedLinks');
            if (!botHasPermission(channel, required)) {
                await item.followUp({
                    content: `I need ${required.join(', ')} in ${channel}.`,
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            draft[kind].channelId = channel.id;
            draft[kind].enabled = true;
            await saveFeature();
            await refresh();
        };

        const handlePublicChannel = async item => {
            await item.deferUpdate();
            const channel = item.channels.first();
            if (!botHasPermission(channel, ['ViewChannel', 'SendMessages'])) {
                await item.followUp({
                    content: `I need View Channel and Send Messages in ${channel}.`,
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            draft[kind].publicChannelId = channel.id;
            await saveFeature();
            await refresh();
        };

        const openFieldManager = async item => {
            const fields = draft[kind].embed.fields || [];
            if (!fields.length) {
                await item.followUp({ content: 'There are no fields yet. Choose "Add embed field" first.', flags: MessageFlags.Ephemeral });
                return;
            }
            const fieldMenu = new StringSelectMenuBuilder()
                .setCustomId(`${PREFIX}fields_${guildId}`)
                .setPlaceholder('Choose a field to edit')
                .addOptions(
                    fields.slice(0, 25).map((field, index) => ({
                        label: `Field ${index + 1}: ${(field.name || 'Untitled').slice(0, 70)}`,
                        value: `field_edit_${index}`,
                    })),
                );
            const prompt = await item.followUp({
                content: 'Select a field to edit (clear both name and value in the modal to delete it).',
                components: [row(fieldMenu)],
                flags: MessageFlags.Ephemeral,
                fetchReply: true,
            });
            const selected = await prompt
                .awaitMessageComponent({
                    filter: result => result.user.id === item.user.id && result.customId === `${PREFIX}fields_${guildId}`,
                    time: 60_000,
                })
                .catch(() => null);
            if (!selected) return;
            await openPartModal(selected, selected.values[0]);
        };

        const handlePart = async item => {
            const value = item.values[0];

            if (value.startsWith('colorpreset_')) {
                await item.deferUpdate();
                draft[kind].embed.color = `#${value.slice('colorpreset_'.length)}`;
                await saveFeature();
                await refresh();
                return;
            }
            if (value === 'timestamp') {
                await item.deferUpdate();
                draft[kind].embed.timestamp = !draft[kind].embed.timestamp;
                await saveFeature();
                await refresh();
                return;
            }
            if (value.startsWith('ban_show_')) {
                await item.deferUpdate();
                const key = value.slice('ban_show_'.length);
                const map = {
                    moderator: 'showModerator',
                    reason: 'showReason',
                    id: 'showMemberId',
                    date: 'showDate',
                    guild: 'showGuild',
                };
                const field = map[key];
                if (field) draft[kind][field] = !draft[kind][field];
                await saveFeature();
                await refresh();
                return;
            }
            if (value === 'field_manager') {
                await item.deferUpdate();
                await openFieldManager(item);
                return;
            }
            await openPartModal(item, value);
        };

        const openPartModal = async (item, part) => {
            const feature = draft[kind];
            const modal = new ModalBuilder()
                .setCustomId(`${PREFIX}modal_${guildId}_${kind}_${part}`)
                .setTitle('Edit Embed');
            const embed = feature.embed;

            if (part === 'author') {
                addTextInput(modal, 'name', 'Author name', embed.author?.name || '');
                addTextInput(modal, 'url', 'Author URL', embed.author?.url || '');
                addUpload(modal, 'upload', 'Upload author icon');
            } else if (part === 'author_icon') {
                addImageInputs(modal, feature, 'author.iconUrl', 'Author icon URL');
            } else if (part === 'title') {
                addTextInput(modal, 'title', 'Title', embed.title || '');
                addTextInput(modal, 'url', 'Title URL', embed.titleUrl || '');
            } else if (part === 'description') {
                addTextInput(modal, 'description', 'Description', embed.description || '', TextInputStyle.Paragraph, 4000);
            } else if (part === 'thumbnail') {
                addImageInputs(modal, feature, 'thumbnailUrl', 'Thumbnail URL');
            } else if (part === 'image') {
                addImageInputs(modal, feature, 'imageUrl', 'Image URL (link)');
            } else if (part === 'footer') {
                addTextInput(modal, 'text', 'Footer text', embed.footer?.text || '');
                addUpload(modal, 'upload', 'Upload footer icon');
            } else if (part === 'color') {
                addTextInput(modal, 'color', 'Hex color, e.g. #5865F2', embed.color || '#5865F2');
            } else if (part === 'field_new' || part.startsWith('field_edit_')) {
                const index = part === 'field_new' ? -1 : Number(part.slice('field_edit_'.length));
                const current = index >= 0 ? embed.fields[index] || {} : {};
                modal.setTitle(index >= 0 ? `Edit Field ${index + 1}` : 'Add Embed Field');
                addTextInput(modal, 'name', 'Field name', current.name || '');
                addTextInput(modal, 'value', 'Field value', current.value || '', TextInputStyle.Paragraph, 1024);
                addTextInput(modal, 'inline', 'Inline? true or false', current.inline ? 'true' : 'false');
            }

            try {
                await item.showModal(modal);
            } catch (error) {
                logger.error(`[Welcome Dashboard] could not open editor modal (${part}):`, error);
                return;
            }

            const submitted = await item
                .awaitModalSubmit({
                    filter: result => result.customId === modal.data.custom_id && result.user.id === item.user.id,
                    time: 120_000,
                })
                .catch(() => null);
            if (!submitted) return;

            await submitted.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                const fields = submitted.fields;
                const input = id => readModalText(fields, id);

                if (part === 'author') {
                    const upload = await readUploadedAsset(submitted, 'upload', 'authoricon');
                    if (upload.error) return submitted.editReply({ content: upload.error });
                    feature.embed.author = feature.embed.author || {};
                    feature.embed.author.name = input('name');
                    feature.embed.author.url = input('url');
                    if (upload.asset) {
                        feature.embed.authorIconAsset = upload.asset;
                        feature.embed.author.iconUrl = null;
                    }
                } else if (part === 'author_icon') {
                    const link = input('url');
                    const upload = await readUploadedAsset(submitted, 'upload', 'authoricon');
                    if (upload.error) return submitted.editReply({ content: upload.error });
                    feature.embed.author = feature.embed.author || { name: '' };
                    if (upload.asset) {
                        feature.embed.authorIconAsset = upload.asset;
                        feature.embed.author.iconUrl = null;
                    } else {
                        if (!isValidImageUrl(link)) {
                            return submitted.editReply({ content: 'The icon link must start with http:// or https://. Nothing was saved.' });
                        }
                        feature.embed.author.iconUrl = link || null;
                        feature.embed.authorIconAsset = null;
                    }
                } else if (part === 'title') {
                    feature.embed.title = input('title');
                    feature.embed.titleUrl = input('url');
                } else if (part === 'description') {
                    feature.embed.description = input('description');
                } else if (part === 'thumbnail' || part === 'image') {
                    const property = part === 'thumbnail' ? 'thumbnailUrl' : 'imageUrl';
                    const assetKey = part === 'thumbnail' ? 'thumbnailAsset' : 'imageAsset';
                    const link = input('url');
                    const upload = await readUploadedAsset(submitted, 'upload', part);
                    if (upload.error) return submitted.editReply({ content: upload.error });
                    if (upload.asset) {
                        feature.embed[assetKey] = upload.asset;
                        feature.embed[property] = null;
                    } else {
                        if (!isValidImageUrl(link)) {
                            return submitted.editReply({ content: 'The image link must start with http:// or https://. Nothing was saved.' });
                        }
                        feature.embed[property] = link || null;
                        feature.embed[assetKey] = null;
                    }
                } else if (part === 'footer') {
                    const upload = await readUploadedAsset(submitted, 'upload', 'footericon');
                    if (upload.error) return submitted.editReply({ content: upload.error });
                    feature.embed.footer = feature.embed.footer || {};
                    feature.embed.footer.text = input('text');
                    if (upload.asset) {
                        feature.embed.footerIconAsset = upload.asset;
                        feature.embed.footer.iconUrl = null;
                    }
                } else if (part === 'color') {
                    const color = input('color');
                    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
                        return submitted.editReply({ content: 'Use a six-digit hex color such as `#5865F2`. Nothing was saved.' });
                    }
                    feature.embed.color = color.toUpperCase();
                } else if (part === 'field_new' || part.startsWith('field_edit_')) {
                    const index = part === 'field_new' ? -1 : Number(part.slice('field_edit_'.length));
                    const field = {
                        name: input('name'),
                        value: input('value'),
                        inline: input('inline').toLowerCase() === 'true',
                    };
                    if (index >= 0 && !field.name && !field.value) {
                        feature.embed.fields.splice(index, 1);
                        await saveFeature();
                        await submitted.editReply({ content: 'Field removed and saved.' });
                        await refresh();
                        return;
                    }
                    if (!field.name || !field.value) {
                        return submitted.editReply({ content: 'A field needs both a name and a value. Nothing was saved.' });
                    }
                    if (index >= 0) feature.embed.fields[index] = field;
                    else if (feature.embed.fields.length < 25) feature.embed.fields.push(field);
                }

                await saveFeature();
                await submitted.editReply({ content: 'Saved.' });
                await refresh();
            } catch (error) {
                logger.error(`[Welcome Dashboard] modal failed (${part}):`, error);
                await submitted.editReply({ content: 'Could not apply this change. Please check the values and try again.', embeds: [] }).catch(() => {});
            }
        };

        // ---- general actions -------------------------------------------------

        const generalModal = async (item, itemKey) => {
            const modal = new ModalBuilder().setCustomId(`${PREFIX}gmodal_${guildId}_${itemKey}`).setTitle('General Settings');
            if (itemKey === 'general_color') addTextInput(modal, 'value', 'Default hex color', cfg.general.color || '#5865F2');
            else if (itemKey === 'general_footer') addTextInput(modal, 'value', 'Default footer text', cfg.general.footerText || '');
            else if (itemKey === 'general_author') addTextInput(modal, 'value', 'Default author name', cfg.general.authorName || '');
            else if (itemKey === 'general_author_icon') addTextInput(modal, 'value', 'Default author icon URL', cfg.general.authorIconUrl || '', TextInputStyle.Short, 2048);

            try {
                await item.showModal(modal);
            } catch {
                return;
            }
            const submitted = await item
                .awaitModalSubmit({ filter: r => r.customId === modal.data.custom_id && r.user.id === item.user.id, time: 120_000 })
                .catch(() => null);
            if (!submitted) return;
            await submitted.deferReply({ flags: MessageFlags.Ephemeral });
            const value = readModalText(submitted.fields, 'value');
            if (itemKey === 'general_color') {
                if (!/^#[0-9a-fA-F]{6}$/.test(value)) {
                    return submitted.editReply({ content: 'Use a six-digit hex color such as `#5865F2`.' });
                }
                cfg.general.color = value.toUpperCase();
            } else if (itemKey === 'general_footer') cfg.general.footerText = value;
            else if (itemKey === 'general_author') cfg.general.authorName = value;
            else if (itemKey === 'general_author_icon') {
                if (!isValidImageUrl(value)) return submitted.editReply({ content: 'The URL must start with http:// or https://.' });
                cfg.general.authorIconUrl = value;
            }
            await saveGeneral();
            await submitted.editReply({ content: 'Saved.' });
            await refresh();
        };

        const handleGeneralSelect = async item => {
            const value = item.values[0];
            if (value === 'general_timestamp') {
                await item.deferUpdate();
                cfg.general.timestamp = !cfg.general.timestamp;
                await saveGeneral();
                return refresh();
            }
            if (value === 'general_language') {
                await item.deferUpdate();
                const currentIndex = LANGUAGES.findIndex(l => l.value === cfg.general.language);
                cfg.general.language = LANGUAGES[(currentIndex + 1) % LANGUAGES.length].value;
                await saveGeneral();
                return refresh();
            }
            if (value === 'general_manager_role') {
                await item.deferUpdate();
                const roleSelect = new RoleSelectMenuBuilder()
                    .setCustomId(`${PREFIX}managerRole_${guildId}`)
                    .setPlaceholder('Pick a role, or pick the current one to clear')
                    .setMinValues(0)
                    .setMaxValues(1);
                const prompt = await item.followUp({
                    content: 'Select the manager role (clear the selection to reset to Administrators only).',
                    components: [row(roleSelect)],
                    flags: MessageFlags.Ephemeral,
                    fetchReply: true,
                });
                const selected = await prompt
                    .awaitMessageComponent({ filter: r => r.user.id === item.user.id && r.customId === `${PREFIX}managerRole_${guildId}`, time: 60_000 })
                    .catch(() => null);
                if (!selected) return;
                await selected.deferUpdate();
                cfg.general.managerRoleId = selected.roles.first()?.id || null;
                await saveGeneral();
                return refresh();
            }
            return generalModal(item, value);
        };

        // ---- buttons ---------------------------------------------------------

        const handleButton = async item => {
            const action = item.customId.slice(`${PREFIX}btn_`.length, -`_${guildId}`.length);

            if (action.startsWith('open_')) {
                await item.deferUpdate();
                return openFeature(action.slice('open_'.length));
            }
            if (action === 'view_general') {
                await item.deferUpdate();
                view = 'general';
                return refresh();
            }
            if (action === 'view_stats') {
                await item.deferUpdate();
                view = 'stats';
                return refresh();
            }
            if (action === 'view_placeholders') {
                await item.deferUpdate();
                view = 'placeholders';
                return refresh();
            }
            if (action === 'refresh') {
                await item.deferUpdate();
                return refresh();
            }
            if (action === 'back') {
                await item.deferUpdate();
                view = 'main';
                showPreview = false;
                return refresh();
            }
            if (action === 'resetall') {
                await item.deferUpdate();
                await resetGreetConfig(client, guildId);
                const fresh = await getGreetConfig(client, guildId);
                for (const k of GREET_KINDS) draft[k] = fresh[k];
                cfg.general = fresh.general;
                cfg.stats = fresh.stats;
                await refresh();
                return;
            }
            if (action === 'export') {
                const json = await exportGreetConfig(client, guildId);
                const file = new AttachmentBuilder(Buffer.from(json, 'utf8'), { name: `welcome-config-${guildId}.json` });
                return item.reply({ content: 'Here is your exported configuration.', files: [file], flags: MessageFlags.Ephemeral });
            }
            if (action === 'import') {
                const modal = new ModalBuilder().setCustomId(`${PREFIX}imodal_${guildId}`).setTitle('Import Configuration');
                addTextInput(modal, 'json', 'Paste exported JSON', '', TextInputStyle.Paragraph, 4000);
                try {
                    await item.showModal(modal);
                } catch {
                    return;
                }
                const submitted = await item
                    .awaitModalSubmit({ filter: r => r.customId === modal.data.custom_id && r.user.id === item.user.id, time: 180_000 })
                    .catch(() => null);
                if (!submitted) return;
                await submitted.deferReply({ flags: MessageFlags.Ephemeral });
                try {
                    const applied = await importGreetConfig(client, guildId, readModalText(submitted.fields, 'json'));
                    const fresh = await getGreetConfig(client, guildId);
                    for (const k of GREET_KINDS) draft[k] = fresh[k];
                    cfg.general = fresh.general;
                    cfg.stats = fresh.stats;
                    await submitted.editReply({ content: `Imported configuration for: ${applied.join(', ') || 'no features'}.` });
                    await refresh();
                } catch (error) {
                    await submitted.editReply({ content: `Import failed: ${error.message}` });
                }
                return;
            }

            // Feature actions below.
            if (action === 'toggle') {
                await item.deferUpdate();
                draft[kind].enabled = !draft[kind].enabled;
                await saveFeature();
                return refresh();
            }
            if (action === 'mode') {
                await item.deferUpdate();
                draft[kind].type = draft[kind].type === 'embed' ? 'text' : 'embed';
                await saveFeature();
                return refresh();
            }
            if (action === 'ping') {
                await item.deferUpdate();
                draft[kind].ping = !draft[kind].ping;
                await saveFeature();
                return refresh();
            }
            if (action === 'text') {
                const modal = new ModalBuilder()
                    .setCustomId(`${PREFIX}tmodal_${guildId}_${kind}`)
                    .setTitle(`Edit ${GREET_KIND_META[kind].label} message`);
                addTextInput(modal, 'message', 'Message template', draft[kind].message, TextInputStyle.Paragraph, 2000);
                try {
                    await item.showModal(modal);
                } catch {
                    return;
                }
                const submitted = await item
                    .awaitModalSubmit({ filter: r => r.customId === modal.data.custom_id && r.user.id === item.user.id, time: 120_000 })
                    .catch(() => null);
                if (!submitted) return;
                await submitted.deferReply({ flags: MessageFlags.Ephemeral });
                draft[kind].message = readModalText(submitted.fields, 'message');
                await saveFeature();
                await submitted.editReply({ content: 'Message saved.' });
                return refresh();
            }
            if (action === 'preview') {
                await item.deferUpdate();
                showPreview = !showPreview;
                return refresh();
            }
            if (action === 'test') {
                await item.deferUpdate();
                const targetId = draft[kind].channelId || interaction.channelId;
                const channel = guild.channels.cache.get(targetId);
                if (!channel?.isTextBased?.()) {
                    return item.followUp({ content: 'Set a destination channel first.', flags: MessageFlags.Ephemeral });
                }
                if (!botHasPermission(channel, ['ViewChannel', 'SendMessages'])) {
                    return item.followUp({ content: `I cannot send messages in ${channel}.`, flags: MessageFlags.Ephemeral });
                }
                try {
                    const payload = previewPayload();
                    await channel.send(payload);
                    await item.followUp({ content: `Test message sent to ${channel}.`, flags: MessageFlags.Ephemeral });
                } catch (error) {
                    logger.error(`[Welcome Dashboard] test message failed for ${guildId}:`, error);
                    await item.followUp({ content: 'Could not send the test message.', flags: MessageFlags.Ephemeral });
                }
                return;
            }
            if (action === 'save') {
                await item.deferUpdate();
                await saveFeature();
                return item.followUp({ embeds: [new EmbedBuilder().setColor(getColor('success')).setDescription(`✅ ${GREET_KIND_META[kind].label} settings saved.`)] , flags: MessageFlags.Ephemeral });
            }
            if (action === 'reset') {
                await item.deferUpdate();
                draft[kind] = createDefaultGreetFeature(kind);
                await saveFeature();
                return refresh();
            }

            if (!item.replied && !item.deferred) await item.deferUpdate();
        };

        // ---- collector -------------------------------------------------------

        if (!message) return;

        const collector = message.createMessageComponentCollector({
            filter: item =>
                item.user.id === interaction.user.id &&
                item.customId.startsWith(PREFIX) &&
                item.customId.endsWith(`_${guildId}`),
            time: COLLECTOR_MS,
        });

        collector.on('collect', async item => {
            try {
                if (item.isButton()) return await handleButton(item);
                if (item.isStringSelectMenu() && item.customId === `${PREFIX}general_${guildId}`) return await handleGeneralSelect(item);
                if (item.isStringSelectMenu() && item.customId === `${PREFIX}part_${guildId}`) return await handlePart(item);
                if (item.isChannelSelectMenu() && item.customId === `${PREFIX}channel_${guildId}`) return await handleChannel(item);
                if (item.isChannelSelectMenu() && item.customId === `${PREFIX}public_${guildId}`) return await handlePublicChannel(item);
                if (item.isStringSelectMenu() && item.customId === `${PREFIX}fields_${guildId}`) return;
                if (!item.replied && !item.deferred) await item.deferUpdate();
            } catch (error) {
                logger.error(`[Welcome Dashboard] component failed (${item.customId}):`, error);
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

        collector.on('end', async () => {
            await interaction
                .editReply({ content: 'This dashboard has expired. Run `/welcome dashboard` again to keep editing.', embeds: [], components: [], attachments: [] })
                .catch(() => {});
        });
    },
};
