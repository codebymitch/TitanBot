import { Events } from 'discord.js';
import { getReactionRoleMessage, normalizeReactionRolePanel } from '../services/reactionRoleService.js';
import { applyReactionRoleSelection } from '../services/reactionRoleAssignmentService.js';
import { getPanelEmojiKey } from '../utils/reactionRolePanel.js';
import { logger } from '../utils/logger.js';

export async function handleReactionRoleEvent(reaction, user, client, added) {
    try {
        if (user.bot) return;
        if (reaction.partial) await reaction.fetch();
        let message = reaction.message;
        if (message.partial) message = await message.fetch();
        const guild = message.guild;
        if (!guild) return;

        const storedPanel = await getReactionRoleMessage(client, guild.id, message.id);
        if (!storedPanel) return;
        const panel = normalizeReactionRolePanel(storedPanel);
        if (panel.mode !== 'reaction') return;

        const eventEmojiKey = reaction.emoji.id
            ? `custom:${reaction.emoji.id}`
            : getPanelEmojiKey(reaction.emoji.name);
        const roleId = panel.roles.find((id) =>
            getPanelEmojiKey(panel.roleSettings[id]?.emoji) === eventEmojiKey,
        );
        if (!roleId) return;

        const member = await guild.members.fetch(user.id).catch(() => null);
        if (!member) return;

        const heldRoleIds = panel.roles.filter((id) => member.roles.cache.has(id));
        const selectedRoleIds = added
            ? (panel.selectionMode === 'single' ? [roleId] : [...new Set([...heldRoleIds, roleId])])
            : heldRoleIds.filter((id) => id !== roleId);

        await applyReactionRoleSelection({ guild, member, panelData: panel, selectedRoleIds });
    } catch (error) {
        logger.warn(`Failed to process reaction role ${added ? 'add' : 'remove'} event:`, error);
    }
}

export default {
    name: Events.MessageReactionAdd,
    async execute(reaction, user, client) {
        await handleReactionRoleEvent(reaction, user, client, true);
    },
};
