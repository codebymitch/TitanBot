// events/interactionCreate.js

import { Events, MessageFlags } from 'discord.js';
import { logger } from '../utils/logger.js';
import { ResponseCoordinator } from '../utils/responseCoordinator.js';
import { InteractionHelper } from '../utils/interactionHelper.js';
import { handleInteractionError } from '../utils/errorHandler.js';

let cachedMusicComponentHandler = null;
let checkedMusicComponentHandler = false;

async function getMusicComponentHandler() {
  if (checkedMusicComponentHandler) return cachedMusicComponentHandler;
  checkedMusicComponentHandler = true;

  try {
    const musicModule = await import('../services/music/music.js');
    if (typeof musicModule?.handleMusicComponent === 'function') {
      cachedMusicComponentHandler = musicModule.handleMusicComponent;
    }
  } catch (error) {
    logger.debug(`Music component handler not found (../services/music/music.js): ${error.message}`);
  }

  return cachedMusicComponentHandler;
}

export default {
  name: Events.InteractionCreate,
  async execute(interaction, client) {
    if (!interaction) return;

    const botClient = client || interaction.client;

    ResponseCoordinator.attach(interaction);
    InteractionHelper.patchInteractionResponses(interaction);

    try {
      if (interaction.isChatInputCommand()) {
        // Defer publicly for /play so Now Playing / queued embeds are visible in channel
        if (interaction.commandName === 'play' && !interaction.deferred && !interaction.replied) {
          await InteractionHelper.safeDefer(interaction);
        }

        const command = botClient?.commands?.get(interaction.commandName);
        if (!command) {
          await InteractionHelper.safeReply(interaction, {
            content: '❌ هذا الأمر غير متاح حالياً.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await command.execute(interaction, botClient);
        return;
      }

      if (interaction.isAutocomplete()) {
        const command = botClient?.commands?.get(interaction.commandName);
        if (typeof command?.autocomplete === 'function') {
          await command.autocomplete(interaction, botClient);
        }
        return;
      }

      if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) {
        if (interaction.customId?.startsWith('music_')) {
          const handleMusicComponent = await getMusicComponentHandler();
          if (handleMusicComponent) {
            const handled = await handleMusicComponent(interaction, botClient);
            if (handled) return;
          }

          const musicCommand = botClient?.commands?.get('music') || botClient?.commands?.get('play');
          if (typeof musicCommand?.handleComponent === 'function') {
            await musicCommand.handleComponent(interaction, botClient);
          }
        }
      }
    } catch (error) {
      logger.error('Unhandled error in interactionCreate:', error);
      await handleInteractionError(interaction, error, {
        source: 'events/interactionCreate.js',
        command: interaction.commandName || interaction.customId,
      });
    }
  },
};
