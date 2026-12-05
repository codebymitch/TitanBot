import { getColor } from '../../config/bot.js';
import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, RoleSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ButtonBuilder, ButtonStyle, MessageFlags, ComponentType, EmbedBuilder, LabelBuilder, CheckboxBuilder, TextDisplayBuilder, AttachmentBuilder, FileUploadBuilder } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { createError, TitanBotError, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import {
    createReactionRoleMessage,
    hasDangerousPermissions,
    getAllReactionRoleMessages,
    deleteReactionRoleMessage,
    normalizeReactionRolePanel,
    validateReactionRolePanelConfig,
    isValidReactionRoleImage,
} from '../../services/reactionRoleService.js';
import { fetchAttachmentImage } from '../../utils/attachmentImage.js';
import { buildReactionRolePanelPayload, syncReactionRoleReactions } from '../../utils/reactionRolePanel.js';
import { logEvent, EVENT_TYPES } from '../../services/loggingService.js';
import {
    getReactionRolePanelStatus,
    formatPanelStatusField,
} from '../../utils/panelStatus.js';
import { startDashboardSession } from '../../utils/dashboardSession.js';
import { getReactionRoleKey } from '../../utils/database/keys.js';

const DASHBOARD_EPHEMERAL = MessageFlags.Ephemeral;
export default {
    data: new SlashCommandBuilder()
        .setName('reactroles')
        .setDescription('Manage reaction role assignments')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(subcommand =>
            subcommand
                .setName('setup')
                .setDescription('Set up a new reaction role panel')
                .addChannelOption(option => 
                    option.setName('channel')
                        .setDescription('The channel to send the reaction role message to')
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option.setName('title')
                        .setDescription('Title for the reaction role panel')
                        .setMaxLength(256)
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option.setName('description')
                        .setDescription('Description for the reaction role panel')
                        .setMaxLength(4000)
                        .setRequired(true)
                )
                .addRoleOption(option =>
                    option.setName('role1')
                        .setDescription('First role to add')
                        .setRequired(true)
                )
                .addRoleOption(option =>
                    option.setName('role2')
                        .setDescription('Second role to add')
                        .setRequired(false)
                )
                .addRoleOption(option =>
                    option.setName('role3')
                        .setDescription('Third role to add')
                        .setRequired(false)
                )
                .addRoleOption(option =>
                    option.setName('role4')
                        .setDescription('Fourth role to add')
                        .setRequired(false)
                )
                .addRoleOption(option =>
                    option.setName('role5')
                        .setDescription('Fifth role to add')
                        .setRequired(false)
                )
                .addStringOption(option =>
                    option.setName('mode')
                        .setDescription('How members choose roles')
                        .addChoices(
                            { name: 'Dropdown Menu', value: 'dropdown' },
                            { name: 'Buttons', value: 'button' },
                            { name: 'Emoji Reactions', value: 'reaction' },
                        )
                        .setRequired(false)
                )
                .addStringOption(option =>
                    option.setName('selection_mode')
                        .setDescription('Allow one role or multiple roles')
                        .addChoices(
                            { name: 'Single Role', value: 'single' },
                            { name: 'Multiple Roles', value: 'multiple' },
                        )
                        .setRequired(false)
                )
                .addStringOption(option =>
                    option.setName('color')
                        .setDescription('Embed color as a hex value, for example #5865F2')
                        .setMaxLength(7)
                        .setRequired(false)
                )
                .addBooleanOption(option =>
                    option.setName('show_role_list')
                        .setDescription('Show the available roles in the panel embed')
                        .setRequired(false)
                )
                .addStringOption(option =>
                    option.setName('image')
                        .setDescription('Panel image URL (https). Leave empty for none')
                        .setRequired(false)
                )
                .addAttachmentOption(option =>
                    option.setName('image_file')
                        .setDescription('Or upload a panel image (PNG/JPG/GIF/WEBP)')
                        .setRequired(false)
                )
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName('dashboard')
                .setDescription('Manage and configure your reaction role panels')
                .addStringOption(option =>
                    option
                        .setName('panel')
                        .setDescription('Select a reaction role panel to manage')
                        .setRequired(false)
                        .setAutocomplete(true)
                )
        ),

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'setup' && interaction._isPrefixCommand) {
            await handleSetup(interaction, true);
        } else if (subcommand === 'setup') {
            await handleSetup(interaction);
        } else if (subcommand === 'dashboard') {
            const selectedPanelId = interaction.options.getString('panel');
            await handleDashboard(interaction, selectedPanelId);
        }
    },

    async autocomplete(interaction) {
        if (interaction.commandName !== 'reactroles') return;
        if (interaction.options.getSubcommand() !== 'dashboard') return;

        // Autocomplete must respond within 3s. Build choices from stored panel data and
        // cached channels/messages only — no network fetches — to avoid DiscordAPIError 10062.
        try {
            const guildId = interaction.guild.id;
            const client = interaction.client;
            const guild = interaction.guild;

            let panels;
            try {
                panels = await getAllReactionRoleMessages(client, guildId);
            } catch {
                await interaction.respond([]).catch(() => {});
                return;
            }

            if (!panels?.length) {
                await interaction.respond([]).catch(() => {});
                return;
            }

            const choices = [];
            for (const panel of panels) {
                if (!panel.messageId || !panel.channelId) continue;

                const channel = guild.channels.cache.get(panel.channelId);
                if (!channel) continue;

                const cachedTitle = channel.messages?.cache?.get(panel.messageId)?.embeds?.[0]?.title;
                const roleCount = Array.isArray(panel.roles) ? panel.roles.length : 0;
                const label = cachedTitle
                    ? `${cachedTitle} (#${channel.name})`
                    : `#${channel.name} · ${roleCount} role${roleCount === 1 ? '' : 's'}`;

                choices.push({ name: label.substring(0, 100), value: panel.messageId });
                if (choices.length >= 25) break;
            }

            await interaction.respond(choices).catch(() => {});
        } catch {
            await interaction.respond([]).catch(() => {});
        }
    }
};

