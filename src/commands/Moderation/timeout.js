import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    InteractionContextType,
} from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ModerationService } from '../../services/moderation/moderationService.js';

const durationChoices = [
    { name: '5 minutes', value: 5 },
    { name: '10 minutes', value: 10 },
    { name: '30 minutes', value: 30 },
    { name: '1 hour', value: 60 },
    { name: '6 hours', value: 360 },
    { name: '1 day', value: 1440 },
    { name: '1 week', value: 10080 },
];

export default {
    data: new SlashCommandBuilder()
        .setName('timeout')
        .setDescription('Timeout a user for a specific duration.')
        .setContexts(InteractionContextType.Guild)
        .addUserOption((option) =>
            option
                .setName('target')
                .setDescription('User to timeout')
                .setRequired(true),
        )
        .addIntegerOption((option) =>
            option
                .setName('duration')
                .setDescription('Duration of the timeout')
                .setRequired(true)
                .addChoices(...durationChoices),
        )
        .addStringOption((option) =>
            option.setName('reason').setDescription('Reason for the timeout'),
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    category: 'moderation',

    async execute(interaction, config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn('Timeout interaction defer failed', {
                userId: interaction.user?.id,
                guildId: interaction.guildId,
                commandName: 'timeout',
            });
            return;
        }

        if (!interaction.guild || !interaction.member) {
            throw new TitanBotError(
                'Guild context missing',
                ErrorTypes.USER_INPUT,
                'This command can only be used inside a server.',
            );
        }

        const targetUser = interaction.options.getUser('target');
        const member = interaction.options.getMember('target');
        const durationMinutes = interaction.options.getInteger('duration');
        const reason =
            interaction.options.getString('reason') || 'No reason provided';

        if (!targetUser) {
            throw new TitanBotError(
                'Missing target user',
                ErrorTypes.USER_INPUT,
                'You must specify a user to timeout.',
                { subtype: 'invalid_user' },
            );
        }

        if (!durationMinutes || durationMinutes <= 0) {
            throw new TitanBotError(
                'Invalid duration',
                ErrorTypes.USER_INPUT,
                'You must specify a valid timeout duration.',
            );
        }

        if (targetUser.id === interaction.user?.id) {
            throw new TitanBotError(
                'Cannot timeout self',
                ErrorTypes.VALIDATION,
                'You cannot timeout yourself.',
            );
        }

        if (client?.user && targetUser.id === client.user.id) {
            throw new TitanBotError(
                'Cannot timeout bot',
                ErrorTypes.VALIDATION,
                'You cannot timeout the bot.',
            );
        }

        if (!member) {
            throw new TitanBotError(
                'Target not found',
                ErrorTypes.USER_INPUT,
                'The target user is not currently in this server.',
            );
        }

        const durationMs = durationMinutes * 60 * 1000;
        const result = await ModerationService.timeoutUser({
            guild: interaction.guild,
            member,
            moderator: interaction.member,
            durationMs,
            reason,
        });

        const durationDisplay =
            durationChoices.find((c) => c.value === durationMinutes)?.name ||
            `${durationMinutes} minutes`;

        const targetDisplay = targetUser.username || `<@${targetUser.id}>`;

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [
                successEmbed(
                    `⏳ **Timed out** ${targetDisplay} for ${durationDisplay}.`,
                    `**Reason:** ${reason}\n**Case ID:** #${result.caseId}`,
                ),
            ],
        });
    },
};
