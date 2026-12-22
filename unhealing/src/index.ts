import 'dotenv/config';
import { Client, Events, GatewayIntentBits, Partials, REST, Routes, ActivityType } from 'discord.js';
import { loadEnv } from './config/env.js';
import { prisma } from './db.js';
import { buildCommand } from './commands/index.js';
import { buildLegacyMusicCommand } from './commands/music.js';
import { initMusic, musicReady, stopMusic } from './services/music/player.js';
import { registerEvents } from './events/guild.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { startHealth } from './health.js';
import { log } from './utils/logger.js';
import { TAGLINE } from './theme.js';

async function waitForDatabase(attempts = 10) {
  for (let n = 1; n <= attempts; n++) {
    try { await prisma.$queryRaw`SELECT 1`; return; }
    catch (err) { log.warn('database not ready', { attempt: n, err: (err as Error).message.split('\n').pop() }); await new Promise((r) => setTimeout(r, Math.min(2000 * n, 10_000))); }
  }
  throw new Error('Database unreachable. Check DATABASE_URL and that the Railway Postgres service is running.');
}

async function main() {
  const env = loadEnv();
  process.env.LOG_LEVEL = env.LOG_LEVEL;
  await waitForDatabase();
  log.info('database ready');

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildWebhooks, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    partials: [Partials.GuildMember],
    allowedMentions: { parse: [] },
  });
  registerEvents(client);
  initMusic(client);

  const health = startHealth(client, env.PORT);

  client.once(Events.ClientReady, async (c) => {
    log.info('ready', { tag: c.user.tag, guilds: c.guilds.cache.size });
    musicReady(c);
    c.user.setPresence({ activities: [{ name: TAGLINE, type: ActivityType.Watching }] });
    try {
      const rest = new REST().setToken(env.DISCORD_TOKEN);
      const body = [buildCommand().toJSON(), buildLegacyMusicCommand().toJSON()];
      if (env.DEV_GUILD_ID) await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DEV_GUILD_ID), { body });
      else await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), { body });
      log.info('commands registered', { scope: env.DEV_GUILD_ID ? 'guild' : 'global' });
    } catch (err) { log.error('command registration failed', { err }); }
    await startScheduler(c);
  });

  let closing = false;
  const shutdown = async (sig: string) => {
    if (closing) return; closing = true;
    log.info('shutting down', { sig });
    stopScheduler(); health.close();
    await stopMusic(client);
    await client.destroy();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => log.error('unhandledRejection', { err }));
  process.on('uncaughtException', (err) => { log.error('uncaughtException', { err }); void shutdown('uncaughtException'); });

  await client.login(env.DISCORD_TOKEN);
}

main().catch((err) => { log.error('fatal', { err }); process.exit(1); });