async function handleSetup(interaction, isPrefix = false) {
    const deferSuccess = await InteractionHelper.safeDefer(interaction);
    if (!deferSuccess) return;
    
    logger.info(`Reaction role setup initiated by ${interaction.user.tag} in guild ${interaction.guild.name}`);

    let channel;
    let title;
    let description;
    let mode = 'dropdown';
    let selectionMode = 'multiple';
    let color = null;
    let showRoleList = true;
    let requestedRoles = [];
    let imageUrl = null;
    let panelImageFile = null;

    if (isPrefix) {
        const args = interaction.options._positional?.slice(1) || [];
        if (args.length < 4) {
            throw createError(
                'Invalid prefix setup arguments',
                ErrorTypes.VALIDATION,
                'Use `!reactroles setup #channel "title" "description" [dropdown|button|reaction] [single|multiple] @role...`.',
            );
        }

        const channelId = args[0].match(/^<#(\d+)>$/)?.[1] || args[0];
        channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
        title = args[1];
        description = args[2];
        let roleStart = 3;
        if (['dropdown', 'button', 'reaction'].includes(args[roleStart]?.toLowerCase())) {
            mode = args[roleStart++].toLowerCase();
        }
        if (['single', 'multiple'].includes(args[roleStart]?.toLowerCase())) {
            selectionMode = args[roleStart++].toLowerCase();
        }
        const roleIds = args.slice(roleStart).map((value) => value.match(/^<@&(\d+)>$/)?.[1] || value);
        requestedRoles = await Promise.all(roleIds.map((roleId) => interaction.guild.roles.fetch(roleId).catch(() => null)));
    } else {
        channel = interaction.options.getChannel('channel');
        title = interaction.options.getString('title');
        description = interaction.options.getString('description');
        mode = interaction.options.getString('mode') || 'dropdown';
        selectionMode = interaction.options.getString('selection_mode') || 'multiple';
        color = interaction.options.getString('color');
        showRoleList = interaction.options.getBoolean('show_role_list') ?? true;
        requestedRoles = Array.from({ length: 5 }, (_, index) => interaction.options.getRole(`role${index + 1}`)).filter(Boolean);

        const rawImage = interaction.options.getString('image');
        const uploadedImage = interaction.options.getAttachment('image_file');
        if (rawImage && uploadedImage) {
            throw createError('Multiple panel images', ErrorTypes.VALIDATION, 'Pick only one: `image` (URL) or `image_file` (upload).');
        }
        if (rawImage && !isValidReactionRoleImage(rawImage)) {
            throw createError('Invalid panel image URL', ErrorTypes.VALIDATION, 'The panel image must be a valid URL starting with `http://` or `https://`.');
        }
        if (rawImage) imageUrl = rawImage.trim();
        if (uploadedImage) {
            panelImageFile = await fetchAttachmentImage(uploadedImage);
            if (!panelImageFile) {
                throw createError('Invalid panel image file', ErrorTypes.VALIDATION, 'The uploaded file must be an image (PNG/JPG/GIF/WEBP) up to 8 MB.');
            }
        }
    }

    if (!channel) {
        throw createError('Panel channel not found', ErrorTypes.VALIDATION, 'Choose a valid server text channel.');
    }
    if (!title?.trim() || !description?.trim()) {
        throw createError('Panel text missing', ErrorTypes.VALIDATION, 'A panel title and description are required.');
    }
    if (color && !/^#?[0-9a-f]{6}$/i.test(color.trim())) {
        throw createError('Invalid embed color', ErrorTypes.VALIDATION, 'Embed color must be a six-digit hex value such as `#5865F2`.');
    }
    if (!['dropdown', 'button', 'reaction'].includes(mode) || !['single', 'multiple'].includes(selectionMode)) {
        throw createError('Invalid panel mode', ErrorTypes.VALIDATION, 'Choose a supported panel mode and selection mode.');
    }

    if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
        throw createError(
            `Invalid channel type: ${channel.type}`,
            ErrorTypes.VALIDATION,
            'Please select a text or announcement channel.',
            { channelType: channel.type }
        );
    }

    const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe().catch(() => null);
    if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
        throw createError(
            'Bot missing ManageRoles permission',
            ErrorTypes.PERMISSION,
            'I need the "Manage Roles" permission to set up reaction roles.',
            { permission: 'ManageRoles' }
        );
    }
    
    const requiredChannelPermissions = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
    if (mode === 'reaction') requiredChannelPermissions.push(PermissionFlagsBits.AddReactions, PermissionFlagsBits.ReadMessageHistory);
    const channelPermissions = channel.permissionsFor(botMember);
    if (!channelPermissions?.has(requiredChannelPermissions)) {
        throw createError(
            `Bot cannot send messages in ${channel.name}`,
            ErrorTypes.PERMISSION,
            `I need View Channel, Send Messages, Embed Links${mode === 'reaction' ? ', Add Reactions, and Read Message History' : ''} permissions in ${channel}.`,
            { channelId: channel.id }
        );
    }

    const existingPanels = await getAllReactionRoleMessages(interaction.client, interaction.guildId);
    if (existingPanels && existingPanels.length >= 5) {
        throw createError(
            'Panel limit reached',
            ErrorTypes.VALIDATION,
            'Your guild has reached the maximum of 5 reaction role panels. Delete an existing panel to create a new one.',
            { maxPanels: 5, currentPanels: existingPanels.length }
        );
    }

    const roles = [];
    const roleValidationErrors = [];
    const seenRoleIds = new Set();
    
    for (const role of requestedRoles) {
        if (role) {
            if (seenRoleIds.has(role.id)) {
                roleValidationErrors.push(`**${role.name}** - This role was selected more than once`);
                continue;
            }

            if (role.position >= botMember.roles.highest.position) {
                roleValidationErrors.push(`**${role.name}** - My bot's role is positioned lower than this role in your server's role hierarchy and cannot assign it`);
                continue;
            }
            
            if (hasDangerousPermissions(role)) {
                roleValidationErrors.push(`**${role.name}** - This role has dangerous permissions (Administrator, Manage Server, etc.)`);
                continue;
            }
            
            if (role.managed) {
                roleValidationErrors.push(`**${role.name}** - This is a managed role (integration/bot role)`);
                continue;
            }
            
            if (role.id === interaction.guild.id) {
                roleValidationErrors.push(`**${role.name}** - Cannot use the @everyone role`);
                continue;
            }
            
            seenRoleIds.add(role.id);
            roles.push(role);
        }
    }
    
    if (roleValidationErrors.length > 0) {
        const errorMsg = `The following roles cannot be added:\n${roleValidationErrors.join('\n')}`;
        
        if (roles.length === 0) {
            throw createError(
                'No valid roles provided',
                ErrorTypes.VALIDATION,
                errorMsg,
                { errors: roleValidationErrors }
            );
        }
        
        await interaction.followUp({
            embeds: [warningEmbed('Role Validation Warning', errorMsg)],
            flags: MessageFlags.Ephemeral
        });
    }

    if (roles.length < 1) {
        throw createError(
            'No roles provided',
            ErrorTypes.VALIDATION,
            'You must provide at least one valid role.',
            {}
        );
    }

    const roleIds = roles.map(role => role.id);
    const panelData = normalizeReactionRolePanel({
        guildId: interaction.guildId,
        channelId: channel.id,
        messageId: 'pending',
        roles: roleIds,
        roleSettings: Object.fromEntries(roles.map((role) => [role.id, { label: role.name }])),
        title: title.trim(),
        description: description.trim(),
        color: color?.trim() || null,
        image: imageUrl,
        mode,
        selectionMode,
        showRoleList,
    });
    validateReactionRolePanelConfig(panelData);

    const panelPayload = buildReactionRolePanelPayload(panelData, interaction.guild);
    if (panelImageFile) {
        panelPayload.files = [new AttachmentBuilder(panelImageFile.buffer, { name: panelImageFile.name })];
        panelPayload.embeds[0].setImage(`attachment://${panelImageFile.name}`);
    }
    const message = await channel.send(panelPayload);
    panelData.image = panelImageFile
        ? (message.attachments.first()?.url || imageUrl || null)
        : (imageUrl || null);
    try {
        await createReactionRoleMessage(
            interaction.client,
            interaction.guildId,
            channel.id,
            message.id,
            roleIds,
            panelData,
        );
        panelData.messageId = message.id;
        if (mode === 'reaction') await syncReactionRoleReactions(message, panelData);
    } catch (saveError) {
        await deleteReactionRoleMessage(interaction.client, interaction.guildId, message.id).catch(() => {});
        await message.delete().catch(() => {});
        throw saveError;
    }

    logger.info(`Reaction role message created: ${message.id} with ${roles.length} roles by ${interaction.user.tag}`);

    try {
        await logEvent({
            client: interaction.client,
            guildId: interaction.guildId,
            eventType: EVENT_TYPES.REACTION_ROLE_CREATE,
            data: {
                description: `Reaction role panel created by ${interaction.user.tag}`,
                userId: interaction.user.id,
                channelId: channel.id,
                fields: [
                    {
                        name: 'Title',
                        value: title,
                        inline: false
                    },
                    {
                        name: 'Channel',
                        value: channel.toString(),
                        inline: true
                    },
                    {
                        name: 'Roles',
                        value: `${roles.length} roles`,
                        inline: true
                    },
                    {
                        name: 'Role List',
                        value: roles.map(r => r.toString()).join(','),
                        inline: false
                    },
                    {
                        name: 'Message Link',
                        value: message.url,
                        inline: false
                    }
                ]
            }
        });
    } catch (logError) {
        logger.warn('Failed to log reaction role creation:', logError);
    }

    await InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Success', `✅ Reaction role panel created in ${channel}!\n\n${message.url}`)]
    });
}

