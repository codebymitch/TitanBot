import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ChannelType,
    EmbedBuilder
} from 'discord.js';
import { getColor } from '../../config/bot.js';
import { logger } from '../../utils/logger.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import {
    initializeJoinToCreate,
    getConfiguration,
    hasManageGuildPermission,
    updateTemporaryChannelInfo,
    validateChannelNameTemplate,
    validateUserLimit,
    validateBitrate
} from '../../services/joinToCreateService.js';
import {
    getTemporaryChannelInfo,
    saveJoinToCreateConfig
} from '../../utils/database.js';

const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const DEFAULT_TEMPLATE = "{username}'s Room";

export default {
    data: new SlashCommandBuilder()
        .setName('voicemaster')
        .setDescription('Set up and manage temporary voice channels.')
        .setDMPermission(false)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('setup')
                .setDescription('Create the VoiceMaster trigger channel.')
                .addChannelOption((option) =>
                    option.setName('category')
                        .setDescription('Category for the trigger and temporary channels.')
                        .addChannelTypes(ChannelType.GuildCategory)
                )
                .addStringOption((option) =>
                    option.setName('channel_name')
                        .setDescription('Temporary channel name template.')
                        .setMaxLength(100)
                )
                .addIntegerOption((option) =>
                    option.setName('user_limit')
                        .setDescription('Maximum members per room; 0 means unlimited.')
                        .setMinValue(0)
                        .setMaxValue(99)
                )
                .addIntegerOption((option) =>
                    option.setName('bitrate')
                        .setDescription('Room bitrate in kbps (8–384).')
                        .setMinValue(8)
                        .setMaxValue(384)
                )
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('reset')
                .setDescription('Delete VoiceMaster channels and server configuration.')
                .addBooleanOption((option) =>
                    option.setName('confirm')
                        .setDescription('Confirm deletion of tracked trigger and temporary rooms.')
                        .setRequired(true)
                )
        )
        .addSubcommand((subcommand) => subcommand.setName('lock').setDescription('Lock your voice channel.'))
        .addSubcommand((subcommand) => subcommand.setName('unlock').setDescription('Unlock your voice channel.'))
        .addSubcommand((subcommand) => subcommand.setName('ghost').setDescription('Hide your voice channel from the channel list.'))
        .addSubcommand((subcommand) => subcommand.setName('unghost').setDescription('Make your hidden voice channel visible again.'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('name')
                .setDescription('Rename your voice channel.')
                .addStringOption((option) => option.setName('name').setDescription('New channel name.').setRequired(true).setMaxLength(100))
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('status')
                .setDescription('Set your voice channel status; enter “clear” to remove it.')
                .addStringOption((option) => option.setName('status').setDescription('Status text, or “clear”.').setRequired(true).setMaxLength(500))
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('limit')
                .setDescription('Set the member limit for your voice channel.')
                .addIntegerOption((option) => option.setName('limit').setDescription('Maximum members; 0 means unlimited.').setRequired(true).setMinValue(0).setMaxValue(99))
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('bitrate')
                .setDescription('Set the bitrate for your voice channel.')
                .addIntegerOption((option) => option.setName('bitrate').setDescription('Bitrate in kbps (8–384).').setRequired(true).setMinValue(8).setMaxValue(384))
        )
        .addSubcommand((subcommand) => subcommand.setName('music').setDescription('Toggle Music Only mode for your voice channel.'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('role')
                .setDescription('Give a role to members while they are in your voice channel; omit to clear it.')
                .addRoleOption((option) => option.setName('role').setDescription('Role to give while members are in your room.'))
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('permit')
                .setDescription('Allow a member or role to join your voice channel.')
                .addMentionableOption((option) => option.setName('target').setDescription('Member or role to allow.').setRequired(true))
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('reject')
                .setDescription('Block a member or role from joining your voice channel.')
                .addMentionableOption((option) => option.setName('target').setDescription('Member or role to block.').setRequired(true))
        )
        .addSubcommand((subcommand) => subcommand.setName('claim').setDescription('Claim a VoiceMaster room whose owner has left.'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('transfer')
                .setDescription('Transfer ownership of your voice channel to another member.')
                .addUserOption((option) => option.setName('member').setDescription('Member currently in your room.').setRequired(true))
        )
        .addSubcommand((subcommand) => subcommand.setName('menu').setDescription('View the VoiceMaster server setup and settings.'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('config')
                .setDescription('View or edit settings for your voice channel.')
                .addStringOption((option) => option.setName('name').setDescription('New channel name.').setMaxLength(100))
                .addIntegerOption((option) => option.setName('limit').setDescription('Member limit; 0 means unlimited.').setMinValue(0).setMaxValue(99))
                .addIntegerOption((option) => option.setName('bitrate').setDescription('Bitrate in kbps (8–384).').setMinValue(8).setMaxValue(384))
                .addStringOption((option) => option.setName('status').setDescription('Status text; “clear” removes it.').setMaxLength(500))
        )
        .addSubcommand((subcommand) => subcommand.setName('info').setDescription('See the current settings for your voice channel.'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('dashboard')
                .setDescription('View the existing Join to Create trigger configuration.')
                .addChannelOption((option) =>
                    option.setName('trigger_channel')
                        .setDescription('Trigger channel to inspect; defaults to the configured channel.')
                        .addChannelTypes(ChannelType.GuildVoice)
                )
        ),
    category: 'JoinToCreate',

    async execute(interaction, config, client) {
        try {
            await InteractionHelper.safeDefer(interaction, EPHEMERAL);
            const subcommand = interaction.options.getSubcommand();
            let message;

            if (subcommand === 'setup') {
                requireServerManager(interaction);
                message = await setupVoiceMaster(interaction, client);
            } else if (subcommand === 'reset') {
                requireServerManager(interaction);
                message = await resetVoiceMaster(interaction, client);
            } else if (subcommand === 'menu') {
                requireServerManager(interaction);
                message = await buildServerMenu(interaction, client);
            } else if (subcommand === 'dashboard') {
                requireServerManager(interaction);
                message = await buildDashboard(interaction, client);
            } else {
                message = await runRoomCommand(interaction, client, subcommand);
            }

            return InteractionHelper.safeEditReply(interaction, {
                ...message,
                allowedMentions: { parse: [], users: [], roles: [] }
            });
        } catch (error) {
            const content = error instanceof TitanBotError
                ? error.userMessage || 'That VoiceMaster action could not be completed.'
                : 'That VoiceMaster action could not be completed. Check the bot permissions and try again.';

            if (error instanceof TitanBotError) {
                logger.debug(`VoiceMaster validation error [${error.type}]: ${error.message}`, error.context || {});
            } else {
                logger.error('VoiceMaster command failed:', error);
            }

            if (interaction.deferred || interaction.replied) {
                return InteractionHelper.safeEditReply(interaction, { content, embeds: [], components: [] });
            }
            return interaction.reply({ content, ...EPHEMERAL }).catch(() => null);
        }
    }
};

async function setupVoiceMaster(interaction, client) {
    const guildId = interaction.guild.id;
    const current = await getConfiguration(client, guildId);
    const triggerChannels = Array.isArray(current.triggerChannels) ? current.triggerChannels : [];
    const activeTriggers = [];
    const category = interaction.options.getChannel('category');
    const requestedName = interaction.options.getString('channel_name');
    const requestedLimit = interaction.options.getInteger('user_limit');
    const requestedBitrate = interaction.options.getInteger('bitrate');

    for (const channelId of triggerChannels) {
        const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
        if (channel) activeTriggers.push(channel);
    }

    if (activeTriggers.length) {
        const trigger = activeTriggers[0];
        const previous = current.channelOptions?.[trigger.id] || {};
        const nameTemplate = requestedName ?? previous.nameTemplate ?? current.channelNameTemplate ?? DEFAULT_TEMPLATE;
        const userLimit = requestedLimit ?? previous.userLimit ?? current.userLimit ?? 0;
        const bitrate = requestedBitrate ?? Math.round((previous.bitrate ?? current.bitrate ?? 64000) / 1000);
        const categoryId = category?.id ?? previous.categoryId ?? current.categoryId ?? trigger.parentId;
        validateChannelNameTemplate(nameTemplate);
        validateUserLimit(userLimit);
        validateBitrate(bitrate);

        if (category && trigger.parentId !== category.id) {
            await trigger.setParent(category.id, { lockPermissions: false, reason: 'VoiceMaster setup update' });
        }

        await saveVoiceMasterConfig(client, guildId, {
            channelNameTemplate: nameTemplate,
            userLimit,
            bitrate: bitrate * 1000,
            categoryId,
            channelOptions: {
                ...(current.channelOptions || {}),
                [trigger.id]: { ...previous, nameTemplate, userLimit, bitrate: bitrate * 1000, categoryId }
            }
        });
        return {
            embeds: [new EmbedBuilder()
                .setColor(getColor('success'))
                .setTitle('VoiceMaster settings updated')
                .setDescription(`Trigger: ${trigger}\n**Room name:** \`${nameTemplate}\`\n**Member limit:** ${userLimit || 'Unlimited'}\n**Bitrate:** ${bitrate} kbps`)]
        };
    }
    if (triggerChannels.length) {
        await saveVoiceMasterConfig(client, guildId, {
            enabled: false,
            triggerChannels: [],
            channelOptions: {}
        });
    }

    const nameTemplate = requestedName || DEFAULT_TEMPLATE;
    const userLimit = requestedLimit ?? 0;
    const bitrate = requestedBitrate ?? 64;
    validateChannelNameTemplate(nameTemplate);
    validateUserLimit(userLimit);
    validateBitrate(bitrate);
    let trigger = null;

    try {
        trigger = await interaction.guild.channels.create({
            name: 'Join to Create',
            type: ChannelType.GuildVoice,
            parent: category?.id || undefined,
            permissionOverwrites: [{
                id: interaction.guild.id,
                allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect]
            }]
        });

        await initializeJoinToCreate(client, guildId, trigger.id, {
            nameTemplate,
            userLimit,
            bitrate: bitrate * 1000,
            categoryId: category?.id || null
        });
    } catch (error) {
        if (trigger) await trigger.delete('VoiceMaster setup failed').catch(() => null);
        throw error;
    }

    return {
        embeds: [new EmbedBuilder()
            .setColor(getColor('success'))
            .setTitle('VoiceMaster is set up')
            .setDescription(`Join ${trigger} to create a temporary room.\n\n**Room name:** \`${nameTemplate}\`\n**Member limit:** ${userLimit || 'Unlimited'}\n**Bitrate:** ${bitrate} kbps`)
            .setFooter({ text: 'Use /voicemaster menu to review server settings.' })]
    };
}

async function resetVoiceMaster(interaction, client) {
    if (!interaction.options.getBoolean('confirm')) {
        throw userError('Reset was cancelled. Run `/voicemaster reset` again with **confirm: true** to delete the tracked channels and settings.');
    }

    const guildId = interaction.guild.id;
    const current = await getConfiguration(client, guildId);
    const channelIds = new Set([
        ...(current.triggerChannels || []),
        ...Object.keys(current.temporaryChannels || {})
    ]);
    let deleted = 0;

    for (const channelId of channelIds) {
        const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
        if (channel) {
            await channel.delete('VoiceMaster reset');
            deleted += 1;
        }
    }

    await saveVoiceMasterConfig(client, guildId, {
        enabled: false,
        triggerChannels: [],
        categoryId: null,
        channelNameTemplate: DEFAULT_TEMPLATE,
        userLimit: 0,
        bitrate: 64000,
        channelOptions: {},
        temporaryChannels: {}
    });

    return { content: `VoiceMaster was reset. Deleted ${deleted} tracked channel${deleted === 1 ? '' : 's'} and cleared its settings.` };
}

async function buildServerMenu(interaction, client) {
    const config = await getConfiguration(client, interaction.guild.id);
    const triggers = (config.triggerChannels || []).map((id) => `<#${id}>`).join(', ') || 'Not set up';
    const tempCount = Object.keys(config.temporaryChannels || {}).length;
    const embed = new EmbedBuilder()
        .setColor(getColor('info'))
        .setTitle('VoiceMaster server settings')
        .setDescription(`**Trigger channels:** ${triggers}\n**Active tracked rooms:** ${tempCount}\n**Default room name:** \`${config.channelNameTemplate || DEFAULT_TEMPLATE}\`\n**Default member limit:** ${config.userLimit || 'Unlimited'}\n**Default bitrate:** ${Math.round((config.bitrate || 64000) / 1000)} kbps`)
        .addFields({
            name: 'Setup actions',
            value: 'Use `/voicemaster setup` to configure a trigger. Use `/voicemaster reset confirm:true` to delete tracked rooms and clear the setup.'
        });
    return { embeds: [embed] };
}

async function buildDashboard(interaction, client) {
    const config = await getConfiguration(client, interaction.guild.id);
    const requested = interaction.options.getChannel('trigger_channel');
    const trigger = requested || await interaction.guild.channels.fetch(config.triggerChannels?.[0]).catch(() => null);
    if (!trigger || !config.triggerChannels?.includes(trigger.id)) {
        throw userError('That channel is not the configured Join to Create trigger. Run `/voicemaster menu` to see the current setup.');
    }
    const options = config.channelOptions?.[trigger.id] || {};
    const embed = new EmbedBuilder()
        .setColor(getColor('info'))
        .setTitle('Join to Create dashboard')
        .setDescription(`**Trigger:** ${trigger}\n**Room name:** \`${options.nameTemplate || config.channelNameTemplate || DEFAULT_TEMPLATE}\`\n**Member limit:** ${(options.userLimit ?? config.userLimit ?? 0) || 'Unlimited'}\n**Bitrate:** ${Math.round((options.bitrate ?? config.bitrate ?? 64000) / 1000)} kbps`)
        .setFooter({ text: 'Change server defaults with /voicemaster setup or reset this setup from /voicemaster menu.' });
    return { embeds: [embed] };
}

async function runRoomCommand(interaction, client, subcommand) {
    if (subcommand === 'claim') {
        const { channel, info } = await getCurrentTemporaryRoom(interaction, client);
        if (channel.members.has(info.ownerId)) {
            throw userError('The current room owner is still in this channel.');
        }
        await changeOwner(client, channel, info, interaction.member);
        return { content: `You now own ${channel}.` };
    }

    const { channel, info } = await getCurrentTemporaryRoom(interaction, client);
    if (info.ownerId !== interaction.user.id && !interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        throw userError('You need to own this temporary voice channel to use that command.');
    }

    switch (subcommand) {
        case 'lock':
            await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: false });
            await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { locked: true });
            return { content: `${channel} is locked. You and members you permit can still join.` };
        case 'unlock':
            await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: true });
            await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { locked: false });
            return { content: `${channel} is unlocked.` };
        case 'ghost':
            await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false });
            await channel.permissionOverwrites.edit(info.ownerId, { ViewChannel: true });
            for (const overwrite of channel.permissionOverwrites.cache.values()) {
                if (overwrite.id !== interaction.guild.id && overwrite.id !== info.ownerId && overwrite.allow.has(PermissionFlagsBits.Connect)) {
                    await channel.permissionOverwrites.edit(overwrite.id, { ViewChannel: true });
                }
            }
            await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { ghosted: true });
            return { content: `${channel} is hidden from the channel list. You and permitted members can still see it.` };
        case 'unghost':
            await channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: true });
            for (const overwrite of channel.permissionOverwrites.cache.values()) {
                if (overwrite.id !== interaction.guild.id) {
                    await channel.permissionOverwrites.edit(overwrite.id, { ViewChannel: null });
                }
            }
            await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { ghosted: false });
            return { content: `${channel} is visible again.` };
        case 'name': {
            const name = interaction.options.getString('name').trim().replace(/[\r\n\t]/g, ' ').slice(0, 100);
            if (!name) throw userError('Enter a channel name.');
            await channel.setName(name, `VoiceMaster rename by ${interaction.user.tag}`);
            return { content: `Renamed your room to **${name}**.` };
        }
        case 'status': {
            const status = interaction.options.getString('status').trim();
            const nextStatus = status.toLowerCase() === 'clear' ? null : status;
            await setVoiceChannelStatus(channel, nextStatus);
            await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { voiceStatus: nextStatus });
            return { content: status.toLowerCase() === 'clear' ? 'Voice channel status cleared.' : `Voice channel status set to **${status}**.` };
        }
        case 'limit': {
            const limit = interaction.options.getInteger('limit');
            await channel.setUserLimit(limit, `VoiceMaster limit by ${interaction.user.tag}`);
            return { content: limit === 0 ? 'Your room is now unlimited.' : `Your room limit is now **${limit}**.` };
        }
        case 'bitrate': {
            const bitrate = interaction.options.getInteger('bitrate');
            await channel.setBitrate(bitrate * 1000, `VoiceMaster bitrate by ${interaction.user.tag}`);
            return { content: `Your room bitrate is now **${bitrate} kbps**.` };
        }
        case 'music': {
            const enabled = !info.musicOnly;
            await channel.permissionOverwrites.edit(interaction.guild.id, { Speak: enabled ? false : null });
            await channel.permissionOverwrites.edit(info.ownerId, { Speak: enabled ? false : null });
            await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { musicOnly: enabled });
            return { content: enabled ? 'Music Only mode is on. Members in this room cannot speak.' : 'Music Only mode is off.' };
        }
        case 'role':
            return assignVoiceRole(interaction, client, channel, info);
        case 'permit':
        case 'reject': {
            const target = interaction.options.getMentionable('target');
            const allowed = subcommand === 'permit';
            if (!allowed && target.id === info.ownerId) throw userError('The room owner cannot be blocked from their own room.');
            const overwrite = { Connect: allowed };
            if (info.ghosted) overwrite.ViewChannel = allowed || target.id === info.ownerId;
            await channel.permissionOverwrites.edit(target.id, overwrite);
            return { content: allowed ? `${target} can now join ${channel}.` : `${target} is blocked from joining ${channel}.` };
        }
        case 'transfer': {
            const member = await interaction.guild.members.fetch(interaction.options.getUser('member').id);
            if (!channel.members.has(member.id)) throw userError('The new owner must be in your voice channel.');
            await changeOwner(client, channel, info, member);
            return { content: `Voice channel ownership transferred to ${member}.` };
        }
        case 'config':
            return editOrShowRoomConfig(interaction, client, channel, info);
        case 'info':
            return { embeds: [roomInfoEmbed(channel, info)] };
        default:
            throw userError('That VoiceMaster command is not available.');
    }
}

