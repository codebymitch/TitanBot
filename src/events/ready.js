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
import { startNotifyMonitor } from "../handlers/notificationHandler.js";
import { restoreVoice247Connections } from "../services/voice247Service.js";

/**
 * Set the bot presence. When `presence.rotateIntervalMs` > 0 and more than one
 * activity is configured, the bot cycles through them in order.
 */
function startPresenceRotation(client) {
  const presence = config.bot?.presence;
  const activities = Array.isArray(presence?.activities) ? presence.activities.filter(Boolean) : [];
  if (activities.length === 0) return;

  let index = 0;
  const applyNext = () => {
    client.user.setPresence({
      status: presence.status || "online",
      activities: [activities[index]],
    });
    index = (index + 1) % activities.length;
  };

  applyNext();

  const intervalMs = Number(presence.rotateIntervalMs) || 0;
  if (activities.length > 1 && intervalMs > 0) {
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

      const voice247Summary = await restoreVoice247Connections(client);
      startupLog(
        `24/7 voice restore: ${voice247Summary.restored} restored, ${voice247Summary.failed} need attention`
      );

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

      // TikTok notification monitor.
      startNotifyMonitor(client);

    } catch (error) {
      logger.error("Error in ready event:", error);
    }
  },
};
