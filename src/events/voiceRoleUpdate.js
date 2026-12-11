// voiceRoleUpdate.js
//
// Memberikan role Voice Role saat member masuk Voice Channel dan melepasnya
// saat member keluar. Perpindahan antar Voice Channel tidak mengubah role.

import { logger } from '../utils/logger.js';
import { handleVoiceRoleUpdate } from '../services/voiceRoleService.js';

export default {
    name: 'voiceStateUpdate',
    async execute(oldState, newState, client) {
        try {
            await handleVoiceRoleUpdate(oldState, newState, client);
        } catch (error) {
            logger.error(`voiceRoleUpdate error for guild ${newState?.guild?.id}:`, error);
        }
    },
};