async function getCurrentTemporaryRoom(interaction, client) {
    const channel = interaction.member.voice?.channel;
    if (!channel || channel.type !== ChannelType.GuildVoice) {
        throw userError('Join one of your temporary voice channels first.');
    }
    const info = await getTemporaryChannelInfo(client, interaction.guild.id, channel.id);
    if (!info) throw userError('This is not a tracked VoiceMaster room.');
    return { channel, info };
}

async function changeOwner(client, channel, info, member) {
    const previousOwnerId = info.ownerId;
    await updateTemporaryChannelInfo(client, channel.guild.id, channel.id, { ownerId: member.id });
    if (previousOwnerId !== member.id) {
        await channel.permissionOverwrites.edit(previousOwnerId, { MoveMembers: null }).catch(() => null);
    }
    await channel.permissionOverwrites.edit(member.id, {
        Connect: true,
        Speak: info.musicOnly ? false : true,
        MoveMembers: true,
        PrioritySpeaker: true,
        ViewChannel: true
    });
}

async function assignVoiceRole(interaction, client, channel, info) {
    const role = interaction.options.getRole('role');
    const botMember = interaction.guild.members.me;
    if ((role || info.autoRoleId) && !botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
        throw userError('I need **Manage Roles** permission to assign or remove the VoiceMaster role.');
    }
    if (role && (role.managed || !botMember || role.position >= botMember.roles.highest.position)) {
        throw userError('I can only give roles below my highest server role. Move my bot role above the selected role, then try again.');
    }

    const previousRoleId = info.autoRoleId;
    let failures = 0;
    for (const member of channel.members.values()) {
        if (previousRoleId) await member.roles.remove(previousRoleId).catch(() => null);
        if (role) await member.roles.add(role).catch((error) => {
            failures += 1;
            logger.warn(`VoiceMaster could not apply auto-role ${role.id} to ${member.id}: ${error.message}`);
        });
    }
    await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { autoRoleId: role?.id || null });
    if (failures) {
        return { content: `Saved ${role} for future room joins, but could not apply it to ${failures} current member${failures === 1 ? '' : 's'}. Check my role permissions and hierarchy.` };
    }
    return { content: role ? `Members in ${channel} will receive ${role} while they are in the room.` : 'The automatic voice role was cleared.' };
}

