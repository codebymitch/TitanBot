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
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { getColor } from '../../../config/bot.js';
import { getWelcomeConfig, saveWelcomeConfig } from '../../../utils/database.js';
import {
    createDefaultGreetFeature,
    getGreetFeature,
    renderGreetPayload,
} from '../../../utils/greetMessages.js';
import { botHasPermission } from '../../../utils/permissionGuard.js';
import { logger } from '../../../utils/logger.js';

const EVENTS = [
    { label: 'Welcome', value: 'welcome', description: 'When a member joins' },
    { label: 'Goodbye', value: 'goodbye', description: 'When a member leaves' },
    { label: 'Ban', value: 'ban', description: 'When a member is banned' },
    { label: 'Booster', value: 'booster', description: 'When a member boosts the server' },
];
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
const PARTS = [
    ['author', 'Author'],
    ['author_icon', 'Author icon'],
    ['title', 'Title and title URL'],
    ['description', 'Description'],
    ['thumbnail', 'Thumbnail'],
    ['image', 'Main image'],
    ['footer', 'Footer and footer icon'],
    ['color', 'Custom embed color'],
    ['timestamp', 'Timestamp on/off'],
    ['field_new', 'Add embed field'],
    ['field_manager', 'Edit or select an embed field'],
];

function makeDashboardEmbed(config, kind, feature, guild) {
    const channelId = feature.channelId || 'Not set';
    const featureName = EVENTS.find(event => event.value === kind)?.label || kind;
    const hint =
        kind === 'ban'
            ? 'Ban messages use {moderator} and {reason} variables.'
            : kind === 'booster'
              ? 'Booster messages are sent when a member starts boosting the server.'
              : 'Select a channel, format, and message/embed section. Changes save automatically.';
    const description = [
        `Configure **${featureName}** for **${guild.name}**.`,
        `Status: **${feature.enabled ? 'Enabled' : 'Disabled'}** | Format: **${feature.type === 'embed' ? 'Embed' : 'Text'}**`,
        `Channel: ${feature.channelId ? `<#${feature.channelId}>` : `\`${channelId}\``}`,
        hint,
    ].join('\n');

    return new EmbedBuilder()
        .setTitle('**MODERATION MESSAGE ANNOUNCEMENT**')
        .setDescription(description)
        .setColor(getColor('info'))
        .addFields({
            name: '**Template variables**',
            value: '{user} {user.mention} {user.id} {user.avatar} {server.name} {server.memberCount} {server.icon}\n**Booster variables**\n{server.boostCount} {server.boostTier}\n**Ban variables**\n{moderator} and {reason}',
        })
        .setFooter({
            text: `Auto-saved on change | Selected field: ${config.selectedFieldIndex >= 0 ? `#${config.selectedFieldIndex + 1}` : 'none'}`,
        });
}

function makeNoticeEmbed(title, description) {
    return new EmbedBuilder({
        title,
        description,
        color: getColor('success'),
    });
}