async function fetchPanelDiscordMessage(guild, panelData) {
    try {
        const channel = guild.channels.cache.get(panelData.channelId);
        if (!channel) return null;
        return await channel.messages.fetch(panelData.messageId).catch(() => null);
    } catch {
        return null;
    }
}

async function rebuildLivePanelMessage(guild, panelData, { throwOnError = false } = {}) {
    try {
        const channel = guild.channels.cache.get(panelData.channelId);
        if (!channel) return;
        const msg = await channel.messages.fetch(panelData.messageId).catch(() => null);
        if (!msg || !msg.embeds[0]) return;
        const currentEmbed = msg.embeds[0];
        const normalized = normalizeReactionRolePanel(panelData);
        if (!normalized.title) normalized.title = currentEmbed.title || 'Reaction Roles';
        if (!normalized.description) normalized.description = currentEmbed.description || 'Choose the roles you want.';
        if (!normalized.color && currentEmbed.color != null) normalized.color = currentEmbed.color;
        validateReactionRolePanelConfig(normalized);

        Object.assign(panelData, normalized);
        await guild.client.db.set(getReactionRoleKey(guild.id, panelData.messageId), normalized);
        await msg.edit(buildReactionRolePanelPayload(normalized, guild));
        await syncReactionRoleReactions(msg, normalized);
    } catch (error) {
        logger.warn('Could not rebuild live reaction role panel:', error.message);
        if (throwOnError) throw error;
    }
}

async function showPanelDashboard(interaction, panelData, discordMsg, guildId, guild, client, panelStatus = null) {
    if (!panelStatus && client) {
        panelStatus = await getReactionRolePanelStatus(client, guild, panelData);
        if (panelStatus.recoveredId) {
            await migrateReactionRoleMessageId(client, guildId, panelData, panelStatus.recoveredId);
            discordMsg = panelStatus.message || discordMsg;
        }
    }

    const payload = buildReactionRoleDashboardPayload(panelData, discordMsg, guildId, guild, panelStatus);
    await InteractionHelper.safeEditReply(interaction, { ...payload, flags: DASHBOARD_EPHEMERAL });
}