async function editOrShowRoomConfig(interaction, client, channel, info) {
    const name = interaction.options.getString('name');
    const limit = interaction.options.getInteger('limit');
    const bitrate = interaction.options.getInteger('bitrate');
    const status = interaction.options.getString('status');
    const updates = [];

    if (name !== null) {
        const safeName = name.trim().replace(/[\r\n\t]/g, ' ').slice(0, 100);
        if (!safeName) throw userError('Enter a channel name.');
        await channel.setName(safeName, `VoiceMaster config by ${interaction.user.tag}`);
        updates.push(`name: **${safeName}**`);
    }
    if (limit !== null) {
        await channel.setUserLimit(limit, `VoiceMaster config by ${interaction.user.tag}`);
        updates.push(`limit: **${limit || 'Unlimited'}**`);
    }
    if (bitrate !== null) {
        await channel.setBitrate(bitrate * 1000, `VoiceMaster config by ${interaction.user.tag}`);
        updates.push(`bitrate: **${bitrate} kbps**`);
    }
    if (status !== null) {
        const nextStatus = status.trim().toLowerCase() === 'clear' ? null : status.trim();
        await setVoiceChannelStatus(channel, nextStatus);
        await updateTemporaryChannelInfo(client, interaction.guild.id, channel.id, { voiceStatus: nextStatus });
        updates.push(nextStatus === null ? 'status cleared' : `status: **${nextStatus}**`);
    }

    if (updates.length) return { content: `Updated ${channel}: ${updates.join(', ')}.` };
    return { embeds: [roomInfoEmbed(channel, info)] };
}