export function buildGreetEditorComponents(kind, feature, guildId) {
    const eventSelect = new StringSelectMenuBuilder()
        .setCustomId(`greet_editor_event_${guildId}`)
        .setPlaceholder('Choose Welcome, Goodbye, Ban, or Booster')
        .addOptions(EVENTS.map(event => ({ ...event, default: event.value === kind })));

    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId(`greet_editor_channel_${guildId}`)
        .setPlaceholder(feature.channelId ? 'Change destination channel' : 'Choose destination channel')
        .addChannelTypes(ChannelType.GuildText)
        .setMaxValues(1);

    const components = [
        new ActionRowBuilder().addComponents(eventSelect),
        new ActionRowBuilder().addComponents(channelSelect),
    ];

    if (feature.type === 'embed') {
        const partOptions = PARTS.map(([value, label]) => ({ label, value }));
        COLORS.forEach(([label, value]) => {
            partOptions.push({ label: `Color: ${label}`, value: `preset_${value.slice(1)}` });
        });
        const partsSelect = new StringSelectMenuBuilder()
            .setCustomId(`greet_editor_part_${guildId}`)
            .setPlaceholder('Edit an embed section')
            .addOptions(partOptions.slice(0, 25));
        components.push(new ActionRowBuilder().addComponents(partsSelect));
    }

    const controls = [
        new ButtonBuilder()
            .setCustomId(`greet_editor_toggle_${guildId}`)
            .setLabel(feature.enabled ? 'Disable' : 'Enable')
            .setEmoji(feature.enabled ? '⛔' : '✅')
            .setStyle(feature.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`greet_editor_mode_${guildId}`)
            .setLabel(feature.type === 'embed' ? 'Use text' : 'Use embed')
            .setEmoji(feature.type === 'embed' ? '📝' : '🖼️')
            .setStyle(ButtonStyle.Secondary),
        ...(kind !== 'ban'
            ? [
                  new ButtonBuilder()
                      .setCustomId(`greet_editor_ping_${guildId}`)
                      .setLabel(feature.ping ? 'Ping: on' : 'Ping: off')
                      .setEmoji(feature.ping ? '🔔' : '🔕')
                      .setStyle(feature.ping ? ButtonStyle.Primary : ButtonStyle.Secondary),
              ]
            : []),
        ...(feature.type === 'text'
            ? [
                  new ButtonBuilder()
                      .setCustomId(`greet_editor_text_${guildId}`)
                      .setLabel('Edit message')
                      .setEmoji('✏️')
                      .setStyle(ButtonStyle.Secondary),
              ]
            : []),
        new ButtonBuilder()
            .setCustomId(`greet_editor_preview_${guildId}`)
            .setLabel('Preview')
            .setEmoji('👁️')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`greet_editor_save_${guildId}`)
            .setLabel('Save')
            .setEmoji('💾')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`greet_editor_reset_${guildId}`)
            .setLabel('Reset')
            .setEmoji('🔄')
            .setStyle(ButtonStyle.Secondary),
    ];
    // Split the controls into balanced rows (max 5 per row) so no single button
    // is ever stranded alone on its own row.
    const controlRowCount = Math.ceil(controls.length / 5);
    const perRow = Math.ceil(controls.length / controlRowCount);
    for (let index = 0; index < controls.length; index += perRow) {
        components.push(
            new ActionRowBuilder().addComponents(controls.slice(index, index + perRow)),
        );
    }
    return components;
}

export function createGreetDraft(config) {
    return {
        welcome: getGreetFeature(config, 'welcome'),
        goodbye: getGreetFeature(config, 'goodbye'),
        ban: getGreetFeature(config, 'ban'),
        booster: getGreetFeature(config, 'booster'),
        selectedFieldIndex: -1,
    };
}

function makeTextInput(id, label, value, style = TextInputStyle.Short, maxLength = 1000) {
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
            .setTextInputComponent(makeTextInput(id, label, value, style, maxLength)),
    );
}

function addUpload(modal, id, label) {
    const upload = new FileUploadBuilder()
        .setCustomId(id)
        .setMinValues(0)
        .setMaxValues(1)
        .setRequired(false);
    modal.addLabelComponents(
        new LabelBuilder()
            .setLabel(label.slice(0, 45))
            .setFileUploadComponent(upload),
    );
}

function addImageInputs(modal, feature, property, urlLabel) {
    const current = property.includes('.')
        ? property.split('.').reduce((value, key) => value?.[key], feature.embed) || ''
        : feature.embed[property] || '';
    addTextInput(modal, 'url', urlLabel, current, TextInputStyle.Short, 500);
    addUpload(modal, 'upload', 'Or upload an image');
}

export function getUploadUrl(submitted, id, fallback) {
    const files = submitted.fields.fields.get(id)?.attachments;
    const file = files?.first?.() ?? files?.at?.(0);
    return file?.url || fallback || null;
}

export function readModalText(fields, id) {
    return fields.fields.get(id)?.value?.trim?.() || '';
}

