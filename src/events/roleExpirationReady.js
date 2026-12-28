import { Events } from 'discord.js';
import { startRoleExpirationService } from '../services/roleExpirationService.js';

export default {
    name: Events.ClientReady,
    once: true,
    execute(client) {
        startRoleExpirationService(client);
    },
};
