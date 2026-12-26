import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getLevelingConfig, getUserLevelData } from '../services/leveling/leveling.js';
import { addXp } from '../services/leveling/xpSystem.js';
import { checkRateLimit } from '../utils/rateLimiter.js';
import { parsePrefixCommand } from '../utils/prefixParser.js';
import { supportsPrefixExecution, executePrefixCommand, resolvePrefixAccessKey } from '../utils/messageAdapter.js';
import { resolveCommandAlias, resolveSubcommandAlias } from '../config/commands/commandAliases.js';
import { getPrefixRestriction } from '../config/commands/prefixRestrictions.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } from 'discord.js';
import { getCommandPrefix, getBotMessage, isBotOwner, isCommandCategoryEnabled, isMaintenanceMode } from '../config/bot.js';
import { enforceAbuseProtection, formatCooldownDuration } from '../utils/abuseProtection.js';
import { createEmbed } from '../utils/embeds.js';
import { getTicketData, saveTicketData } from '../utils/database.js';
import { quote } from '../services/gleemart/pricing.js';
import { BOOSTER_ROLE_ID } from '../services/gleemart/boosters.js';
import { handleProofMessage } from '../services/gleemart/vouches.js';
import { isCommandEnabled } from '../services/commandAccessService.js';
import { enforceLinkPolicy } from '../services/linkModerationService.js';
import {
  buildUberEatsFlowEmbed,
  buildPaymentResultEmbed,
  buildStaffReviewEmbed,
  buildStaffCheckoutReviewEmbed,
  buildGroupLinkReceivedEmbed,
  buildStaffReviewButtons,
  buildUnlockButtons,
  extractCheckoutDetailsFromOcr,
  buildRetryScreenshotEmbed,
  ocrImageUrl,
  extractFinalTotalFromOcr,
} from '../utils/uberEatsFlow.js';
import {
  getCountingGameConfig,
  saveCountingGameConfig,
  isValidCountingMessage,
  recordCorrectCount,
} from '../services/countingGameService.js';

const MESSAGE_XP_RATE_LIMIT_ATTEMPTS = 12;
const MESSAGE_XP_RATE_LIMIT_WINDOW_MS = 10000;

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      // Temporary production diagnostic for the Uber Eats screenshot failure.
      // Log attachment/ticket messages before any event-level early return so
      // we can distinguish a missing gateway event from handler rejection.
      const diagnosticChannelName = String(message.channel?.name || '').toLowerCase();
      if (message.guild && !message.author?.bot &&
          (Boolean(message.attachments?.size) || diagnosticChannelName.startsWith('ticket-'))) {
        const diagnosticRoleId = '1576393151680225290';
        logger.warn('MESSAGE_CREATE_UBEREATS_DIAGNOSTIC:', {
          guildId: message.guild.id,
          channelId: message.channel?.id || null,
          channelName: diagnosticChannelName || null,
          userId: message.author?.id || null,
          authorIsBot: Boolean(message.author?.bot),
          attachmentCount: message.attachments?.size || 0,
          memberAvailable: Boolean(message.member),
          roleCacheAvailable: Boolean(message.member?.roles?.cache),
          hasCustomerRole: Boolean(message.member?.roles?.cache?.has(diagnosticRoleId)),
          requiredRoleId: diagnosticRoleId,
        });
      }

      if (message.author.bot || !message.guild) return;

      logger.debug(`Message received from ${message.author.tag}: ${message.content}`);

      // Handle Uber Eats checkout screenshots before generic message middleware.
      // The screenshot is the customer-facing trigger and must not be swallowed
      // by link moderation or another message handler first.
      const uberEatsFlowProcessed = await handleUberEatsCheckoutFlow(message);
      if (uberEatsFlowProcessed) return;

      const linkModerationProcessed = await enforceLinkPolicy(message, client);
      if (linkModerationProcessed) return;

      const gleeMartProofProcessed = await handleProofMessage(message, client);
      if (gleeMartProofProcessed) return;

      const countingProcessed = await handleCountingGame(message, client);
      if (countingProcessed) {
        return;
      }

      await handlePrefixCommand(message, client);

      await handleLeveling(message, client);
    } catch (error) {
      logger.error('Error in messageCreate event:', error);
    }
  }
};

