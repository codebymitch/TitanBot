import { SlashCommandBuilder, ChannelType } from 'discord.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';

import birthdaySet from './modules/birthday_set.js';
import birthdayInfo from './modules/birthday_info.js';
import birthdayList from './modules/birthday_list.js';
import birthdayRemove from './modules/birthday_remove.js';
import nextBirthdays from './modules/next_birthdays.js';
import birthdaySetchannel from './modules/birthday_setchannel.js';

export default {
    category: 'Birthday',
    data: new SlashCommandBuilder()
        .setName('birthday')
        .setDescription('Birthday system commands')
        .addSubcommand((subcommand) =>
            subcommand
                .setName('set')
                .setDescription('Set your birthday')
                .addIntegerOption((option) =>
                    option
                        .setName('month')
                        .setDescription('Birth month (1-12)')
                        .setRequired(true)
                        .setMinValue(1)
                        .setMaxValue(12),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('day')
                        .setDescription('Birth day (1-31)')
                        .setRequired(true)
                        .setMinValue(1)
                        .setMaxValue(31),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('info')
                .setDescription('View birthday information')
                .addUserOption((option) =>
                    option
                        .setName('user')
                        .setDescription('User to check birthday for')
                        .setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('list')
                .setDescription('List all birthdays in the server'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('remove')
                .setDescription('Remove your birthday'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('next')
                .setDescription('Show upcoming birthdays'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('setchannel')
                .setDescription('Set or disable the channel for birthday announcements. (Manage Server required)')
                .addChannelOption((option) =>
                    option
                        .setName('channel')
                        .setDescription('The text channel for announcements. Leave empty to disable.')
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(false),
                ),
        ),

    async execute(interaction, config, client) {
        if (!interaction) return;

        const botClient =
            client ||
            (config && typeof config === 'object' && 'user' in config ? config : interaction.client);

        try {
            const subcommand = interaction.options?.getSubcommand?.();

            switch (subcommand) {
                case 'set':
                    return await birthdaySet.execute(interaction, config, botClient);
                case 'info':
                    return await birthdayInfo.execute(interaction, config, botClient);
                case 'list':
                    return await birthdayList.execute(interaction, config, botClient);
                case 'remove':
                    return await birthdayRemove.execute(interaction, config, botClient);
                case 'next':
                    return await nextBirthdays.execute(interaction, config, botClient);
                case 'setchannel':
                    return await birthdaySetchannel.execute(interaction, config, botClient);
                default:
                    return await replyUserError(interaction, {
                        type: ErrorTypes.UNKNOWN,
                        message: 'Unknown subcommand',
                    });
            }
        } catch (error) {
            logger.error('Error executing /birthday command:', error);
            return await replyUserError(interaction, {
                type: ErrorTypes.UNKNOWN,
                message: 'Failed to execute birthday command',
            });
        }
    },
};
