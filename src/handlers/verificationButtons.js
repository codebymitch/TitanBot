import { MessageFlags } from 'discord.js';
import { successEmbed } from '../utils/embeds.js';
import { verifyUser } from '../services/verificationService.js';
import { handleInteractionError, replyUserError, ErrorTypes } from '../utils/errorHandler.js';
import { logger } from '../utils/logger.js';
import { InteractionHelper } from '../utils/interactionHelper.js';
import { getWelcomeConfig } from '../utils/database.js';
import { sendWelcomeMessage } from '../utils/welcome.js';

export async function handleVerificationButton(interaction, client) {
    try {
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });

        if (!interaction.guild) {
            return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'This button can only be used in a server.' });
        }

        const guild = interaction.guild;
        const userId = interaction.user.id;

        logger.debug('User clicked verify button', {
            guildId: guild.id,
            userId,
            userTag: interaction.user.tag
        });

        const result = await verifyUser(client, guild.id, userId, {
            source: 'button_click',
            moderatorId: null
        });

        // The join event intentionally withholds the welcome until verification.
        // Deliver it here for both new and previously-verified members so a prior
        // partial failure (for example, a missing role or unavailable channel) can be retried.
        try {
            const member = await guild.members.fetch(userId);
            const welcomeConfig = await getWelcomeConfig(client, guild.id);
            const welcomeResult = await sendWelcomeMessage(member, welcomeConfig);
            if (!welcomeResult.sent && !['already_sent', 'welcome_not_configured'].includes(welcomeResult.reason)) {
                logger.warn('Member verified but configured welcome message was not delivered', {
                    guildId: guild.id, userId, reason: welcomeResult.reason
                });
            }
        } catch (welcomeError) {
            logger.error('Member verification succeeded but post-verification welcome delivery failed', {
                guildId: guild.id, userId, error: welcomeError.message
            });
        }

        if (result.status === 'already_verified') {
            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed(
                    'Already Verified',
                    'Your account is already verified. I also rechecked your Uber Eats ticket-access role and welcome-message setup.'
                )]
            });
        }

        logger.info('User verified via button', {
            guildId: guild.id,
            userId,
            roleName: result.roleName
        });

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed(
                "✅ Verification Successful!",
                `You have been verified and given the **${result.roleName}** role!\n\nYou now have access to all server channels and features. Welcome! 🎉`
            )],
        });

    } catch (error) {
        logger.error('Error in verification button handler', {
            error: error.message,
            guildId: interaction.guild?.id,
            userId: interaction.user.id
        });

        await handleInteractionError(
            interaction,
            error,
            { command: 'verify_button', action: 'verification' }
        );
    }
}

export default {
    customId: "verify_user",
    execute: handleVerificationButton
};