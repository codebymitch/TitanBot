// Resolve the role that should have access to ticket channels.
// Prefer the configured ticket staff role, then fall back to a role named Staff
// so tickets remain visible even if the config was never populated.
export function resolveTicketStaffRole(guild, config = {}) {
  const configuredRoleId = config.ticketStaffRoleId ? String(config.ticketStaffRoleId) : null;
  if (configuredRoleId) {
    const configuredRole = guild.roles?.cache?.get(configuredRoleId);
    if (configuredRole) return configuredRole;
  }

  return guild.roles?.cache?.find(
    (role) => role.name.trim().toLowerCase() === 'staff'
  ) || null;
}