function buildReactionRoleDashboardPayload(panelData, discordMsg, guildId, guild, panelStatus = null) {
    const channel = guild.channels.cache.get(panelData.channelId);
    const title = discordMsg?.embeds?.[0]?.title ?? 'Untitled Panel';
    const roleList =
        panelData.roles.length > 0
            ? panelData.roles.map(id => `<@&${id}>`).join(', ')
            : '`None`';

    const showRepost = panelStatus?.exists === false && panelStatus?.reason === 'panel_deleted';

    const embed = new EmbedBuilder()
        .setTitle('Reaction Roles Dashboard')
        .setDescription(
            `**Title:** ${title}\n\nSelect an option below to modify a setting.${discordMsg ? `\n[Click Here to View Panel](${discordMsg.url})` : ''}`,
        )
        .setColor(getColor('info'))
        .addFields(
            { name: 'Panel Status', value: formatPanelStatusField(panelStatus), inline: false },
            { name: 'Channel', value: channel ? `<#${channel.id}>` : '`Not found`', inline: true },
            { name: 'Roles', value: `\`${panelData.roles.length} / 25\``, inline: true },
            { name: 'Mode', value: `\`${panelData.mode || 'dropdown'}\``, inline: true },
            { name: 'Selection', value: `\`${panelData.selectionMode || 'multiple'}\``, inline: true },
            { name: 'Panel Display', value: panelData.showRoleList === false ? '`Role list hidden`' : '`Role list shown`', inline: true },
            { name: 'Panel Image', value: panelData.image ? '`Set`' : '`Not set`', inline: true },
            { name: 'Role List', value: roleList, inline: false },
        )
        .setFooter({ text: 'Dashboard closes after 10 minutes of inactivity' })
        .setTimestamp();

    const buttons = [];

    if (showRepost) {
        buttons.push(
            new ButtonBuilder()
                .setCustomId(`rr_repost_${guildId}`)
                .setLabel('Repost Panel')
                .setStyle(ButtonStyle.Primary)
                .setEmoji('📌'),
        );
    }

    buttons.push(
        new ButtonBuilder()
            .setCustomId(`rr_edit_text_${guildId}`)
            .setLabel('Edit Panel Text')
            .setStyle(ButtonStyle.Primary)
            .setEmoji('✏️'),
        new ButtonBuilder()
            .setCustomId(`rr_delete_${guildId}`)
            .setLabel('Delete Panel')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('🗑️'),
    );

    const optionsSelect = new StringSelectMenuBuilder()
        .setCustomId(`rr_opts_${guildId}`)
        .setPlaceholder('Select an action...')
        .addOptions(
            new StringSelectMenuOptionBuilder()
                .setLabel('Add Role')
                .setDescription('Add a role to this panel (up to 25 total)')
                .setValue('add_role')
                .setEmoji('➕'),
            ...(panelData.roles.length > 0
                ? [
                      new StringSelectMenuOptionBuilder()
                          .setLabel('Remove Role')
                          .setDescription('Remove a role from this panel')
                          .setValue('remove_role')
                          .setEmoji('➖'),
                  ]
                : []),
            new StringSelectMenuOptionBuilder()
                .setLabel('Use Dropdown Menu')
                .setDescription('Members choose roles from a dropdown')
                .setValue('mode_dropdown')
                .setEmoji('📋'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Use Buttons')
                .setDescription('Members toggle roles with buttons')
                .setValue('mode_button')
                .setEmoji('🔘'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Use Emoji Reactions')
                .setDescription('Members add or remove emoji reactions')
                .setValue('mode_reaction')
                .setEmoji('😀'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Single Role Mode')
                .setDescription('Members can have one panel role at a time')
                .setValue('selection_single')
                .setEmoji('1️⃣'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Multiple Roles Mode')
                .setDescription('Members can have multiple panel roles')
                .setValue('selection_multiple')
                .setEmoji('🔢'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Customize Role Label/Emoji')
                .setDescription('Edit a role button name and emoji')
                .setValue('edit_role')
                .setEmoji('🎨'),
            new StringSelectMenuOptionBuilder()
                .setLabel(panelData.showRoleList === false ? 'Show Role List' : 'Hide Role List')
                .setDescription('Toggle role mentions in the panel embed')
                .setValue('toggle_role_list')
                .setEmoji('👁️'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Edit Panel Image')
                .setDescription('Set a banner/image via URL or upload')
                .setValue('edit_image')
                .setEmoji('🖼️'),
        );

    return {
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(buttons),
            new ActionRowBuilder().addComponents(optionsSelect),
        ],
    };
}

async function migrateReactionRoleMessageId(client, guildId, panelData, newMessageId) {
    if (!newMessageId || panelData.messageId === newMessageId) return;
    const oldKey = getReactionRoleKey(guildId, panelData.messageId);
    panelData.messageId = newMessageId;
    await client.db.set(getReactionRoleKey(guildId, newMessageId), panelData);
    await client.db.delete(oldKey).catch(() => {});
}

async function repostReactionRolePanel(guild, panelData, client, guildId, fallbackEmbed = null) {
    const channel = await guild.channels.fetch(panelData.channelId).catch(() => null);
    if (!channel) {
        throw createError(
            'Panel channel missing',
            ErrorTypes.CONFIGURATION,
            'The configured panel channel no longer exists.',
        );
    }

    const panel = normalizeReactionRolePanel(panelData);
    const roleObjects = panel.roles.map(id => guild.roles.cache.get(id)).filter(Boolean);
    if (roleObjects.length === 0) {
        throw createError(
            'No valid roles',
            ErrorTypes.VALIDATION,
            'This panel has no valid roles left to repost.',
        );
    }

    if (!panel.title) panel.title = fallbackEmbed?.title || 'Reaction Roles';
    if (!panel.description) panel.description = fallbackEmbed?.description || 'Choose the roles you want.';
    if (!panel.color && fallbackEmbed?.color != null) panel.color = fallbackEmbed.color;
    validateReactionRolePanelConfig(panel);

    const sent = await channel.send(buildReactionRolePanelPayload(panel, guild));
    Object.assign(panelData, panel);
    await migrateReactionRoleMessageId(client, guildId, panelData, sent.id);
    Object.assign(panelData, { ...panel, messageId: sent.id });
    await syncReactionRoleReactions(sent, panel);
    return sent;
}

async function handleDashboard(interaction, selectedPanelId) {
    const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: DASHBOARD_EPHEMERAL });
    if (!deferSuccess) return;

    const client = interaction.client;
    const guildId = interaction.guild.id;
    const guild = interaction.guild;

    const panels = await getAllReactionRoleMessages(client, guildId);
    if (!panels?.length) {
        throw createError(
            'No panels',
            ErrorTypes.CONFIGURATION,
            'No reaction role panels found. Use `/reactroles setup` first.',
        );
    }

    let panelData = selectedPanelId ? panels.find(p => p.messageId === selectedPanelId) : null;
    if (!panelData) {
        if (panels.length === 1) {
            panelData = panels[0];
        } else {
            throw createError(
                'Panel required',
                ErrorTypes.VALIDATION,
                'Multiple panels exist. Choose one using the **panel** option.',
            );
        }
    }

    let panelStatus = await getReactionRolePanelStatus(client, guild, panelData);
    if (panelStatus.recoveredId) {
        await migrateReactionRoleMessageId(client, guildId, panelData, panelStatus.recoveredId);
        panelStatus = await getReactionRolePanelStatus(client, guild, panelData);
    }

    const discordMsg = panelStatus.message || (await fetchPanelDiscordMessage(guild, panelData));
    panelData = normalizeReactionRolePanel(panelData);
    if (discordMsg?.embeds?.[0]) {
        panelData.title ||= discordMsg.embeds[0].title || '';
        panelData.description ||= discordMsg.embeds[0].description || '';
        panelData.color ??= discordMsg.embeds[0].color ?? null;
    }
    await client.db.set(getReactionRoleKey(guildId, panelData.messageId), panelData);
    const payload = buildReactionRoleDashboardPayload(panelData, discordMsg, guildId, guild, panelStatus);

    await startDashboardSession({
        interaction,
        ...payload,
        flags: DASHBOARD_EPHEMERAL,
        selectMenuId: `rr_opts_${guildId}`,
        buttonMatcher: (customId) =>
            customId === `rr_edit_text_${guildId}` ||
            customId === `rr_delete_${guildId}` ||
            customId === `rr_repost_${guildId}`,
        onSelect: async (selectInteraction) => {
            const selectedOption = selectInteraction.values[0];
            if (selectedOption === 'add_role') {
                await handleAddRole(selectInteraction, interaction, panelData, guildId, guild, client);
            } else if (selectedOption === 'remove_role') {
                await handleRemoveRole(selectInteraction, interaction, panelData, panels, guildId, guild, client);
            } else if (selectedOption.startsWith('mode_')) {
                await handlePanelSetting(selectInteraction, interaction, panelData, guildId, guild, client, {
                    mode: selectedOption.slice('mode_'.length),
                });
            } else if (selectedOption.startsWith('selection_')) {
                await handlePanelSetting(selectInteraction, interaction, panelData, guildId, guild, client, {
                    selectionMode: selectedOption.slice('selection_'.length),
                });
            } else if (selectedOption === 'toggle_role_list') {
                await handlePanelSetting(selectInteraction, interaction, panelData, guildId, guild, client, {
                    showRoleList: panelData.showRoleList === false,
                });
            } else if (selectedOption === 'edit_role') {
                await handleEditRole(selectInteraction, interaction, panelData, guildId, guild, client);
            } else if (selectedOption === 'edit_image') {
                await handleEditImage(selectInteraction, interaction, panelData, guildId, guild, client);
            }
        },
        onButton: async (btnInteraction) => {
            if (btnInteraction.customId === `rr_repost_${guildId}`) {
                await btnInteraction.deferUpdate();
                const fallbackEmbed = discordMsg?.embeds?.[0];
                const newMsg = await repostReactionRolePanel(
                    guild,
                    panelData,
                    client,
                    guildId,
                    fallbackEmbed,
                );
                await btnInteraction.followUp({
                    embeds: [successEmbed('Panel Reposted', `Reaction role panel restored in ${newMsg.channel}.`)],
                    flags: MessageFlags.Ephemeral,
                });
                await showPanelDashboard(
                    interaction,
                    panelData,
                    newMsg,
                    guildId,
                    guild,
                    client,
                    { exists: true, message: newMsg },
                );
                return;
            }

            if (btnInteraction.customId === `rr_edit_text_${guildId}`) {
                await handleEditText(btnInteraction, interaction, panelData, guildId, guild, client);
                return;
            }

            if (btnInteraction.customId === `rr_delete_${guildId}`) {
                await handleDeletePanel(btnInteraction, interaction, panelData, panels, guildId, guild, client);
            }
        },
    });
}

async function handlePanelSetting(selectInteraction, rootInteraction, panelData, guildId, guild, client, patch) {
    const candidate = validateReactionRolePanelConfig(normalizeReactionRolePanel({
        ...panelData,
        ...patch,
    }));

    if (candidate.mode === 'reaction') {
        const channel = guild.channels.cache.get(candidate.channelId);
        const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
        const required = [PermissionFlagsBits.AddReactions, PermissionFlagsBits.ReadMessageHistory];
        if (!channel || !me || !channel.permissionsFor(me)?.has(required)) {
            throw createError(
                'Reaction permissions missing',
                ErrorTypes.PERMISSION,
                'I need Add Reactions and Read Message History in the panel channel to use emoji reaction mode.',
            );
        }
    }

    await selectInteraction.deferUpdate();
    const previous = normalizeReactionRolePanel(panelData);
    Object.assign(panelData, candidate);
    try {
        await client.db.set(getReactionRoleKey(guildId, panelData.messageId), candidate);
        await rebuildLivePanelMessage(guild, panelData, { throwOnError: true });
    } catch (error) {
        Object.assign(panelData, previous);
        await client.db.set(getReactionRoleKey(guildId, panelData.messageId), previous).catch(() => {});
        await rebuildLivePanelMessage(guild, panelData).catch(() => {});
        throw error;
    }

    const channel = guild.channels.cache.get(panelData.channelId);
    const discordMsg = channel
        ? await channel.messages.fetch(panelData.messageId).catch(() => null)
        : null;
    await selectInteraction.followUp({
        embeds: [successEmbed('Panel Updated', 'Reaction role settings have been saved.')],
        flags: MessageFlags.Ephemeral,
    });
    await showPanelDashboard(rootInteraction, panelData, discordMsg, guildId, guild, client);
}

async function handleEditRole(selectInteraction, rootInteraction, panelData, guildId, guild, client) {
    if (!panelData.roles.length) {
        await replyUserError(selectInteraction, {
            type: ErrorTypes.VALIDATION,
            message: 'Add a role to this panel before customizing its label or emoji.',
        });
        return;
    }

    await selectInteraction.deferUpdate();
    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId('rr_edit_role_pick')
        .setPlaceholder('Choose a panel role to customize')
        .setMinValues(1)
        .setMaxValues(1);
    await selectInteraction.followUp({
        embeds: [infoEmbed('Customize Role', 'Choose a role from this panel to edit its button/dropdown label and emoji.')],
        components: [new ActionRowBuilder().addComponents(roleSelect)],
        flags: MessageFlags.Ephemeral,
    });

    const collector = rootInteraction.channel.createMessageComponentCollector({
        componentType: ComponentType.RoleSelect,
        filter: (i) => i.user.id === selectInteraction.user.id && i.customId === 'rr_edit_role_pick',
        time: 60_000,
        max: 1,
    });

    collector.on('collect', async (roleInteraction) => {
        const role = roleInteraction.roles.first();
        if (!role || !panelData.roles.includes(role.id)) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.VALIDATION,
                message: 'Choose a role that is already part of this panel.',
            });
            return;
        }

        const current = panelData.roleSettings?.[role.id] || {};
        const modal = new ModalBuilder()
            .setCustomId(`rr_role_edit_${panelData.messageId}`)
            .setTitle('Customize Panel Role')
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('role_label')
                        .setLabel('Button / dropdown name')
                        .setStyle(TextInputStyle.Short)
                        .setValue((current.label || role.name).slice(0, 80))
                        .setMaxLength(80)
                        .setRequired(false),
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('role_emoji')
                        .setLabel('Emoji (Unicode or custom emoji)')
                        .setStyle(TextInputStyle.Short)
                        .setValue((current.emoji || '').slice(0, 100))
                        .setMaxLength(100)
                        .setRequired(panelData.mode === 'reaction'),
                ),
            );
        await roleInteraction.showModal(modal);

        const submitted = await roleInteraction.awaitModalSubmit({
            filter: (i) => i.customId === `rr_role_edit_${panelData.messageId}` && i.user.id === roleInteraction.user.id,
            time: 120_000,
        }).catch(() => null);
        if (!submitted) return;

        const label = submitted.fields.getTextInputValue('role_label').trim() || role.name;
        const emoji = submitted.fields.getTextInputValue('role_emoji').trim();
        const candidate = normalizeReactionRolePanel({
            ...panelData,
            roleSettings: {
                ...panelData.roleSettings,
                [role.id]: { label, emoji },
            },
        });

        try {
            validateReactionRolePanelConfig(candidate);
        } catch (error) {
            await replyUserError(submitted, {
                type: ErrorTypes.VALIDATION,
                message: error.userMessage || error.message,
            });
            return;
        }

        await submitted.deferReply({ flags: MessageFlags.Ephemeral });
        const previous = normalizeReactionRolePanel(panelData);
        Object.assign(panelData, candidate);
        try {
            await client.db.set(getReactionRoleKey(guildId, panelData.messageId), candidate);
            await rebuildLivePanelMessage(guild, panelData, { throwOnError: true });
        } catch (error) {
            Object.assign(panelData, previous);
            await client.db.set(getReactionRoleKey(guildId, panelData.messageId), previous).catch(() => {});
            await rebuildLivePanelMessage(guild, panelData).catch(() => {});
            await submitted.editReply({
                embeds: [warningEmbed('Role Not Updated', 'The panel could not apply that emoji. Check that the emoji is valid and available to the bot.')],
            });
            return;
        }
        await submitted.editReply({
            embeds: [successEmbed('Role Updated', `${role} label and emoji have been saved.`)],
        });

        const channel = guild.channels.cache.get(panelData.channelId);
        const discordMsg = channel
            ? await channel.messages.fetch(panelData.messageId).catch(() => null)
            : null;
        await showPanelDashboard(rootInteraction, panelData, discordMsg, guildId, guild, client);
    });

    collector.on('end', (collected, reason) => {
        if (reason === 'time' && collected.size === 0) {
            replyUserError(selectInteraction, {
                type: ErrorTypes.RATE_LIMIT,
                message: 'No role selected. Nothing was changed.',
            }).catch(() => {});
        }
    });
}

