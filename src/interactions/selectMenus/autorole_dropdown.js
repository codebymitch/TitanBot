import { PermissionFlagsBits, MessageFlags } from 'discord.js';

export default {
    name: 'autorole_dropdown',
    async execute(interaction, client, args) {
        const messageId = args[0];
        const data = await client.db.get('temp:autorole:dropdown:' + interaction.guildId + ':' + messageId);
        if (!data) return interaction.reply({ content: 'This dropdown role panel is no longer configured.', flags: MessageFlags.Ephemeral });
        const member = await interaction.guild.members.fetch(interaction.user.id);
        const bot = interaction.guild.members.me;
        if (!bot?.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return interaction.reply({ content: 'I need Manage Roles to update your roles.', flags: MessageFlags.Ephemeral });
        }
        const allowed = new Set(data.roles || []);
        const selected = new Set(interaction.values || []);
        for (const roleId of allowed) {
            const role = interaction.guild.roles.cache.get(roleId);
            if (!role || role.position >= bot.roles.highest.position) continue;
            if (selected.has(roleId) && !member.roles.cache.has(roleId)) await member.roles.add(role).catch(() => {});
            if (!selected.has(roleId) && member.roles.cache.has(roleId)) await member.roles.remove(role).catch(() => {});
        }
        return interaction.reply({ content: 'Your role selections were updated.', flags: MessageFlags.Ephemeral });
    },
};
