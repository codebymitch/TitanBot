// src/events/entitlementCreate.js — Discord App Subscription EntitlementCreate handler

import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { syncDiscordEntitlement } from '../services/premiumService.js';

export default {
  name: Events.EntitlementCreate,
  async execute(entitlement, client) {
    try {
      if (!entitlement?.guildId) return;
      const res = await syncDiscordEntitlement(client, entitlement, 'ENTITLEMENT_CREATE');
      logger.info('Discord EntitlementCreate processed', res);
    } catch (error) {
      logger.error('Error handling EntitlementCreate:', error);
    }
  },
};
