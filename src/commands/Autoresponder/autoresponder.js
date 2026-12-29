import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import {
    MATCH_TYPES,
    MAX_AUTORESPONDERS_PER_GUILD,
    MAX_TRIGGER_LENGTH,
    MAX_RESPONSE_LENGTH,
    getAutoresponders,
    addAutoresponder,
    removeAutoresponder,
    toggleAutoresponder,
    editAutoresponder,
    clearAutoresponders,
} from '../../services/autoresponderService.js';

function formatMatchLabel(matchType) {
    return MATCH_TYPES.find((m) => m.value === matchType)?.name || matchType;
}

export default {
    data: new SlashCommandBuilder()
        .setName('autoresponder')
        .setDescription('wonderhoy! make me reply automatically when people say certain things!')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand((sub) =>
            sub
                .setName('add')
                .setDescription('add a brand new sparkly autoresponder!')
                .addStringOption((opt) =>
                    opt
                        .setName('trigger')
                        .setDescription('the word or phrase i should watch for!')
                        .setMaxLength(MAX_TRIGGER_LENGTH)
                        .setRequired(true),
                )
                .addStringOption((opt) =>
                    opt
                        .setName('response')
                        .setDescription('what i should say back! ({user}, {username}, {server}, {channel}, {memberCount})')
                        .setMaxLength(MAX_RESPONSE_LENGTH)
                        .setRequired(true),
                )
                .addStringOption((opt) =>
                    opt
                        .setName('match')
                        .setDescription('how i should match the trigger!')
                        .addChoices(...MATCH_TYPES)
                        .setRequired(false),
                )
                .addBooleanOption((opt) =>
                    opt
                        .setName('embed')
                        .setDescription('send my reply inside a cute #ff66bb embed?')
                        .setRequired(false),
                )
                .addBooleanOption((opt) =>
                    opt
                        .setName('case_sensitive')
                        .setDescription('should uppercase/lowercase matter?')
                        .setRequired(false),
                )
                .addIntegerOption((opt) =>
                    opt
                        .setName('cooldown')
                        .setDescription('seconds to wait before replying again in the same channel (default: 3)')
                        .setMinValue(0)
                        .setMaxValue(3600)
                        .setRequired(false),
                )
                .addChannelOption((opt) =>
                    opt
                        .setName('channel')
                        .setDescription('only trigger in this one channel (leave blank for everywhere!)')
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                        .setRequired(false),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('remove')
                .setDescription('say byebye to an autoresponder!')
                .addStringOption((opt) =>
                    opt
                        .setName('target')
                        .setDescription('the trigger or ID of the autoresponder to remove')
                        .setAutocomplete(true)
                        .setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('edit')
                .setDescription('tweak an existing autoresponder!')
                .addStringOption((opt) =>
                    opt
                        .setName('target')
                        .setDescription('the trigger or ID of the autoresponder to edit')
                        .setAutocomplete(true)
                        .setRequired(true),
                )
                .addStringOption((opt) =>
                    opt
                        .setName('response')
                        .setDescription('new message i should reply with!')
                        .setMaxLength(MAX_RESPONSE_LENGTH)
                        .setRequired(false),
                )
                .addStringOption((opt) =>
                    opt
                        .setName('match')
                        .setDescription('new match mode!')
                        .addChoices(...MATCH_TYPES)
                        .setRequired(false),
                )
                .addBooleanOption((opt) =>
                    opt
                        .setName('embed')
                        .setDescription('send reply inside a #ff66bb embed?')
                        .setRequired(false),
                )
                .addBooleanOption((opt) =>
                    opt
                        .setName('case_sensitive')
                        .setDescription('should uppercase/lowercase matter?')
                        .setRequired(false),
                )
                .addIntegerOption((opt) =>
                    opt
                        .setName('cooldown')
                        .setDescription('new cooldown in seconds (0-3600)')
                        .setMinValue(0)
                        .setMaxValue(3600)
                        .setRequired(false),
                )
                .addChannelOption((opt) =>
                    opt
                        .setName('channel')
                        .setDescription('restrict to this channel')
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                        .setRequired(false),
                )
                .addBooleanOption((opt) =>
                    opt
                        .setName('all_channels')
                        .setDescription('set true to let it trigger in every channel again!')
                        .setRequired(false),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('toggle')
                .setDescription('turn an autoresponder on or off!')
                .addStringOption((opt) =>
                    opt
                        .setName('target')
                        .setDescription('the trigger or ID of the autoresponder to toggle')
                        .setAutocomplete(true)
                        .setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('list')
                .setDescription('see all autoresponders in this server!'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('clear')
                .setDescription('poof! delete every autoresponder in this server!'),
        ),

    async autocomplete(interaction, client) {
        try {
            const focused = String(interaction.options.getFocused() || '').toLowerCase();
            const rules = await getAutoresponders(client, interaction.guildId);
            const filtered = rules
                .filter((rule) =>
                    rule.trigger.toLowerCase().includes(focused) ||
                    String(rule.id).includes(focused),
                )
                .slice(0, 25)
                .map((rule) => ({
                    name: `[#${rule.id}] ${rule.trigger} (${rule.enabled === false ? 'off' : 'on'})`.slice(0, 100),
                    value: String(rule.id),
                }));

            await interaction.respond(filtered);
        } catch (error) {
            logger.debug('autoresponder autocomplete error:', error?.message);
            await interaction.respond([]).catch(() => {});
        }
    },

    async execute(interaction, _config, client) {
        try {
            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return await replyUserError(interaction, {
                    type: ErrorTypes.PERMISSION,
                    message: 'uh oh! you need **Manage Server** permission to set up autoresponders!',
                });
            }

            const subcommand = interaction.options.getSubcommand();
            await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });

            if (subcommand === 'add') {
                const trigger = interaction.options.getString('trigger', true);
                const response = interaction.options.getString('response', true);
                const matchType = interaction.options.getString('match') || 'contains';
                const asEmbed = interaction.options.getBoolean('embed') ?? false;
                const caseSensitive = interaction.options.getBoolean('case_sensitive') ?? false;
                const cooldown = interaction.options.getInteger('cooldown') ?? 3;
                const channel = interaction.options.getChannel('channel');

                const rule = await addAutoresponder(client, interaction.guildId, {
                    trigger,
                    response,
                    matchType,
                    asEmbed,
                    caseSensitive,
                    cooldown,
                    channelId: channel?.id || null,
                    createdBy: interaction.user.id,
                });

                const embed = successEmbed(
                    'wonderhoy! autoresponder added!',
                    [
                        `**ID:** \`#${rule.id}\``,
                        `**Trigger:** \`${rule.trigger}\``,
                        `**Match:** ${formatMatchLabel(rule.matchType)}${rule.caseSensitive ? ' (case-sensitive)' : ''}`,
                        `**Reply Style:** ${rule.asEmbed ? 'Embed (#ff66bb)' : 'Plain text'}`,
                        `**Cooldown:** ${rule.cooldown}s`,
                        `**Channel:** ${rule.channelId ? `<#${rule.channelId}>` : 'Everywhere!'}`,
                        `**Response:** ${rule.response.slice(0, 500)}`,
                    ].join('\n'),
                );

                return InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
            }

            if (subcommand === 'remove') {
                const target = interaction.options.getString('target', true);
                const removed = await removeAutoresponder(client, interaction.guildId, target);

                if (!removed) {
                    return await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: `hmm, i couldn't find an autoresponder matching \`${target}\`! try \`/autoresponder list\`!`,
                    });
                }

                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed(
                        'byebye autoresponder!',
                        `removed \`#${removed.id}\` (**${removed.trigger}**)! poof!`,
                    )],
                });
            }

            if (subcommand === 'toggle') {
                const target = interaction.options.getString('target', true);
                const updated = await toggleAutoresponder(client, interaction.guildId, target);

                if (!updated) {
                    return await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: `hmm, i couldn't find an autoresponder matching \`${target}\`!`,
                    });
                }

                const statusText = updated.enabled ? 'ON! yay!' : 'OFF! sleepy time!';
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed(
                        'autoresponder toggled!',
                        `\`#${updated.id}\` (**${updated.trigger}**) is now **${statusText}**`,
                    )],
                });
            }

            if (subcommand === 'edit') {
                const target = interaction.options.getString('target', true);
                const channel = interaction.options.getChannel('channel');
                const allChannels = interaction.options.getBoolean('all_channels') ?? false;

                const updated = await editAutoresponder(client, interaction.guildId, target, {
                    response: interaction.options.getString('response'),
                    matchType: interaction.options.getString('match'),
                    asEmbed: interaction.options.getBoolean('embed') ?? undefined,
                    caseSensitive: interaction.options.getBoolean('case_sensitive') ?? undefined,
                    cooldown: interaction.options.getInteger('cooldown'),
                    channelId: channel?.id,
                    clearChannel: allChannels,
                });

                if (!updated) {
                    return await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: `hmm, i couldn't find an autoresponder matching \`${target}\`!`,
                    });
                }

                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed(
                        'sparkle! autoresponder updated!',
                        [
                            `**ID:** \`#${updated.id}\``,
                            `**Trigger:** \`${updated.trigger}\``,
                            `**Match:** ${formatMatchLabel(updated.matchType)}${updated.caseSensitive ? ' (case-sensitive)' : ''}`,
                            `**Reply Style:** ${updated.asEmbed ? 'Embed (#ff66bb)' : 'Plain text'}`,
                            `**Cooldown:** ${updated.cooldown}s`,
                            `**Channel:** ${updated.channelId ? `<#${updated.channelId}>` : 'Everywhere!'}`,
                            `**Response:** ${updated.response.slice(0, 500)}`,
                        ].join('\n'),
                    )],
                });
            }

            if (subcommand === 'list') {
                const rules = await getAutoresponders(client, interaction.guildId);
                if (!rules.length) {
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [infoEmbed(
                            'no autoresponders yet!',
                            'aww, there are none set up yet! use `/autoresponder add` to make your first one! wonderhoy!',
                        )],
                    });
                }

                const lines = rules.map((rule) => {
                    const state = rule.enabled === false ? 'OFF' : 'ON';
                    const scope = rule.channelId ? `<#${rule.channelId}>` : 'all channels';
                    const style = rule.asEmbed ? 'embed' : 'text';
                    const preview = rule.response.length > 60
                        ? `${rule.response.slice(0, 57)}...`
                        : rule.response;
                    return `**#${rule.id}** [${state}] \`${rule.trigger}\` (${formatMatchLabel(rule.matchType)}, ${style}, ${rule.cooldown}s, ${scope})\n> ${preview}`;
                });

                const description = lines.join('\n\n').slice(0, 4000);
                const embed = createEmbed({
                    title: `autoresponders (${rules.length}/${MAX_AUTORESPONDERS_PER_GUILD})`,
                    description,
                    color: 'primary',
                });

                return InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
            }

            if (subcommand === 'clear') {
                const count = await clearAutoresponders(client, interaction.guildId);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed(
                        'poof! all cleared!',
                        count > 0
                            ? `cleared **${count}** autoresponder(s)! fresh start! wonderhoy!`
                            : 'there weren\'t any autoresponders to clear anyway! ehehe!',
                    )],
                });
            }

            return await replyUserError(interaction, {
                type: ErrorTypes.VALIDATION,
                message: 'huh? i don\'t know that subcommand!',
            });
        } catch (error) {
            logger.error('autoresponder command error:', error);
            await replyUserError(interaction, {
                type: ErrorTypes.UNKNOWN,
                message: error.message || 'something wrong has happened! nuu...',
            });
        }
    },
};
