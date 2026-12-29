// ticketPermissions.js

import { PermissionFlagsBits } from 'discord.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { getTicketData } from '../database.js';

export async function getTicketPermissionContext({ client, interaction }) {
  const guildId = interaction.guildId;
  const channelId = interaction.channelId;

  const [config, ticketData] = await Promise.all([
    getGuildConfig(client, guildId),
    getTicketData(guildId, channelId)
  ]);

  const hasManageChannels =
    interaction.member.permissions.has(PermissionFlagsBits.ManageChannels) ||
    interaction.member.permissions.has(PermissionFlagsBits.Administrator);
  const staffRoleId = config.ticketStaffRoleId || null;
  const hasConfiguredStaffRole = Boolean(staffRoleId && interaction.member.roles?.cache?.has(staffRoleId));
  const hasSupportNamedRole = Boolean(
    interaction.member.roles?.cache?.some((r) => {
      const lower = r.name.toLowerCase();
      return lower === 'support staff' || lower === 'moderator' || lower === 'admin';
    }),
  );
  const hasTicketStaffRole = hasConfiguredStaffRole || hasSupportNamedRole;
  const isTicketCreator = Boolean(
    ticketData?.userId && String(ticketData.userId) === String(interaction.user.id),
  );

  return {
    config,
    ticketData,
    hasManageChannels,
    hasTicketStaffRole,
    isTicketCreator,
    canManageTicket: hasManageChannels || hasTicketStaffRole,
    canCloseTicket: hasManageChannels || hasTicketStaffRole || isTicketCreator,
  };
}