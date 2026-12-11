import { EmbedBuilder, MessageFlags } from 'discord.js';
import { getColor } from '../../config/bot.js';
import { getReactionRoleMessage, normalizeReactionRolePanel } from '../../services/reactionRoleService.js';
import { toggleReactionRole } from '../../services/reactionRoleAssignmentService.js';
import { handleInteractionError } from '../../utils/errorHandler.js';

export default {
    name: 'reaction_role_button',

    async execute(interaction, client, args = []) {
        try {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            if (!interaction.inGuild()) {
                throw new Error('Reaction role buttons can only be used inside a server.');
            }

            const [roleId] = args;
            const messageId = interaction.message.id;
            if (!messageId || !roleId) {
                throw new Error('This reaction role button is invalid.');
            }

            const storedPanel = await getReactionRoleMessage(client, interaction.guildId, messageId);
            const panel = storedPanel ? normalizeReactionRolePanel(storedPanel) : null;
            if (!panel || panel.mode !== 'button') {
                throw new Error('This reaction role panel is no longer active.');
            }

            const member = interaction.member.roles?.cache
                ? interaction.member
                : await interaction.guild.members.fetch(interaction.user.id);
            const result = await toggleReactionRole({
                guild: interaction.guild,
                member,
                panelData: panel,
                roleId,
            });
            const lines = [
                ...result.added.map((name) => `Added **${name}**.`),
                ...result.removed.map((name) => `Removed **${name}**.`),
                ...(result.skipped.length ? [`Could not update ${result.skipped.length} role(s). Check role permissions and hierarchy.`] : []),
            ];
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setDescription(lines.join('\n') || 'No role changes were needed.')
                        .setColor(result.skipped.length ? getColor('warning') : getColor('success')),
                ],
            });
        } catch (error) {
            await handleInteractionError(interaction, error, {
                type: 'button',
                customId: interaction.customId,
                handler: 'reaction_role_button',
            });
        }
    },
};
