import { Events } from "discord.js";
import { logger, startupLog } from "../utils/logger.js";
import config from "../config/application.js";
import { reconcileReactionRoleMessages } from "../services/reactionRoleService.js";
import { reconcileTicketPanels, reconcileVerificationPanels, reconcileReactionRolePanelHealth } from "../services/panelHealthService.js";
import { startLiveStatusUpdater } from "../services/musicStatusService.js";
import {
  initializeVoiceMilestoneSessions,
  startVoiceMilestoneLeaderboardUpdater,
  updateVoiceMilestoneLeaderboards,
} from "../services/voiceMilestoneService.js";
import {
  initializeChatLeaderboards,
  startChatLeaderboardUpdater,
  updateChatLeaderboards,
} from "../services/chatLeaderboardService.js";
import { startStreakBreakChecker } from "../services/streakService.js";

/**
 * Hitung konteks dinamis untuk placeholder presence.
 * - guilds: jumlah server tempat bot berada.
 * - users: total member dari seluruh server (menghitung yang di beberapa
 *   server lebih dari sekali, sesuai tampilan umum bot).
 */
function getPresenceContext(client) {
  const guilds = client.guilds.cache.size;
  const users = client.guilds.cache.reduce((total, guild) => total + (guild.memberCount || 0), 0);
  return { guilds, users };
}

/** Ganti placeholder {guilds} dan {users} pada sebuah teks activity. */
function resolveActivityText(value, context) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/\{guilds\}/g, String(context.guilds))
    .replace(/\{users\}/g, String(context.users));
}

function resolveActivity(activity, context) {
  const resolved = { ...activity };
  if (resolved.name) resolved.name = resolveActivityText(resolved.name, context);
  if (resolved.state) resolved.state = resolveActivityText(resolved.state, context);
  return resolved;
}

/**
 * Set the bot presence. When `presence.rotateIntervalMs` > 0 and more than one
 * activity is configured, the bot cycles through them in order. Placeholder
 * {guilds} / {users} di-resolve ulang setiap rotasi agar angkanya selalu segar.
 */
function startPresenceRotation(client) {
  const presence = config.bot?.presence;
  const activities = Array.isArray(presence?.activities) ? presence.activities.filter(Boolean) : [];
  if (activities.length === 0) return;

  const hasDynamic = activities.some(
    (activity) =>
      (typeof activity.name === 'string' && /\{guilds\}|\{users\}/.test(activity.name)) ||
      (typeof activity.state === 'string' && /\{guilds\}|\{users\}/.test(activity.state)),
  );

  let index = 0;
  const applyNext = () => {
    const context = getPresenceContext(client);
    client.user.setPresence({
      status: presence.status || "online",
      activities: [resolveActivity(activities[index], context)],
    });
    index = (index + 1) % activities.length;
  };

  applyNext();

  const intervalMs = Number(presence.rotateIntervalMs) || 0;
  if ((activities.length > 1 || hasDynamic) && intervalMs > 0) {
    if (client.presenceRotationTimer) clearInterval(client.presenceRotationTimer);
    client.presenceRotationTimer = setInterval(applyNext, intervalMs);
    startupLog(`Presence rotation enabled (${activities.length} activities, every ${intervalMs / 1000}s)`);
  }
}

export default {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    try {
      startPresenceRotation(client);

      startupLog(`Ready! Logged in as ${client.user.tag}`);
      startupLog(`Serving ${client.guilds.cache.size} guild(s)`);
      startupLog(`Loaded ${client.commands.size} commands`);

      const reconciliationSummary = await reconcileReactionRoleMessages(client);
      startupLog(
        `Reaction role reconciliation: scanned ${reconciliationSummary.scannedMessages}, removed ${reconciliationSummary.removedMessages}, errors ${reconciliationSummary.errors}`
      );

      const ticketPanelSummary = await reconcileTicketPanels(client);
      startupLog(
        `Ticket panel health: scanned ${ticketPanelSummary.scannedGuilds} guilds, healthy ${ticketPanelSummary.healthyPanels}, deleted ${ticketPanelSummary.deletedPanels}, missing channel ${ticketPanelSummary.missingChannels}, recovered ${ticketPanelSummary.recoveredIds}, errors ${ticketPanelSummary.errors}`
      );

      const verificationPanelSummary = await reconcileVerificationPanels(client);
      startupLog(
        `Verification panel health: scanned ${verificationPanelSummary.scannedGuilds} guilds, healthy ${verificationPanelSummary.healthyPanels}, deleted ${verificationPanelSummary.deletedPanels}, missing channel ${verificationPanelSummary.missingChannels}, recovered ${verificationPanelSummary.recoveredIds}, errors ${verificationPanelSummary.errors}`
      );

      const reactionRolePanelSummary = await reconcileReactionRolePanelHealth(client);
      startupLog(
        `Reaction role panel health: scanned ${reactionRolePanelSummary.scannedPanels} panels, healthy ${reactionRolePanelSummary.healthyPanels}, deleted ${reactionRolePanelSummary.deletedPanels}, missing channel ${reactionRolePanelSummary.missingChannels}, recovered ${reactionRolePanelSummary.recoveredIds}, errors ${reactionRolePanelSummary.errors}`
      );

      // Mulai auto-refresh untuk live status bot musik
      startLiveStatusUpdater(client);
      await initializeVoiceMilestoneSessions(client);
      await updateVoiceMilestoneLeaderboards(client);
      startVoiceMilestoneLeaderboardUpdater(client);
      await initializeChatLeaderboards(client);
      await updateChatLeaderboards(client);
      startChatLeaderboardUpdater(client);
      startStreakBreakChecker(client);

    } catch (error) {
      logger.error("Error in ready event:", error);
    }
  },
};
