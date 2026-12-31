// src/events/entitlementUpdate.js — Discord App Subscription EntitlementUpdate handler

import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { syncDiscordEntitlement } from '../services/premiumService.js';

export default {
  name: Events.EntitlementUpdate,
  async execute(oldEntitlement, newEntitlement, client) {
    try {
      const target = newEntitlement || oldEntitlement;
      if (!target?.guildId) return;
      const res = await syncDiscordEntitlement(client, target, 'ENTITLEMENT_UPDATE');
      logger.info('Discord EntitlementUpdate processed', res);
    } catch (error) {
      logger.error('Error handling EntitlementUpdate:', error);
    }
  },
};
