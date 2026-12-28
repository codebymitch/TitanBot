import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { calculateTotalXp, getLeaderboard, getLevelFromXp, getLevelingConfig, getUserLevelData, saveUserLevelData, setUserLevel, deleteUserLevelData } from '../../services/leveling/leveling.js';
import { reconcileLevelRoles } from '../../services/leveling/levelRoleSyncService.js';
import { getUserLevelPrefix } from '../../utils/database/keys.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const manage = interaction => interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
const data = () => new SlashCommandBuilder().setName('levels').setDescription('View and manage member levels')
    .addSubcommandGroup(g => g.setName('leaderboard').setDescription('Level rankings').addSubcommand(s => s.setName('view').setDescription('View the highest ranking members')))
    .addSubcommand(s => s.setName('rank').setDescription('View a member’s level and experience').addUserOption(o => o.setName('user').setDescription('Member to check').setRequired(false)))
    .addSubcommand(s => s.setName('roles').setDescription('View all level reward roles'))
    .addSubcommand(s => s.setName('config').setDescription('View the Levels configuration'))
    .addSubcommand(s => s.setName('sync').setDescription('Update members’ level roles'))
    .addSubcommand(s => s.setName('messages').setDescription('Toggle level up messages for yourself'))
    .addSubcommand(s => s.setName('cleanup').setDescription('Reset level and XP for members who left'))
    .addSubcommand(s => s.setName('reset').setDescription('Reset all members’ level and XP'))
    .addSubcommand(s => s.setName('setxp').setDescription('Set a member’s total experience').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption(o => o.setName('xp').setDescription('Total XP').setRequired(true).setMinValue(0).setMaxValue(100000000)))
    .addSubcommand(s => s.setName('setlevel').setDescription('Set a member’s level').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption(o => o.setName('level').setDescription('Level').setRequired(true).setMinValue(0).setMaxValue(1000)))
    .addSubcommand(s => s.setName('removexp').setDescription('Remove experience from a member').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)).addIntegerOption(o => o.setName('xp').setDescription('XP to remove').setRequired(true).setMinValue(1).setMaxValue(100000000)))
    .addSubcommand(s => s.setName('import').setDescription('Import member levels from JSON data').addStringOption(o => o.setName('data').setDescription('JSON array or object containing user IDs and XP/level values').setRequired(true).setMaxLength(4000)));