async function handleEditText(buttonInteraction, rootInteraction, panelData, guildId, guild, client) {
    const channel = guild.channels.cache.get(panelData.channelId);
    const discordMsg = channel
        ? await channel.messages.fetch(panelData.messageId).catch(() => null)
        : null;

    const currentTitle = discordMsg?.embeds?.[0]?.title ?? '';
    const currentDesc = discordMsg?.embeds?.[0]?.description ?? '';
    const currentEmbedColor = discordMsg?.embeds?.[0]?.color;
    const currentColor = typeof panelData.color === 'string'
        ? panelData.color
        : (currentEmbedColor == null ? '' : `#${currentEmbedColor.toString(16).padStart(6, '0')}`);

    const modal = new ModalBuilder()
        .setCustomId('rr_edit_text')
        .setTitle('Edit Panel Text')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('panel_title')
                    .setLabel('Title')
                    .setStyle(TextInputStyle.Short)
                    .setValue(currentTitle)
                    .setMaxLength(256)
                    .setMinLength(1)
                    .setRequired(true),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('panel_description')
                    .setLabel('Description')
                    .setStyle(TextInputStyle.Paragraph)
                    .setValue(currentDesc)
                    .setMaxLength(2048)
                    .setMinLength(1)
                    .setRequired(true),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('panel_color')
                    .setLabel('Embed color hex (blank = default)')
                    .setStyle(TextInputStyle.Short)
                    .setValue(currentColor.slice(0, 7))
                    .setMaxLength(7)
                    .setRequired(false),
            ),
        );

    try {
        await buttonInteraction.showModal(modal);
    } catch (error) {
        logger.error('Error showing edit text modal:', error);
        await replyUserError(buttonInteraction, {
            type: ErrorTypes.UNKNOWN,
            message: 'Failed to show the edit panel text modal. Please try again.',
        }).catch(() => {});
        return;
    }

    const submitted = await buttonInteraction
        .awaitModalSubmit({
            filter: i => i.customId === 'rr_edit_text' && i.user.id === buttonInteraction.user.id,
            time: 120_000,
        })
        .catch(() => null);

    if (!submitted) return;

    const newTitle = submitted.fields.getTextInputValue('panel_title').trim();
    const newDescription = submitted.fields.getTextInputValue('panel_description').trim();
    const newColor = submitted.fields.getTextInputValue('panel_color').trim();
    if (newColor && !/^#?[0-9a-f]{6}$/i.test(newColor)) {
        await replyUserError(submitted, {
            type: ErrorTypes.VALIDATION,
            message: 'Embed color must be a six-digit hex value such as `#5865F2`.',
        });
        return;
    }

    const updatedPanel = normalizeReactionRolePanel({
        ...panelData,
        title: newTitle,
        description: newDescription,
        color: newColor || null,
    });
    await client.db.set(getReactionRoleKey(guildId, panelData.messageId), updatedPanel);
    Object.assign(panelData, updatedPanel);
    await rebuildLivePanelMessage(guild, panelData);

    await submitted.reply({
        embeds: [successEmbed('Panel Updated', 'The title, description, and embed color have been saved.')],
        flags: MessageFlags.Ephemeral,
    });

    const refreshedMsg = channel
        ? await channel.messages.fetch(panelData.messageId).catch(() => null)
        : null;
    await showPanelDashboard(rootInteraction, panelData, refreshedMsg, guildId, guild, client);
}

