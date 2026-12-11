import { Routes } from 'discord.js';
import { logger } from '../utils/logger.js';

export const DEFAULT_BOT_STYLE = Object.freeze({
  display_name_font_id: 3,
  display_name_effect_id: 4,
  display_name_colors: Object.freeze([0xD8F4DC, 0xFFFFFF]),
});

const appliedGuildIds = new Set();
const applyingGuilds = new Map();

export async function applyDefaultBotStyleToGuild(client, guild) {
  if (appliedGuildIds.has(guild.id)) return true;
  if (applyingGuilds.has(guild.id)) return applyingGuilds.get(guild.id);

  const task = (async () => {
    try {
      await client.rest.patch(Routes.guildMember(guild.id, '@me'), {
        body: {
          ...DEFAULT_BOT_STYLE,
          display_name_colors: [...DEFAULT_BOT_STYLE.display_name_colors],
        },
      });
      appliedGuildIds.add(guild.id);
      return true;
    } catch (error) {
      logger.warn(`Failed to apply default bot display style in guild ${guild.id}: ${error.message}`);
      return false;
    } finally {
      applyingGuilds.delete(guild.id);
    }
  })();

  applyingGuilds.set(guild.id, task);
  return task;
}

export async function applyDefaultBotStyle(client) {
  let applied = 0;
  let failed = 0;

  for (const guild of client.guilds.cache.values()) {
    if (await applyDefaultBotStyleToGuild(client, guild)) applied += 1;
    else failed += 1;
  }

  logger.info(`Default bot display style applied in ${applied} guild(s); ${failed} failed.`);
  return { applied, failed };
}