async function openPartModal(interaction, kind, feature, part, draft, refresh, autoSave) {
    const modal = new ModalBuilder()
        .setCustomId(`greet_editor_modal_${interaction.guildId}_${kind}_${part}`)
        .setTitle('Edit Embed');
    const embed = feature.embed;

    if (part === 'author') {
        addTextInput(modal, 'name', 'Author name', embed.author?.name || '');
        addTextInput(modal, 'url', 'Author URL', embed.author?.url || '');
        addTextInput(modal, 'icon', 'Author icon URL', embed.author?.iconUrl || '');
        addUpload(modal, 'upload', 'Or upload author icon');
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
        addImageInputs(modal, feature, 'imageUrl', 'Upload image');
    } else if (part === 'footer') {
        addTextInput(modal, 'text', 'Footer text', embed.footer?.text || '');
        addTextInput(modal, 'icon', 'Footer icon URL', embed.footer?.iconUrl || '');
        addUpload(modal, 'upload', 'Or upload footer icon');
    } else if (part === 'color') {
        addTextInput(modal, 'color', 'Hex color, e.g. #5865F2', embed.color || '#5865F2');
    } else if (part === 'field_new' || part.startsWith('field_edit_')) {
        const index = part === 'field_new' ? -1 : Number(part.slice('field_edit_'.length));
        const current = index >= 0 ? embed.fields[index] || {} : {};
        modal.setTitle(index >= 0 ? `Edit Field ${index + 1}` : 'Add Embed Field');
        addTextInput(modal, 'name', 'Field name', current.name || '');
        addTextInput(modal, 'value', 'Field value', current.value || '', TextInputStyle.Paragraph, 1024);
        addTextInput(modal, 'inline', 'Inline? Enter true or false', current.inline ? 'true' : 'false');
    }

    try {
        await interaction.showModal(modal);
    } catch (error) {
        logger.error(`Could not open greet embed editor modal (${part}):`, error);
        if (!interaction.replied && !interaction.deferred) {
            await interaction
                .reply({
                    content: 'Could not open this editor form. Please try again.',
                    flags: MessageFlags.Ephemeral,
                })
                .catch(() => {});
        }
        return;
    }

    const submitted = await interaction
        .awaitModalSubmit({
            filter: item =>
                item.customId === modal.data.custom_id && item.user.id === interaction.user.id,
            time: 120_000,
        })
        .catch(() => null);
    if (!submitted) return;

    await submitted.deferReply({ flags: MessageFlags.Ephemeral });
    try {
        const fields = submitted.fields;
        const input = id => readModalText(fields, id);
        if (part === 'author') {
            const uploaded = getUploadUrl(submitted, 'upload', input('icon'));
            feature.embed.author = {
                name: input('name'),
                url: input('url'),
                iconUrl: uploaded,
            };
        } else if (part === 'author_icon') {
            feature.embed.author = feature.embed.author || { name: '' };
            feature.embed.author.iconUrl = getUploadUrl(submitted, 'upload', input('url'));
        } else if (part === 'title') {
            feature.embed.title = input('title');
            feature.embed.titleUrl = input('url');
        } else if (part === 'description') {
            feature.embed.description = input('description');
        } else if (part === 'thumbnail' || part === 'image') {
            const property = part === 'thumbnail' ? 'thumbnailUrl' : 'imageUrl';
            feature.embed[property] = getUploadUrl(submitted, 'upload', input('url'));
        } else if (part === 'footer') {
            feature.embed.footer = {
                text: input('text'),
                iconUrl: getUploadUrl(submitted, 'upload', input('icon')),
            };
        } else if (part === 'color') {
            const color = input('color');
            if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
                await submitted.editReply({
                    content: 'Use a six-digit hex color such as `#5865F2`. The draft was not changed.',
                });
                return;
            }
            feature.embed.color = color.toUpperCase();
        } else if (part === 'timestamp') {
            feature.embed.timestamp = !feature.embed.timestamp;
        } else if (part === 'field_new' || part.startsWith('field_edit_')) {
            const index = part === 'field_new' ? -1 : Number(part.slice('field_edit_'.length));
            const field = {
                name: input('name'),
                value: input('value'),
                inline: input('inline').toLowerCase() === 'true',
            };
            if (index >= 0 && !field.name && !field.value) {
                feature.embed.fields.splice(index, 1);
                draft.selectedFieldIndex = -1;
                await autoSave();
                await submitted.editReply({
                    embeds: [makeNoticeEmbed('Field deleted', 'The field was removed and saved.')],
                });
                await refresh(true);
                return;
            }
            if (!field.name || !field.value) {
                await submitted.editReply({
                    content: 'A field needs both a name and a value. The draft was not changed.',
                });
                return;
            }
            if (index >= 0) feature.embed.fields[index] = field;
            else if (feature.embed.fields.length < 25) feature.embed.fields.push(field);
            draft.selectedFieldIndex = index >= 0 ? index : feature.embed.fields.length - 1;
        }

        await autoSave();
        await submitted.editReply({
            embeds: [makeNoticeEmbed('Saved', 'Your change has been saved automatically.')],
        });
        await refresh(true);
    } catch (error) {
        logger.error(`Could not process greet embed modal (${part}):`, error);
        await submitted.editReply({
            content: 'Could not apply this change. Check the uploaded image or field values, then try again.',
            embeds: [],
        }).catch(() => {});
    }
}