async function handleEditImage(selectInteraction, rootInteraction, panelData, guildId, guild, client) {
    const channel = guild.channels.cache.get(panelData.channelId);
    const discordMsg = channel
        ? await channel.messages.fetch(panelData.messageId).catch(() => null)
        : null;
    const currentImage = panelData.image || discordMsg?.embeds?.[0]?.image?.url || '';

    const modal = new ModalBuilder()
        .setCustomId('rr_edit_image')
        .setTitle('Edit Panel Image');

    modal.addLabelComponents(
        new LabelBuilder()
            .setLabel('Image URL (blank to remove)')
            .setTextInputComponent(
                new TextInputBuilder()
                    .setCustomId('image_url')
                    .setStyle(TextInputStyle.Short)
                    .setValue(currentImage.slice(0, 500))
                    .setMaxLength(500)
                    .setPlaceholder('https://example.com/banner.png')
                    .setRequired(false),
            ),
    );

    modal.addLabelComponents(
        new LabelBuilder()
            .setLabel('Or upload an image')
            .setFileUploadComponent(
                new FileUploadBuilder()
                    .setCustomId('image_upload')
                    .setMinValues(0)
                    .setMaxValues(1)
                    .setRequired(false),
            ),
    );

    try {
        await selectInteraction.showModal(modal);
    } catch (error) {
        logger.error('Error showing edit image modal:', error);
        await replyUserError(selectInteraction, {
            type: ErrorTypes.UNKNOWN,
            message: 'Failed to show the edit image modal. Please try again.',
        }).catch(() => {});
        return;
    }

    const submitted = await selectInteraction
        .awaitModalSubmit({
            filter: i => i.customId === 'rr_edit_image' && i.user.id === selectInteraction.user.id,
            time: 120_000,
        })
        .catch(() => null);

    if (!submitted) return;

    const urlValue = submitted.fields.fields.get('image_url')?.value?.trim?.() || '';
    const attachments = submitted.fields.fields.get('image_upload')?.attachments;
    const uploaded = attachments?.first?.() ?? attachments?.at?.(0);
    let newImage = uploaded?.url || urlValue || null;

    if (urlValue && !isValidReactionRoleImage(urlValue)) {
        await replyUserError(submitted, {
            type: ErrorTypes.VALIDATION,
            message: 'The panel image must be a valid URL starting with `http://` or `https://`.',
        });
        return;
    }
    if (newImage && typeof newImage === 'string') newImage = newImage.trim();

    await submitted.deferReply({ flags: MessageFlags.Ephemeral });
    const updatedPanel = normalizeReactionRolePanel({ ...panelData, image: newImage });
    const previous = normalizeReactionRolePanel(panelData);
    Object.assign(panelData, updatedPanel);
    try {
        await client.db.set(getReactionRoleKey(guildId, panelData.messageId), updatedPanel);
        await rebuildLivePanelMessage(guild, panelData, { throwOnError: true });
    } catch (error) {
        Object.assign(panelData, previous);
        await client.db.set(getReactionRoleKey(guildId, panelData.messageId), previous).catch(() => {});
        await rebuildLivePanelMessage(guild, panelData).catch(() => {});
        await submitted.editReply({
            embeds: [warningEmbed('Image Not Updated', 'The panel image could not be applied. Make sure the link points to a valid image.')],
        });
        return;
    }

    await submitted.editReply({
        embeds: [
            successEmbed(
                'Panel Image Updated',
                newImage ? 'The panel image has been saved.' : 'The panel image has been removed.',
            ),
        ],
    });

    const refreshedMsg = channel
        ? await channel.messages.fetch(panelData.messageId).catch(() => null)
        : null;
    await showPanelDashboard(rootInteraction, panelData, refreshedMsg, guildId, guild, client);
}