async function handlePrefixCommand(message, client) {
  try {
    const guildConfig = await getGuildConfig(client, message.guild.id);
    const prefix = guildConfig?.prefix || getCommandPrefix();
    const parsed = parsePrefixCommand(message.content, prefix);
    
    if (!parsed) {
      return; 
    }

    let { commandName, args } = parsed;
    const musicPrefixShortcut = commandName.toLowerCase();
    const MUSIC_PREFIX_SHORTCUTS = new Set(['leave', 'pause', 'resume', 'skip', 'stop', 'volume']);
    if (MUSIC_PREFIX_SHORTCUTS.has(musicPrefixShortcut)) {
      commandName = 'music';
      args = [musicPrefixShortcut, ...args];
    }

    logger.info(`Prefix command detected: ${commandName}, args: ${args.join(', ')}`);

    const resolvedCommandName = resolveCommandAlias(commandName);
    logger.info(`Resolved command name: ${resolvedCommandName}`);
    const command = client.commands.get(resolvedCommandName);

    if (!command) {
      logger.warn(`Command not found: ${resolvedCommandName}`);
      return; 
    }

    if (isMaintenanceMode() && !isBotOwner(message.author.id)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Maintenance Mode',
          description: getBotMessage('maintenanceMode'),
          color: 'warning',
        })],
      }).catch(() => {});
      return;
    }

    if (!isCommandCategoryEnabled(command.category)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Feature Disabled',
          description: getBotMessage('commandDisabled'),
          color: 'error',
        })],
      }).catch(() => {});
      return;
    }

    const restriction = getPrefixRestriction(command, args, resolveSubcommandAlias);
    if (!supportsPrefixExecution(command) || restriction.blocked) {
      if (restriction.blocked && restriction.reason) {
        const embed = createEmbed({
          title: 'Slash Command Only',
          description: `${restriction.reason}\nUse \`/${resolvedCommandName}\` instead.`,
          color: 'info',
        });
        await message.channel.send({ embeds: [embed] }).catch(() => {});
      }
      return;
    }

    if (!(await isCommandEnabled(client, message.guild.id, resolvePrefixAccessKey(command.data, args), command.category))) {
      const embed = createEmbed({
        title: 'Command Disabled',
        description: 'This command has been disabled for this server.',
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    const mockInteractionForProtection = {
      guildId: message.guild.id,
      user: message.author,
    };
    const abuseProtection = await enforceAbuseProtection(
      mockInteractionForProtection,
      command,
      resolvedCommandName,
    );
    if (!abuseProtection.allowed) {
      const formattedCooldown = formatCooldownDuration(abuseProtection.remainingMs);
      const embed = createEmbed({
        title: 'Command Cooldown',
        description: `This command is on cooldown. Please wait ${formattedCooldown} before trying again.`,
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    logger.info(`Executing prefix command: ${prefix}${commandName} (resolved to ${resolvedCommandName}) by ${message.author.tag}`);
    
    await executePrefixCommand(command, message, args, client, prefix, guildConfig);
  } catch (error) {
    logger.error('Error handling prefix command:', error);
  }
}

async function handleCountingGame(message, client) {
  try {
    const config = await getCountingGameConfig(client, message.guild.id);
    if (!config.enabled || !config.channelId || message.channel.id !== config.channelId) {
      return false;
    }

    const content = message.content.trim();
    const validCount = isValidCountingMessage(content, config);
    const invalidAttempt = !validCount || message.author.id === config.lastUserId;

    if (invalidAttempt) {
      await message.delete().catch(() => {});
      await saveCountingGameConfig(client, message.guild.id, {
        ...config,
        nextNumber: 1,
        lastUserId: null,
        currentStreak: 0,
      });

      const failureMessage = await message.channel.send(`❌ Count broken by <@${message.author.id}>. The sequence has been reset to **1**.`);
      setTimeout(() => {
        failureMessage.delete().catch(() => {});
      }, 10000);

      return true;
    }

    await recordCorrectCount(client, message.guild.id, message.author.id);
    return true;
  } catch (error) {
    logger.error('Error handling counting game:', error);
    return false;
  }
}

async function handleLeveling(message, client) {
  try {
    const rateLimitKey = `xp-event:${message.guild.id}:${message.author.id}`;
    const canProcess = await checkRateLimit(rateLimitKey, MESSAGE_XP_RATE_LIMIT_ATTEMPTS, MESSAGE_XP_RATE_LIMIT_WINDOW_MS);
    if (!canProcess) {
      return;
    }

    const levelingConfig = await getLevelingConfig(client, message.guild.id);
    
    if (!levelingConfig?.enabled) {
      return;
    }

    if (levelingConfig.ignoredChannels?.includes(message.channel.id)) {
      return;
    }

    if (levelingConfig.ignoredRoles?.length > 0) {
      const member = await message.guild.members.fetch(message.author.id).catch(() => {
        return null;
      });
      if (member && member.roles.cache.some(role => levelingConfig.ignoredRoles.includes(role.id))) {
        return;
      }
    }

    if (levelingConfig.blacklistedUsers?.includes(message.author.id)) {
      return;
    }

    if (!message.content || message.content.trim().length === 0) {
      return;
    }

    const userData = await getUserLevelData(client, message.guild.id, message.author.id);

    const cooldownTime = levelingConfig.xpCooldown || 60;
    const now = Date.now();
    const timeSinceLastMessage = now - (userData.lastMessage || 0);

    if (timeSinceLastMessage < cooldownTime * 1000) {
      return;
    }

    const minXP = levelingConfig.xpRange?.min || levelingConfig.xpPerMessage?.min || 15;
    const maxXP = levelingConfig.xpRange?.max || levelingConfig.xpPerMessage?.max || 25;

    const safeMinXP = Math.max(1, minXP);
    const safeMaxXP = Math.max(safeMinXP, maxXP);

    const xpToGive = Math.floor(Math.random() * (safeMaxXP - safeMinXP + 1)) + safeMinXP;

    let finalXP = xpToGive;
    if (levelingConfig.xpMultiplier && levelingConfig.xpMultiplier > 1) {
      finalXP = Math.floor(finalXP * levelingConfig.xpMultiplier);
    }

    const result = await addXp(client, message.guild, message.member, finalXP);

    if (result?.leveledUp) {
      logger.info(
        `${message.author.tag} leveled up to level ${result.level} in ${message.guild.name}`
      );
    }
  } catch (error) {
    logger.error('Error handling leveling for message:', error);
  }
}
async function handleUberEatsCheckoutFlow(message) {
  try {
    if (!message.attachments?.size) return false;

    // A customer photo in a ticket-* channel is the trigger. Do not make
    // the visible customer transition depend on database state, OCR, prompt
    // history, or attachment MIME/filename checks.
    const channelName = String(message.channel?.name || '').toLowerCase();
    if (!channelName.startsWith('ticket-')) return false;

    const authorId = String(message.author.id);

    // Only members with the configured customer/verification role can
    // advance the Uber Eats screenshot step. This is the exact role supplied
    // by the server owner; do not infer customer identity from admin perms,
    // ticket DB state, prompt history, or permission overwrites.
    const UBER_EATS_CUSTOMER_ROLE_ID = '1576393151680225290';
    const hasCustomerRole = Boolean(
      message.member?.roles?.cache?.has(UBER_EATS_CUSTOMER_ROLE_ID)
    );

    if (!hasCustomerRole) {
      logger.info('Uber Eats attachment ignored: sender lacks customer role:', {
        guildId: message.guild.id,
        channelId: message.channel.id,
        userId: authorId,
        requiredRoleId: UBER_EATS_CUSTOMER_ROLE_ID,
      });
      return false;
    }

    const attachment = message.attachments.first();
    if (!attachment?.url) return false;

    // Do not await ticket/database state before sending Step 4.
    // The customer's attachment itself is the authoritative trigger.
    logger.info('Uber Eats customer screenshot trigger accepted:', {
      guildId: message.guild.id,
      channelId: message.channel.id,
      channelName,
      userId: authorId,
      attachmentId: attachment.id || null,
      attachmentName: attachment.name || null,
    });

    let flow = {};
    try {
      const ticketData = await Promise.race([
        getTicketData(message.guild.id, message.channel.id),
        new Promise((resolve) => setTimeout(() => resolve(null), 500)),
      ]);
      flow = ticketData?.uberEatsFlow || {};
    } catch (stateError) {
      logger.warn('Uber Eats ticket state unavailable; continuing without it:', {
        error: stateError.message,
        guildId: message.guild.id,
        channelId: message.channel.id,
      });
    }

    // Keep the screenshot and unlock controls together in the Step 3 prompt.
    let unlockStepSent = false;
    try {
      await message.channel.send({
        embeds: [buildGroupLinkReceivedEmbed(message.guild, flow.groupLink, {
          restaurant: flow.restaurantName || 'See ticket details',
          address: flow.deliveryAddress || 'See ticket details',
          customerMention: '<@' + authorId + '>',
        }, attachment.url)],
        components: buildUnlockButtons(),
      });
      unlockStepSent = true;
    } catch (nextStepError) {
      logger.error('Uber Eats Step 3 unlock prompt could not be sent:', nextStepError);
      try {
        await message.channel.send({
          content: '✅ **Unlock Your Group Order**\n**Step 3 of 6 · Cart & Checkout Total**\nUnlock your group order in Uber Eats, then press the green button below.',
          embeds: [{ image: { url: attachment.url } }],
          components: buildUnlockButtons(),
        });
        unlockStepSent = true;
      } catch (fallbackError) {
        logger.error('Uber Eats Step 3 unlock fallback could not be sent:', fallbackError);
      }
    }

    // OCR is deliberately after the customer-facing transition.
    let ocrText = '';
    let extracted = null;
    try {
      ocrText = await ocrImageUrl(attachment.url);
      extracted = extractFinalTotalFromOcr(ocrText);
    } catch (ocrError) {
      logger.warn('Uber Eats checkout OCR failed:', {
        error: ocrError.message,
        guildId: message.guild.id,
        channelId: message.channel.id,
      });
    }

    const ocrCheckoutDetails = extractCheckoutDetailsFromOcr(ocrText);
    const finalCheckoutDetails = {
      restaurant: flow.restaurantName || ocrCheckoutDetails.restaurant,
      address: flow.deliveryAddress || ocrCheckoutDetails.address,
      phone: flow.phone && flow.phone !== 'Not provided' ? flow.phone : ocrCheckoutDetails.phone,
    };
    const finalTotal = extracted?.amount || null;
    // Preserve screenshot/unlock steps; price for the ticket owner using their Booster role.
    const ticketOwnerId = String(flow.userId || authorId);
    const ticketOwner = ticketOwnerId === authorId
      ? (message.member || await message.guild.members.fetch(ticketOwnerId).catch(() => null))
      : await message.guild.members.fetch(ticketOwnerId).catch(() => null);
    const boosterDiscount = Boolean(ticketOwner?.roles?.cache?.has(BOOSTER_ROLE_ID));
    const priced = finalTotal == null ? null : quote({ service: 'ubereats', amount: finalTotal, isBooster: boosterDiscount });
    const customerTotal = priced?.total ?? null;
    const discountPercent = priced?.discountPercent ?? (boosterDiscount ? 60 : 50);

    let flowOwnerData = null;
    try {
      flowOwnerData = await Promise.race([
        getTicketData(message.guild.id, message.channel.id),
        new Promise((resolve) => setTimeout(() => resolve(null), 500)),
      ]);
    } catch (stateError) {
      logger.warn('Could not reload Uber Eats ticket state after Step 4:', {
        error: stateError.message,
        guildId: message.guild.id,
        channelId: message.channel.id,
      });
    }

    const finalOwnerData = flowOwnerData || {
      id: message.channel.id,
      guildId: message.guild.id,
      userId: authorId,
      status: 'open',
      createdAt: new Date().toISOString(),
      reason: 'Uber Eats delivery order',
    };

    try {
      await saveTicketData(message.guild.id, message.channel.id, {
        ...finalOwnerData,
        userId: finalOwnerData.userId || authorId,
        uberEatsFlow: {
          ...flow,
          stage: 'awaiting_unlock',
          screenshotUrl: attachment.url,
          screenshotSubmittedAt: new Date().toISOString(),
          ...(finalTotal == null ? {} : {
            finalTotal,
            customerTotal,
            discountPercent,
            pricingTier: boosterDiscount ? 'Booster' : 'Regular/VIP',
            calculatedAt: new Date().toISOString(),
          }),
          checkoutDetails: finalCheckoutDetails,
        },
      });
    } catch (saveError) {
      logger.error('Could not save Uber Eats checkout screenshot state:', {
        error: saveError.message,
        guildId: message.guild.id,
        channelId: message.channel.id,
      });
    }

    // Inform the customer immediately; staff must still verify the OCR result.
    if (finalTotal != null && customerTotal != null && Number.isFinite(customerTotal)) {
      try {
        await message.channel.send({
          content: `📸 **Screenshot received** · ${discountPercent}% OFF ${boosterDiscount ? '(Booster)' : '(Regular/VIP)'}\n**Checkout total:** ${finalTotal.toFixed(2)}\n**Estimated GleeMart price:** ${customerTotal.toFixed(2)}\nStaff must verify this total before payment. **Do not pay yet.**`,
          allowedMentions: { parse: [] },
        });
      } catch (previewError) {
        logger.warn('Uber Eats pricing preview failed:', { error: previewError.message });
      }
    }
    return unlockStepSent;
  } catch (error) {
    logger.error('Error handling Uber Eats checkout flow:', {
      error: error.message,
      stack: error.stack,
      guildId: message.guild?.id,
      channelId: message.channel?.id,
      userId: message.author?.id,
      attachmentCount: message.attachments?.size || 0,
    });
    return false;
  }
}