export default {
    prefixOnly: false,
    async execute(interaction, config, client) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const guildId = interaction.guildId;
        const persisted = await getWelcomeConfig(client, guildId);
        const draft = createGreetDraft(persisted);
        let currentKind = 'welcome';

        const previewPayload = () => {
            const feature = draft[currentKind];
            const reason = currentKind === 'ban' ? 'Example moderation reason' : '';
            return renderGreetPayload(
                feature,
                {
                    user: interaction.user,
                    guild: interaction.guild,
                    member: interaction.member,
                    moderator: interaction.user,
                    reason,
                },
                interaction.user.id,
            );
        };

        const refresh = async (showPreview = false) => {
            const feature = draft[currentKind];
            const embeds = [makeDashboardEmbed(draft, currentKind, feature, interaction.guild)];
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
            await interaction.editReply({
                embeds,
                components: buildGreetEditorComponents(
                    currentKind,
                    feature,
                    guildId,
                ),
            });
        };

        const persist = async () => {
            const current = await getWelcomeConfig(client, guildId);
            const feature = structuredClone(draft[currentKind]);
            const next = {
                ...current,
                greetMessages: {
                    ...(current.greetMessages || {}),
                    [currentKind]: feature,
                },
            };
            if (currentKind === 'welcome') {
                next.enabled = feature.enabled;
                next.welcomePing = feature.ping;
                next.channelId = feature.channelId || null;
                next.welcomeMessage = feature.message;
                next.welcomeEmbed = feature.embed;
                next.welcomeImage = feature.embed.imageUrl || null;
            } else if (currentKind === 'goodbye') {
                next.goodbyeEnabled = feature.enabled;
                next.goodbyePing = feature.ping;
                next.goodbyeChannelId = feature.channelId || null;
                next.leaveMessage = feature.message;
                next.leaveEmbed = feature.embed;
            } else if (currentKind === 'booster') {
                next.boosterEnabled = feature.enabled;
                next.boosterPing = feature.ping;
                next.boosterChannelId = feature.channelId || null;
                next.boosterMessage = feature.message;
                next.boosterEmbed = feature.embed;
            } else {
                next.banLogChannelId = feature.channelId || null;
                next.banMessagesEnabled = feature.enabled;
            }
            const saved = await saveWelcomeConfig(client, guildId, next);
            if (!saved) throw new Error('Database did not confirm the configuration save.');
        };

        // Every edit is saved immediately so nothing is lost if the dashboard is
        // closed without pressing Save.
        const autoSave = async () => {
            try {
                await persist();
                return true;
            } catch (error) {
                logger.error(`Could not auto-save ${currentKind} greet settings for ${guildId}:`, error);
                return false;
            }
        };

        await refresh();
        const message = await interaction.fetchReply();

        const handleEvent = async item => {
            await item.deferUpdate();
            currentKind = item.values[0];
            draft.selectedFieldIndex = -1;
            await refresh();
        };

        const handleChannel = async item => {
            await item.deferUpdate();
            const channel = item.channels.first();
            const requiredPermissions = ['ViewChannel', 'SendMessages'];
            if (draft[currentKind].type === 'embed') requiredPermissions.push('EmbedLinks');
            if (!botHasPermission(channel, requiredPermissions)) {
                await item.followUp({
                    content: `The bot needs ${requiredPermissions.join(', ')} in ${channel}.`,
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            draft[currentKind].channelId = channel.id;
            await autoSave();
            await refresh();
        };

        const handlePart = async item => {
            const value = item.values[0];
            if (value.startsWith('preset_')) {
                await item.deferUpdate();
                draft[currentKind].embed.color = `#${value.slice('preset_'.length)}`;
                await autoSave();
                await refresh(true);
                return;
            }
            if (value === 'timestamp') {
                await item.deferUpdate();
                draft[currentKind].embed.timestamp = !draft[currentKind].embed.timestamp;
                await autoSave();
                await refresh(true);
                return;
            }
            if (value === 'field_manager') {
                await item.deferUpdate();
                const fields = draft[currentKind].embed.fields || [];
                if (!fields.length) {
                    await item.followUp({
                        content: 'There are no fields yet. Choose "Add embed field" first.',
                        flags: MessageFlags.Ephemeral,
                    });
                    return;
                }
                const fieldMenu = new StringSelectMenuBuilder()
                    .setCustomId(`greet_editor_fields_${guildId}`)
                    .setPlaceholder('Choose an embed field to edit')
                    .addOptions(
                        fields.slice(0, 25).map((field, index) => ({
                            label: `Field ${index + 1}: ${(field.name || 'Untitled').slice(0, 70)}`,
                            value: `field_edit_${index}`,
                        })),
                    );
                const prompt = await item.followUp({
                    content: 'Select a field to edit.',
                    components: [new ActionRowBuilder().addComponents(fieldMenu)],
                    flags: MessageFlags.Ephemeral,
                    fetchReply: true,
                });
                const selected = await prompt
                    .awaitMessageComponent({
                        filter: result =>
                            result.user.id === item.user.id &&
                            result.customId === `greet_editor_fields_${guildId}`,
                        time: 60_000,
                    })
                    .catch(() => null);
                if (!selected) return;
                const selectedPart = selected.values[0];
                draft.selectedFieldIndex = Number(selectedPart.slice('field_edit_'.length));
                refresh(true).catch(() => {});
                await openPartModal(
                    selected,
                    currentKind,
                    draft[currentKind],
                    selectedPart,
                    draft,
                    refresh,
                    autoSave,
                );
                return;
            }
            if (value.startsWith('field_edit_')) {
                draft.selectedFieldIndex = Number(value.slice('field_edit_'.length));
                refresh(true).catch(() => {});
            }
            await openPartModal(item, currentKind, draft[currentKind], value, draft, refresh, autoSave);
        };

        const handleButton = async item => {
            const action = item.customId.slice('greet_editor_'.length, -`_${guildId}`.length);
            if (action === 'text') {
                const modal = new ModalBuilder()
                    .setCustomId(`greet_editor_modal_${guildId}_${currentKind}_message`)
                    .setTitle(`Edit ${currentKind} message`);
                addTextInput(
                    modal,
                    'message',
                    'Message template',
                    draft[currentKind].message,
                    TextInputStyle.Paragraph,
                    2000,
                );
                try {
                    await item.showModal(modal);
                } catch (error) {
                    logger.error('Could not open greet message modal:', error);
                    if (!item.replied && !item.deferred) {
                        await item
                            .reply({
                                content: 'Could not open this editor form. Please try again.',
                                flags: MessageFlags.Ephemeral,
                            })
                            .catch(() => {});
                    }
                    return;
                }
                const submitted = await item
                    .awaitModalSubmit({
                        filter: result =>
                            result.customId === modal.data.custom_id &&
                            result.user.id === item.user.id,
                        time: 120_000,
                    })
                    .catch(() => null);
                if (submitted) {
                    draft[currentKind].message = submitted.fields.getTextInputValue('message').trim();
                    await autoSave();
                    await submitted.reply({
                        content: 'Message saved automatically.',
                        flags: MessageFlags.Ephemeral,
                    });
                    await refresh(true);
                }
                return;
            }

            await item.deferUpdate();
            if (action === 'toggle') {
                draft[currentKind].enabled = !draft[currentKind].enabled;
                await autoSave();
                await refresh();
            } else if (action === 'mode') {
                const nextType = draft[currentKind].type === 'embed' ? 'text' : 'embed';
                if (nextType === 'embed' && draft[currentKind].channelId) {
                    const targetChannel = interaction.guild.channels.cache.get(
                        draft[currentKind].channelId,
                    );
                    if (
                        targetChannel &&
                        !botHasPermission(targetChannel, ['ViewChannel', 'SendMessages', 'EmbedLinks'])
                    ) {
                        await item.followUp({
                            content: 'The bot needs View Channel, Send Messages, and Embed Links to use embeds in the selected channel.',
                            flags: MessageFlags.Ephemeral,
                        });
                        return;
                    }
                }
                draft[currentKind].type = nextType;
                await autoSave();
                await refresh(true);
            } else if (action === 'ping') {
                draft[currentKind].ping = !draft[currentKind].ping;
                await autoSave();
                await refresh();
            } else if (action === 'preview') {
                await refresh(true);
            } else if (action === 'save') {
                try {
                    await persist();
                    await item.followUp({
                        embeds: [makeNoticeEmbed('Configuration saved', `${currentKind} settings are saved for this server.`)],
                        flags: MessageFlags.Ephemeral,
                    });
                    await refresh();
                } catch (error) {
                    logger.error(`Could not save ${currentKind} greet settings for ${guildId}:`, error);
                    await item.followUp({
                        content: 'Could not save this configuration. The draft is still open; please retry.',
                        flags: MessageFlags.Ephemeral,
                    });
                }
            } else if (action === 'reset') {
                draft[currentKind] = createDefaultGreetFeature(currentKind);
                draft.selectedFieldIndex = -1;
                await autoSave();
                await refresh(true);
            }
        };

        // One collector bound to the dashboard message itself (works even when
        // interaction.channel is not cached), expiring just before the 15-minute
        // interaction-token limit so editReply keeps working.
        const collector = message.createMessageComponentCollector({
            filter: item =>
                item.user.id === interaction.user.id &&
                item.customId.startsWith('greet_editor_') &&
                item.customId.endsWith(`_${guildId}`),
            time: 14 * 60_000,
        });

        collector.on('collect', async item => {
            try {
                if (item.isStringSelectMenu() && item.customId === `greet_editor_event_${guildId}`) {
                    await handleEvent(item);
                } else if (item.isChannelSelectMenu() && item.customId === `greet_editor_channel_${guildId}`) {
                    await handleChannel(item);
                } else if (item.isStringSelectMenu() && item.customId === `greet_editor_part_${guildId}`) {
                    await handlePart(item);
                } else if (item.isButton()) {
                    await handleButton(item);
                } else if (!item.replied && !item.deferred) {
                    await item.deferUpdate();
                }
            } catch (error) {
                logger.error(`Welcome dashboard component failed (${item.customId}):`, error);
                const payload = {
                    content: 'Something went wrong with that action. Please try again.',
                    flags: MessageFlags.Ephemeral,
                };
                if (item.replied || item.deferred) await item.followUp(payload).catch(() => {});
                else await item.reply(payload).catch(() => {});
            }
        });

        collector.on('ignore', item => {
            if (item.isRepliable?.() && !item.replied && !item.deferred) {
                item
                    .reply({
                        content: 'Only the person who opened this dashboard can use it.',
                        flags: MessageFlags.Ephemeral,
                    })
                    .catch(() => {});
            }
        });

        collector.on('end', async () => {
            await interaction
                .editReply({
                    content: 'This dashboard has expired. Run `/welcome dashboard` again to keep editing.',
                    components: [],
                })
                .catch(() => {});
        });
    },
};
