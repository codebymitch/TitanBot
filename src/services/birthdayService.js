// birthdayService.js

import { PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import {
  getGuildBirthdays,
  setBirthday as dbSetBirthday,
  deleteBirthday as dbDeleteBirthday,
  getMonthName,
  getBirthdayTrackingKey,
} from '../utils/database.js';
import { getEconomyData, incrementEconomyStat, setEconomyData } from '../utils/economy.js';
import { resolveTimezoneOffsetMinutes } from '../utils/timeFormatter.js';
import { getGuildChannelLocks } from './channelLockService.js';
import { logger } from '../utils/logger.js';
import { TitanBotError, ErrorTypes } from '../utils/errorHandler.js';

export const BIRTHDAY_GIFT_COINS = 1000;
export const BIRTHDAY_ROLE_NAME = '🎂・Birthday';

export function validateBirthday(month, day) {
  if (typeof month !== 'number' || typeof day !== 'number' || !Number.isInteger(month) || !Number.isInteger(day)) {
    return {
      isValid: false,
      error: 'Month and day must be whole numbers',
    };
  }

  if (month < 1 || month > 12) {
    return {
      isValid: false,
      error: 'Month must be between 1 and 12',
    };
  }

  if (day < 1 || day > 31) {
    return {
      isValid: false,
      error: 'Day must be between 1 and 31',
    };
  }

  // Use a leap year (2024) for calendar validation so Feb 29 is allowed cleanly
  const date = new Date(Date.UTC(2024, month - 1, day));
  if (Number.isNaN(date.getTime()) || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return {
      isValid: false,
      error: 'Invalid date. Please check the month and day combination (e.g., February only has up to 29 days).',
    };
  }

  return { isValid: true };
}

export function getNextBirthdayUnix(month, day, timezone = 'UTC', now = new Date()) {
  const offsetMin = resolveTimezoneOffsetMinutes(timezone, now);
  const shiftedNow = new Date(now.getTime() + offsetMin * 60_000);
  const curYear = shiftedNow.getUTCFullYear();
  const curMonth = shiftedNow.getUTCMonth() + 1;
  const curDay = shiftedNow.getUTCDate();

  let targetYear = curYear;
  if (month < curMonth || (month === curMonth && day < curDay)) {
    targetYear += 1;
  }

  // Handle Feb 29 on non-leap years by picking next leap year
  if (month === 2 && day === 29) {
    while (!((targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0)) {
      targetYear += 1;
    }
  }

  // Noon in the user's timezone keeps <t:UNIX:D> on the exact calendar date globally
  const utcNoonMs = Date.UTC(targetYear, month - 1, day, 12, 0, 0) - offsetMin * 60_000;
  return Math.floor(utcNoonMs / 1000);
}

export async function setBirthday(client, guildId, userId, month, day, timezone = null) {
  try {
    const validation = validateBirthday(month, day);
    if (!validation.isValid) {
      logger.warn('Birthday validation failed', {
        userId,
        guildId,
        month,
        day,
        error: validation.error,
      });

      throw new TitanBotError(
        validation.error,
        ErrorTypes.VALIDATION,
        validation.error,
        { month, day, userId, guildId },
      );
    }

    const cleanTz = timezone ? String(timezone).trim().slice(0, 64) : null;
    const success = await dbSetBirthday(client, guildId, userId, month, day, cleanTz);

    if (!success) {
      throw new TitanBotError(
        'Failed to save birthday to database',
        ErrorTypes.DATABASE,
        'Failed to set your birthday. Please try again later.',
        { userId, guildId, month, day },
      );
    }

    const nextUnix = getNextBirthdayUnix(month, day, cleanTz || 'UTC');

    logger.info('Birthday set successfully', {
      userId,
      guildId,
      month,
      day,
      timezone: cleanTz || 'UTC',
      monthName: getMonthName(month),
    });

    return {
      data: {
        month,
        day,
        timezone: cleanTz || 'UTC',
        monthName: getMonthName(month),
        nextBirthdayUnix: nextUnix,
      },
    };
  } catch (error) {
    logger.error('Error in setBirthday service', {
      error: error.message,
      stack: error.stack,
      userId,
      guildId,
      month,
      day,
    });

    throw error;
  }
}

export async function getUserBirthday(client, guildId, userId) {
  try {
    const birthdays = await getGuildBirthdays(client, guildId);
    const birthdayData = birthdays[userId];

    if (!birthdayData) {
      return null;
    }

    return {
      month: birthdayData.month,
      day: birthdayData.day,
      timezone: birthdayData.timezone || 'UTC',
      monthName: getMonthName(birthdayData.month),
      nextBirthdayUnix: getNextBirthdayUnix(birthdayData.month, birthdayData.day, birthdayData.timezone || 'UTC'),
    };
  } catch (error) {
    logger.error('Error in getUserBirthday service', {
      error: error.message,
      userId,
      guildId,
    });
    throw error;
  }
}

export async function getAllBirthdays(client, guildId) {
  try {
    const birthdays = await getGuildBirthdays(client, guildId);

    if (!birthdays || Object.keys(birthdays).length === 0) {
      return [];
    }

    const sortedBirthdays = Object.entries(birthdays)
      .map(([userId, data]) => ({
        userId,
        month: data.month,
        day: data.day,
        timezone: data.timezone || 'UTC',
        monthName: getMonthName(data.month),
      }))
      .sort((a, b) => {
        if (a.month !== b.month) return a.month - b.month;
        return a.day - b.day;
      });

    return sortedBirthdays;
  } catch (error) {
    logger.error('Error in getAllBirthdays service', {
      error: error.message,
      guildId,
    });
    throw error;
  }
}

export async function deleteBirthday(client, guildId, userId) {
  try {
    const birthday = await getUserBirthday(client, guildId, userId);

    if (!birthday) {
      return {
        status: 'not_found',
      };
    }

    const success = await dbDeleteBirthday(client, guildId, userId);

    if (!success) {
      throw new TitanBotError(
        'Failed to delete birthday from database',
        ErrorTypes.DATABASE,
        'Failed to remove your birthday. Please try again.',
        { userId, guildId },
      );
    }

    logger.info('Birthday removed successfully', {
      userId,
      guildId,
    });

    return {
      status: 'removed',
    };
  } catch (error) {
    logger.error('Error in deleteBirthday service', {
      error: error.message,
      userId,
      guildId,
    });
    throw error;
  }
}

export async function getUpcomingBirthdays(client, guildId, limit = 10) {
  try {
    const birthdays = await getGuildBirthdays(client, guildId);

    if (!birthdays || Object.keys(birthdays).length === 0) {
      return [];
    }

    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const currentYear = todayUtc.getUTCFullYear();

    const upcomingBirthdays = [];

    for (const [userId, userData] of Object.entries(birthdays)) {
      let nextBirthday = new Date(Date.UTC(currentYear, userData.month - 1, userData.day));

      if (nextBirthday < todayUtc) {
        nextBirthday = new Date(Date.UTC(currentYear + 1, userData.month - 1, userData.day));
      }

      const daysUntil = Math.round((nextBirthday - todayUtc) / (1000 * 60 * 60 * 24));
      const nextBirthdayUnix = getNextBirthdayUnix(
        userData.month,
        userData.day,
        userData.timezone || 'UTC',
        now,
      );

      upcomingBirthdays.push({
        userId,
        month: userData.month,
        day: userData.day,
        timezone: userData.timezone || 'UTC',
        monthName: getMonthName(userData.month),
        date: nextBirthday,
        daysUntil,
        nextBirthdayUnix,
      });
    }

    upcomingBirthdays.sort((a, b) => a.daysUntil - b.daysUntil);

    return upcomingBirthdays.slice(0, limit);
  } catch (error) {
    logger.error('Error in getUpcomingBirthdays service', {
      error: error.message,
      guildId,
      limit,
    });
    throw error;
  }
}

export async function getTodaysBirthdays(client, guildId) {
  try {
    const birthdays = await getGuildBirthdays(client, guildId);
    const today = new Date();
    const currentMonth = today.getUTCMonth() + 1;
    const currentDay = today.getUTCDate();

    const todaysBirthdays = [];

    for (const [userId, userData] of Object.entries(birthdays)) {
      if (userData.month === currentMonth && userData.day === currentDay) {
        todaysBirthdays.push({
          userId,
          month: userData.month,
          day: userData.day,
          monthName: getMonthName(userData.month),
        });
      }
    }

    return todaysBirthdays;
  } catch (error) {
    logger.error('Error in getTodaysBirthdays service', {
      error: error.message,
      guildId,
    });
    throw error;
  }
}

async function resolveOrCreateBirthdayRole(guild, client, config) {
  if (config?.birthdayRoleId) {
    const existingConfigured =
      guild.roles.cache.get(config.birthdayRoleId) ||
      (await guild.roles.fetch(config.birthdayRoleId).catch(() => null));
    if (existingConfigured) return existingConfigured;
  }

  const byName = guild.roles.cache.find(
    (r) =>
      r.name.toLowerCase() === BIRTHDAY_ROLE_NAME.toLowerCase() ||
      r.name.toLowerCase() === 'birthday',
  );
  if (byName) {
    await updateGuildConfig(client, guild.id, { birthdayRoleId: byName.id }).catch(() => {});
    return byName;
  }

  const botMember = guild.members?.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return null;
  }

  try {
    const created = await guild.roles.create({
      name: BIRTHDAY_ROLE_NAME,
      colors: { primaryColor: '#EC4899' },
      hoist: false,
      mentionable: false,
      permissions: [],
      reason: 'FallenAngel Daily Birthday Celebration Role (24h)',
    });
    await updateGuildConfig(client, guild.id, { birthdayRoleId: created.id }).catch(() => {});
    return created;
  } catch {
    return null;
  }
}

export async function checkBirthdays(client) {
  const today = new Date();
  const currentMonth = today.getUTCMonth() + 1;
  const currentDay = today.getUTCDate();
  const dateStamp = `${today.getUTCFullYear()}-${String(currentMonth).padStart(2, '0')}-${String(currentDay).padStart(2, '0')}`;

  if (process.env.NODE_ENV !== 'production') {
    logger.debug(`🎂 Running daily birthday check for UTC: ${currentMonth}/${currentDay}.`);
  }

  for (const [guildId, guild] of client.guilds.cache) {
    try {
      const config = await getGuildConfig(client, guildId);
      const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
      const targetChannelId =
        config?.birthdayChannelId ||
        locks?.birthdaysChannelId ||
        locks?.createdIds?.channels?.birthdaysChannelId ||
        null;

      if (!targetChannelId) {
        continue;
      }

      const channel =
        guild.channels.cache.get(targetChannelId) ||
        (await guild.channels.fetch(targetChannelId).catch(() => null));
      if (!channel?.isTextBased?.()) continue;

      const trackingKey = getBirthdayTrackingKey(guildId);
      const trackingData = (await client.db.get(trackingKey)) || {};
      const updatedTrackingData = { ...trackingData };

      // Guard against duplicate runs on the same UTC date
      if (trackingData._lastCelebratedDate === dateStamp) {
        continue;
      }

      const birthdayRole = await resolveOrCreateBirthdayRole(guild, client, config);

      // Remove yesterday's 24-hour birthday role
      for (const userId of Object.keys(trackingData)) {
        if (userId.startsWith('_')) continue;
        try {
          if (birthdayRole) {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (member && member.roles.cache.has(birthdayRole.id)) {
              await member.roles.remove(birthdayRole, '24-hour birthday role expired').catch(() => {});
            }
          }
          delete updatedTrackingData[userId];
        } catch (error) {
          logger.error(`Error removing birthday role from ${userId}:`, error);
        }
      }

      const birthdays = (await getGuildBirthdays(client, guildId)) || {};
      const birthdayMembers = [];
      for (const [userId, userData] of Object.entries(birthdays)) {
        if (userData.month === currentMonth && userData.day === currentDay) {
          const member = await guild.members.fetch(userId).catch(() => null);
          if (member) {
            birthdayMembers.push(member);
            if (birthdayRole && birthdayRole.position < (guild.members.me?.roles?.highest?.position || 0)) {
              await member.roles.add(birthdayRole, 'Happy Birthday! 🎉').catch(() => {});
              updatedTrackingData[userId] = true;
            }
            // Award 1,000-coin birthday gift
            try {
              const econ = await getEconomyData(client, guildId, userId);
              if (econ) {
                econ.wallet = Math.max(0, Math.floor((Number(econ.wallet) || 0) + BIRTHDAY_GIFT_COINS));
                incrementEconomyStat(econ, 'birthdayGifts', 1);
                await setEconomyData(client, guildId, userId, econ);
              }
            } catch (econErr) {
              logger.debug(`Could not award birthday coins to ${userId}:`, econErr?.message || econErr);
            }
          }
        }
      }

      updatedTrackingData._lastCelebratedDate = dateStamp;
      await client.db.set(trackingKey, updatedTrackingData);

      if (birthdayMembers.length > 0) {
        const mentionList = birthdayMembers.map((m) => `<@${m.id}>`).join(', ');
        const roleNote = birthdayRole ? `\n• Awarded ${birthdayRole} for 24 hours` : '';

        await channel.send({
          content: mentionList,
          embeds: [{
            title: '🎂 Happy Birthday!',
            description: [
              `Wish a huge **Happy Birthday** to ${mentionList}! 🎉🎈`,
              '',
              `• Gifted **$${BIRTHDAY_GIFT_COINS.toLocaleString()} coins** to your wallet${roleNote}`,
            ].join('\n'),
            color: 0xEC4899,
            footer: { text: 'Fallen Angel Birthdays • Daily Celebration' },
            timestamp: new Date(),
          }],
        }).catch((err) => {
          logger.warn(`Failed to post birthday celebration in ${channel.id}:`, err?.message || err);
        });
      }
    } catch (error) {
      logger.error(`Error processing birthdays for guild ${guildId}:`, error);
    }
  }
}