function roomInfoEmbed(channel, info) {
    return new EmbedBuilder()
        .setColor(getColor('info'))
        .setTitle('Voice channel settings')
        .setDescription(`${channel}`)
        .addFields(
            { name: 'Owner', value: `<@${info.ownerId}>`, inline: true },
            { name: 'Members', value: String(channel.members.size), inline: true },
            { name: 'Limit', value: channel.userLimit ? String(channel.userLimit) : 'Unlimited', inline: true },
            { name: 'Bitrate', value: `${Math.round(channel.bitrate / 1000)} kbps`, inline: true },
            { name: 'Locked', value: info.locked ? 'Yes' : 'No', inline: true },
            { name: 'Hidden', value: info.ghosted ? 'Yes' : 'No', inline: true },
            { name: 'Music Only', value: info.musicOnly ? 'On' : 'Off', inline: true },
            { name: 'Voice role', value: info.autoRoleId ? `<@&${info.autoRoleId}>` : 'None', inline: true },
            { name: 'Status', value: info.voiceStatus || 'None', inline: false }
        );
}

async function setVoiceChannelStatus(channel, status) {
    await channel.client.rest.put(`/channels/${channel.id}/voice-status`, {
        body: { status }
    });
}

function requireServerManager(interaction) {
    if (!hasManageGuildPermission(interaction.member)) {
        throw new TitanBotError(
            'User lacks ManageGuild permission',
            ErrorTypes.PERMISSION,
            'You need **Manage Server** permission to use this server setup command.'
        );
    }
}

function userError(message) {
    return new TitanBotError(message, ErrorTypes.USER_INPUT, message, { expected: true, suppressErrorLog: true });
}

async function saveVoiceMasterConfig(client, guildId, updates) {
    const current = await getConfiguration(client, guildId);
    const saved = await saveJoinToCreateConfig(client, guildId, { ...current, ...updates });
    if (!saved) {
        throw new TitanBotError(
            'VoiceMaster settings could not be saved',
            ErrorTypes.DATABASE,
            'I could not save the VoiceMaster settings. Please try again.'
        );
    }
}