async function handleAddRole(selectInteraction, rootInteraction, panelData, guildId, guild, client) {
    await selectInteraction.deferUpdate();

    if (panelData.roles.length >= 25) {
        await replyUserError(selectInteraction, {
            type: ErrorTypes.VALIDATION,
            message: 'This panel already has the maximum of 25 roles.',
        });
        return;
    }

    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId('rr_add_role_pick')
        .setPlaceholder('Select a role to add...')
        .setMaxValues(1);

    await selectInteraction.followUp({
        embeds: [
            new EmbedBuilder()
                .setTitle('Add Role')
                .setDescription(
                    `**Current roles:** ${panelData.roles.length}/25\n\nSelect a role to add to this panel.`,
                )
                .setColor(getColor('info')),
        ],
        components: [new ActionRowBuilder().addComponents(roleSelect)],
        flags: MessageFlags.Ephemeral,
    });

    const roleCollector = rootInteraction.channel.createMessageComponentCollector({
        componentType: ComponentType.RoleSelect,
        filter: i =>
            i.user.id === selectInteraction.user.id && i.customId === 'rr_add_role_pick',
        time: 60_000,
        max: 1,
    });

    roleCollector.on('collect', async roleInteraction => {
        await roleInteraction.deferUpdate();
        const role = roleInteraction.roles.first();
        if (!role) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.VALIDATION,
                message: 'No valid role was selected.',
            });
            return;
        }

        if (panelData.roles.includes(role.id)) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.VALIDATION,
                message: `${role} is already in this panel.`,
            });
            return;
        }
        if (role.id === guild.id) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.VALIDATION,
                message: 'You cannot use @everyone.',
            });
            return;
        }
        if (role.managed) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.VALIDATION,
                message: 'Managed/bot roles cannot be used.',
            });
            return;
        }
        if (hasDangerousPermissions(role)) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.PERMISSION,
                message: 'That role has sensitive permissions (Administrator, Manage Server, etc.) and cannot be used.',
            });
            return;
        }
        if (role.position >= guild.members.me.roles.highest.position) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.PERMISSION,
                message: "That role is above my highest role in the hierarchy. Move my role above it first.",
            });
            return;
        }

        const candidate = normalizeReactionRolePanel({
            ...panelData,
            roles: [...panelData.roles, role.id],
            roleSettings: {
                ...panelData.roleSettings,
                [role.id]: { label: role.name },
            },
        });
        try {
            validateReactionRolePanelConfig(candidate);
        } catch (error) {
            await replyUserError(roleInteraction, {
                type: ErrorTypes.VALIDATION,
                message: error.userMessage || error.message,
            });
            return;
        }
        const previous = normalizeReactionRolePanel(panelData);
        Object.assign(panelData, candidate);
        const key = getReactionRoleKey(guildId, panelData.messageId);
        try {
            await client.db.set(key, panelData);
            await rebuildLivePanelMessage(guild, panelData, { throwOnError: true });
        } catch (error) {
            Object.assign(panelData, previous);
            await client.db.set(key, previous).catch(() => {});
            await rebuildLivePanelMessage(guild, panelData).catch(() => {});
            await replyUserError(roleInteraction, {
                type: ErrorTypes.CONFIGURATION,
                message: error.message || 'The panel could not be updated.',
            });
            return;
        }

        await roleInteraction.followUp({
            embeds: [successEmbed('Role Added', `${role} has been added to the panel.`)],
            flags: MessageFlags.Ephemeral,
        });

        const channel = guild.channels.cache.get(panelData.channelId);
        const discordMsg = channel
            ? await channel.messages.fetch(panelData.messageId).catch(() => null)
            : null;
        await showPanelDashboard(rootInteraction, panelData, discordMsg, guildId, guild, client);
    });

    roleCollector.on('end', (collected, reason) => {
        if (reason === 'time' && collected.size === 0) {
            replyUserError(selectInteraction, {
                type: ErrorTypes.RATE_LIMIT,
                message: 'No role selected. Nothing was changed.',
            }).catch(() => {});
        }
    });
}