export default {
    data: data(),
    async execute(interaction) {
        if (!interaction.inGuild()) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const group = interaction.options.getSubcommandGroup(false);
        const action = interaction.options.getSubcommand();
        const guildId = interaction.guildId;
        const client = interaction.client;
        if (group === 'leaderboard') {
            const rows = await getLeaderboard(client, guildId, 10);
            return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle('Levels Leaderboard').setDescription(rows.length ? rows.map((row, i) => `${i < 3 ? ['🥇', '🥈', '🥉'][i] : `**${i + 1}.**`} <@${row.userId}> — Level ${row.level} · ${row.totalXp} XP`).join('\n') : 'No level data has been earned yet.')] });
        }
        if (action === 'rank') {
            const user = interaction.options.getUser('user') || interaction.user;
            const row = await getUserLevelData(client, guildId, user.id);
            return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle(`${user.username}’s Level`).addFields(
                { name: 'Level', value: String(row.level), inline: true }, { name: 'XP this level', value: String(row.xp), inline: true }, { name: 'Total XP', value: String(row.totalXp), inline: true },
            )] });
        }
        const cfg = await getLevelingConfig(client, guildId);
        if (action === 'roles') {
            const roles = Object.entries(cfg.roleRewards || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
            return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle('Level Reward Roles').setDescription(roles.length ? roles.map(([level, roleId]) => `Level **${level}** → <@&${roleId}>`).join('\n') : 'No level reward roles are configured.').setFooter({ text: `${roles.length} reward role(s)` })] });
        }
        if (action === 'config') {
            return InteractionHelper.safeEditReply(interaction, { embeds: [new EmbedBuilder().setColor(0xB91C1C).setTitle('Levels Configuration').addFields(
                { name: 'Status', value: cfg.enabled === false ? 'Disabled' : 'Enabled', inline: true },
                { name: 'Level up channel', value: cfg.levelUpChannel ? `<#${cfg.levelUpChannel}>` : 'Not set', inline: true },
                { name: 'XP per message', value: `${cfg.xpRange?.min ?? cfg.xpPerMessage?.min ?? 15}–${cfg.xpRange?.max ?? cfg.xpPerMessage?.max ?? 25}`, inline: true },
                { name: 'Role rewards', value: String(Object.keys(cfg.roleRewards || {}).length), inline: true },
            )] });
        }
        if (action === 'messages') {
            const key = `community:${guildId}:level-messages:${interaction.user.id}`;
            const current = await client.db.get(key, true);
            await client.db.set(key, !current);
            return InteractionHelper.safeEditReply(interaction, { content: `Level up messages are now **${!current ? 'on' : 'off'}** for you.` });
        }
        if (!manage(interaction)) return InteractionHelper.safeEditReply(interaction, { content: 'You need **Manage Server** permission to change leveling data.' });
        if (action === 'sync') {
            const result = await reconcileLevelRoles(client, guildId);
            return InteractionHelper.safeEditReply(interaction, { content: `Level roles synced. Re-awarded **${result.rolesReAwarded}** role(s); removed **${result.prunedRewardEntries}** missing role setting(s).` });
        }
        const prefix = getUserLevelPrefix(guildId);
        if (action === 'cleanup' || action === 'reset') {
            let keys = await client.db.list(prefix).catch(() => []);
            if (!Array.isArray(keys)) keys = Object.keys(keys || {});
            const ids = keys.filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)).filter(id => /^\d{17,20}$/.test(id));
            if (action === 'reset') {
                for (const id of ids) await deleteUserLevelData(client, guildId, id);
                return InteractionHelper.safeEditReply(interaction, { content: `Reset level and XP data for **${ids.length}** member(s).` });
            }
            const present = await interaction.guild.members.fetch().catch(() => new Map());
            const missing = ids.filter(id => !present.has(id));
            for (const id of missing) await deleteUserLevelData(client, guildId, id);
            return InteractionHelper.safeEditReply(interaction, { content: `Removed level data for **${missing.length}** member(s) who left the server.` });
        }
        if (action === 'import') {
            let parsed;
            try { parsed = JSON.parse(interaction.options.getString('data', true)); } catch { return InteractionHelper.safeEditReply(interaction, { content: 'That is not valid JSON.' }); }
            const records = Array.isArray(parsed) ? parsed : Object.entries(parsed || {}).map(([userId, value]) => ({ userId, ...(typeof value === 'number' ? { xp: value } : value) }));
            if (!records.length || records.length > 100) return InteractionHelper.safeEditReply(interaction, { content: 'Provide between 1 and 100 user records in the JSON data.' });
            let imported = 0;
            for (const entry of records) {
                if (!entry || typeof entry !== 'object') continue;
                const userId = String(entry.userId || entry.id || '');
                if (!/^\d{17,20}$/.test(userId)) continue;
                const totalXp = Number.isFinite(Number(entry.xp)) ? Math.max(0, Number(entry.xp)) : calculateTotalXp(Math.min(1000, Math.max(0, Number(entry.level) || 0)));
                const progress = getLevelFromXp(Math.floor(totalXp));
                await saveUserLevelData(client, guildId, userId, { ...(await getUserLevelData(client, guildId, userId)), xp: progress.currentXp, level: progress.level, totalXp });
                imported++;
            }
            return InteractionHelper.safeEditReply(interaction, { content: `Imported level data for **${imported}** member(s).` });
        }
        const user = interaction.options.getUser('user', true);
        if (action === 'setlevel') {
            const saved = await setUserLevel(client, guildId, user.id, interaction.options.getInteger('level', true));
            return InteractionHelper.safeEditReply(interaction, { content: `Set ${user} to level **${saved.level}**.` });
        }
        const current = await getUserLevelData(client, guildId, user.id);
        const xp = interaction.options.getInteger('xp', true);
        const totalXp = action === 'setxp' ? xp : Math.max(0, current.totalXp - xp);
        const progress = getLevelFromXp(totalXp);
        await saveUserLevelData(client, guildId, user.id, { ...current, xp: progress.currentXp, level: progress.level, totalXp });
        return InteractionHelper.safeEditReply(interaction, { content: `${action === 'setxp' ? 'Set' : 'Removed'} XP for ${user}. They now have **${totalXp}** total XP at level **${progress.level}**.` });
    },
};
