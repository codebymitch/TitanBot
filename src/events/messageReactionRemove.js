import { Events, PermissionFlagsBits } from 'discord.js';
import { getReactionRoleMessage } from '../services/reactionRoleService.js';

export default {
    name: Events.MessageReactionRemove,
    once: false,
    async execute(reaction, user, client) {
        try {
            if (user.bot) return;
            if (reaction.partial) await reaction.fetch();
            if (!reaction.message.guild) return;
            const data = await getReactionRoleMessage(client, reaction.message.guild.id, reaction.message.id);
            if (!data || !data.roles || Array.isArray(data.roles)) return;
            const key = reaction.emoji.id || reaction.emoji.name;
            const roleId = data.roles[key];
            if (!roleId) return;
            const role = reaction.message.guild.roles.cache.get(roleId);
            const member = await reaction.message.guild.members.fetch(user.id);
            const bot = reaction.message.guild.members.me;
            if (!role || !bot?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= bot.roles.highest.position) return;
            await member.roles.remove(role, 'Self-serve reaction role removed');
        } catch {}
    },
};