async function handleRemoveRole(selectInteraction, rootInteraction, panelData, panels, guildId, guild, client) {
    await selectInteraction.deferUpdate();

    const roleOptions = panelData.roles
        .map(id => {
            const role = guild.roles.cache.get(id);
            return role ? { label: role.name.substring(0, 100), value: id } : null;
        })
        .filter(Boolean);

    if (roleOptions.length === 0) {
        await replyUserError(selectInteraction, {
            type: ErrorTypes.USER_INPUT,
            message: 'The roles on this panel no longer exist in the server.',
        });
        return;
    }

    const removeSelect = new StringSelectMenuBuilder()
        .setCustomId('rr_remove_role_pick')
        .setPlaceholder('Select a role to remove...')
        .setMaxValues(1)
        .addOptions(
            roleOptions.map(r =>
                new StringSelectMenuOptionBuilder().setLabel(r.label).setValue(r.value).setEmoji('🎭'),
            ),
        );

    await selectInteraction.followUp({
        embeds: [
            new EmbedBuilder()
                .setTitle('Remove Role')
                .setDescription('Select the role you want to remove from this panel.')
                .setColor(getColor('info')),
        ],
        components: [new ActionRowBuilder().addComponents(removeSelect)],
        flags: MessageFlags.Ephemeral,
    });

    const removeCollector = rootInteraction.channel.createMessageComponentCollector({
        componentType: ComponentType.StringSelect,
        filter: i =>
            i.user.id === selectInteraction.user.id && i.customId === 'rr_remove_role_pick',
        time: 60_000,
        max: 1,
    });

    removeCollector.on('collect', async removeInteraction => {
        await removeInteraction.deferUpdate();
        const roleId = removeInteraction.values[0];
        const role = guild.roles.cache.get(roleId);

        panelData.roles = panelData.roles.filter(id => id !== roleId);
        delete panelData.roleSettings?.[roleId];

        if (panelData.roles.length === 0) {
            const channel = guild.channels.cache.get(panelData.channelId);
            if (channel) {
                const msg = await channel.messages.fetch(panelData.messageId).catch(() => null);
                if (msg) await msg.delete().catch(() => {});
            }
            await deleteReactionRoleMessage(client, guildId, panelData.messageId);

            await removeInteraction.followUp({
                embeds: [
                    successEmbed(
                        '✅ Role Removed',
                        'That was the last role on the panel. The panel has been deleted.',
                    ),
                ],
                flags: MessageFlags.Ephemeral,
            });

            const panelIndex = panels.findIndex(p => p.messageId === panelData.messageId);
            if (panelIndex > -1) {
                panels.splice(panelIndex, 1);
            }

            if (panels.length === 0) {
                await InteractionHelper.safeEditReply(rootInteraction, {
                    embeds: [
                        new EmbedBuilder()
                            .setTitle('Reaction Roles Dashboard')
                            .setDescription('No panels remain. Use `/reactroles setup` to create one.')
                            .setColor(getColor('info')),
                    ],
                    components: [],
                    flags: DASHBOARD_EPHEMERAL,
                });
            } else {
                
                await InteractionHelper.safeEditReply(rootInteraction, {
                    embeds: [
                        new EmbedBuilder()
                            .setTitle('Reaction Roles Dashboard')
                            .setDescription('Panel deleted. Run `/reactroles dashboard` to manage another panel.')
                            .setColor(getColor('success')),
                    ],
                    components: [],
                    flags: DASHBOARD_EPHEMERAL,
                });
            }
        } else {
            const key = getReactionRoleKey(guildId, panelData.messageId);
            await client.db.set(key, panelData);
            await rebuildLivePanelMessage(guild, panelData);

            await removeInteraction.followUp({
                embeds: [
                    successEmbed(
                        '✅ Role Removed',
                        `${role ? role.toString() :`<@&${roleId}>`} has been removed from the panel.`,
                    ),
                ],
                flags: MessageFlags.Ephemeral,
            });

            const channel = guild.channels.cache.get(panelData.channelId);
            const discordMsg = channel
                ? await channel.messages.fetch(panelData.messageId).catch(() => null)
                : null;
            await showPanelDashboard(rootInteraction, panelData, discordMsg, guildId, guild, client);
        }
    });

    removeCollector.on('end', (collected, reason) => {
        if (reason === 'time' && collected.size === 0) {
            replyUserError(selectInteraction, {
                type: ErrorTypes.RATE_LIMIT,
                message: 'No role selected. Nothing was changed.',
            }).catch(() => {});
        }
    });
}

async function handleDeletePanel(btnInteraction, rootInteraction, panelData, panels, guildId, guild, client) {
    const channel = guild.channels.cache.get(panelData.channelId);
    const discordMsg = channel
        ? await channel.messages.fetch(panelData.messageId).catch(() => null)
        : null;
    const title = discordMsg?.embeds?.[0]?.title ?? 'this panel';

    const deleteModal = new ModalBuilder()
        .setCustomId('rr_delete_confirm_modal')
        .setTitle('Delete Reaction Role Panel');

    const deleteWarningText = new TextDisplayBuilder()
        .setContent(`⚠️ You are about to permanently delete the panel **${title}**. This will remove the Discord message and all associated reaction role assignments.`);

    const deleteCheckbox = new CheckboxBuilder()
        .setCustomId('delete_confirmation')
        .setDefault(false);

    const deleteCheckboxLabel = new LabelBuilder()
        .setLabel('I confirm — this cannot be undone')
        .setCheckboxComponent(deleteCheckbox);

    deleteModal
        .addTextDisplayComponents(deleteWarningText)
        .addLabelComponents(deleteCheckboxLabel);

    await btnInteraction.showModal(deleteModal);

    const submitted = await btnInteraction
        .awaitModalSubmit({
            filter: i => i.customId === 'rr_delete_confirm_modal' && i.user.id === btnInteraction.user.id,
            time: 120_000,
        })
        .catch(() => null);

    if (!submitted) {
        await showPanelDashboard(rootInteraction, panelData, discordMsg, guildId, guild, client);
        return;
    }

    const confirmed = submitted.fields.getCheckbox('delete_confirmation');

    if (!confirmed) {
        await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: 'You must tick the confirmation checkbox to delete the panel.' });
        await showPanelDashboard(rootInteraction, panelData, discordMsg, guildId, guild, client);
        return;
    }

    await submitted.deferUpdate();

    if (discordMsg) {
        await discordMsg.delete().catch(() => {});
    }
    await deleteReactionRoleMessage(client, guildId, panelData.messageId);

    try {
        await logEvent({
            client,
            guildId,
            eventType: EVENT_TYPES.REACTION_ROLE_DELETE,
            data: {
                description: `Reaction role panel deleted by ${submitted.user.tag}`,
                userId: submitted.user.id,
                channelId: panelData.channelId,
                fields: [
                    { name: 'Panel', value: title, inline: true },
                    { name: 'Channel', value: channel ? channel.toString() : 'Unknown', inline: true },
                ],
            },
        });
    } catch (logErr) {
        logger.warn('Failed to log reaction role deletion:', logErr);
    }

    await submitted.followUp({
        embeds: [successEmbed('Panel Deleted', `**${title}** has been deleted.`)],
        flags: MessageFlags.Ephemeral,
    });

    const panelIndex = panels.findIndex(p => p.messageId === panelData.messageId);
    if (panelIndex > -1) {
        panels.splice(panelIndex, 1);
    }

    if (panels.length === 0) {
        await InteractionHelper.safeEditReply(rootInteraction, {
            embeds: [
                new EmbedBuilder()
                    .setTitle('Reaction Roles Dashboard')
                    .setDescription('No panels remain. Use `/reactroles setup` to create one.')
                    .setColor(getColor('info')),
            ],
            components: [],
            flags: DASHBOARD_EPHEMERAL,
        });
    } else {
        await InteractionHelper.safeEditReply(rootInteraction, {
            embeds: [
                new EmbedBuilder()
                    .setTitle('Reaction Roles Dashboard')
                    .setDescription('Panel deleted. Run `/reactroles dashboard` to manage another panel.')
                    .setColor(getColor('success')),
            ],
            components: [],
            flags: DASHBOARD_EPHEMERAL,
        });
    }
}
