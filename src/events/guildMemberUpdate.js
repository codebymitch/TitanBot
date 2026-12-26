import { Events, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { getColor } from '../config/bot.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getWelcomeConfig } from '../utils/database.js';
import { formatWelcomeMessage } from '../utils/welcome.js';
import { getGleeMartVerificationGate } from '../services/gleemart/verificationGate.js';
import { logEvent, EVENT_TYPES } from '../services/loggingService.js';
import { logger } from '../utils/logger.js';
import { syncBoosterRole, BOOSTER_ROLE_ID } from '../services/gleemart/boosters.js';
import { gmLog } from '../services/gleemart/common.js';

export default {
  name: Events.GuildMemberUpdate,
  once: false,

  async execute(oldMember, newMember) {
    try {
      if (!newMember.guild) return;

      await sendWelcomeWhenVerified(oldMember, newMember).catch((error) =>
        logger.warn(`Post-verification welcome failed for member ${newMember.id}: ${error.message}`)
      );

      const wasBoosting = Boolean(oldMember.premiumSince);
      const isBoosting = Boolean(newMember.premiumSince);
      if (wasBoosting !== isBoosting) {
        await syncBoosterRole(newMember).catch((e) => logger.warn(`Booster role sync failed: ${e.message}`));

        const boosterRole = newMember.guild.roles.cache.get(BOOSTER_ROLE_ID);
        const embed = new EmbedBuilder()
          .setColor(isBoosting ? 0xF47FFF : 0x747F8D)
          .setTitle(isBoosting ? '🚀 New Server Boost!' : '💨 Server Boost Ended')
          .setDescription(
            isBoosting
              ? `${newMember.user} just boosted the server! Thank you for supporting GleeMart.`
              : `${newMember.user} is no longer boosting the server.`
          )
          .addFields(
            { name: 'Member', value: `${newMember.user.tag} (\`${newMember.id}\`)`, inline: true },
            { name: 'Booster Role', value: boosterRole ? (isBoosting ? 'Assigned' : 'Removed') : 'Role not found', inline: true }
          )
          .setThumbnail(newMember.user.displayAvatarURL())
          .setTimestamp();

        await gmLog(newMember.client, newMember.guild, 'boosters', { embeds: [embed] });
      }

      if (oldMember.nickname !== newMember.nickname) {
        await logEvent({
          client: newMember.client,
          guildId: newMember.guild.id,
          eventType: EVENT_TYPES.MEMBER_NAME_CHANGE,
          data: {
            title: 'Nickname changed',
            lines: [
              `**User:** ${newMember.user.toString()} (${newMember.user.tag})`,
              `**ID:** \`${newMember.user.id}\``,
              `**Before:** ${oldMember.nickname || '*(no nickname)*'}`,
              `**After:** ${newMember.nickname || '*(no nickname)*'}`,
            ],
            thumbnail: newMember.user.displayAvatarURL({ dynamic: true }),
            userId: newMember.user.id,
          }
        });

        return;
      }

    } catch (error) {
      logger.error('Error in guildMemberUpdate event:', error);
    }
  }
};

async function sendWelcomeWhenVerified(oldMember, newMember) {
  const { guild } = newMember;
  const [guildConfig, welcomeConfig, gate] = await Promise.all([
    getGuildConfig(newMember.client, guild.id),
    getWelcomeConfig(newMember.client, guild.id),
    getGleeMartVerificationGate(newMember.client, guild.id),
  ]);

  if (!welcomeConfig?.enabled || !welcomeConfig.channelId) return;

  const verifiedRoleId = guildConfig?.verification?.roleId;
  const verifiedRoleAdded = Boolean(
    verifiedRoleId &&
    !oldMember.roles.cache.has(verifiedRoleId) &&
    newMember.roles.cache.has(verifiedRoleId)
  );
  const unverifiedRoleRemoved = Boolean(
    gate?.enabled && gate.unverifiedRoleId &&
    oldMember.roles.cache.has(gate.unverifiedRoleId) &&
    !newMember.roles.cache.has(gate.unverifiedRoleId)
  );

  if (!verifiedRoleAdded && !unverifiedRoleRemoved) return;

  const channel = guild.channels.cache.get(welcomeConfig.channelId);
  const botMember = guild.members.me;
  const permissions = channel?.isTextBased?.() && botMember ? channel.permissionsFor(botMember) : null;
  if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
    logger.warn(`Cannot send post-verification welcome in guild ${guild.id}: welcome channel unavailable or missing permissions`);
    return;
  }

  const { user } = newMember;
  const formatData = { user, guild, member: newMember };
  const welcomeMessage = formatWelcomeMessage(
    welcomeConfig.welcomeMessage || welcomeConfig.welcomeEmbed?.description || 'Welcome {user} to {server}!',
    formatData
  );
  const content = welcomeConfig.welcomePing ? user.toString() : null;

  if (!permissions.has(PermissionFlagsBits.EmbedLinks)) {
    await channel.send({ content: content || welcomeMessage });
    return;
  }

  const title = formatWelcomeMessage(welcomeConfig.welcomeEmbed?.title || '🎉 Welcome!', formatData);
  const footer = welcomeConfig.welcomeEmbed?.footer
    ? formatWelcomeMessage(welcomeConfig.welcomeEmbed.footer, formatData)
    : `Welcome to ${guild.name}!`;
  const embed = new EmbedBuilder()
    .setColor(welcomeConfig.welcomeEmbed?.color || getColor('success'))
    .setTitle(title)
    .setDescription(welcomeMessage)
    .setThumbnail(user.displayAvatarURL())
    .addFields(
      { name: 'User', value: `${user.tag} (${user.id})`, inline: true },
      { name: 'Member Count', value: guild.memberCount.toString(), inline: true }
    )
    .setTimestamp()
    .setFooter({ text: footer });

  if (welcomeConfig.welcomeImage) {
    embed.setImage(welcomeConfig.welcomeImage);
  } else if (welcomeConfig.welcomeEmbed?.image?.url) {
    embed.setImage(welcomeConfig.welcomeEmbed.image.url);
  }

  await channel.send({ content, embeds: [embed] });
}
