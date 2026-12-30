import { PermissionFlagsBits } from 'discord.js';
import { createGameEmbed } from '../commands/Fun/modules/gameUtils.js';
import { getGuildChannelLocks, saveGuildChannelLocks } from './channelLockService.js';
import { logger } from '../utils/logger.js';

export const LEVEL_TIER_ROLES = [
  { key: 'tier_2', level: 2, name: '🌱・Shy', color: '#86EFAC', summary: 'Reached Level 2 in chat' },
  { key: 'tier_5', level: 5, name: '💬・Chatter', color: '#60A5FA', summary: 'Reached Level 5 in chat' },
  { key: 'tier_10', level: 10, name: '✨・Engager', color: '#A78BFA', summary: 'Reached Level 10 in chat' },
  { key: 'tier_15', level: 15, name: '🔥・Regular', color: '#FB923C', summary: 'Reached Level 15 in chat' },
  { key: 'tier_25', level: 25, name: '⚡・Yapper', color: '#FACC15', summary: 'Reached Level 25 in chat' },
  { key: 'tier_40', level: 40, name: '👑・Server Legend', color: '#F472B6', summary: 'Reached Level 40 in chat' },
];

export const ACHIEVEMENT_ROLES = [
  {
    key: 'gambler',
    name: '🎰・Gambler',
    color: '#F43F5E',
    requirement: 'Play 25+ casino rounds (/blackjack, /roulette, /slots, /mines, /coinflip, /gamble)',
    threshold: 25,
    check: (userData) => {
      const s = userData?.stats || {};
      const rounds = Math.max(
        Number(s.casinoRounds) || 0,
        (Number(s.gambleWins) || 0) + (Number(s.gambleLosses) || 0),
      );
      return rounds >= 25;
    },
  },
  {
    key: 'investor',
    name: '📈・Investor',
    color: '#10B981',
    requirement: 'Deposit or hold 25,000+ coins in /bank (unlocks daily bank interest bonus)',
    threshold: 25000,
    check: (userData) => {
      const s = userData?.stats || {};
      return Math.max(Number(userData?.bank) || 0, Number(s.maxBankBalance) || 0) >= 25000;
    },
  },
  {
    key: 'miner',
    name: '⛏️・Miner',
    color: '#F59E0B',
    requirement: 'Complete 20+ /mine or /work shifts',
    threshold: 20,
    check: (userData) => {
      const s = userData?.stats || {};
      return (Number(s.mineCount) || 0) + (Number(s.workCount) || 0) >= 20;
    },
  },
  {
    key: 'puzzle_master',
    name: '🧩・Puzzle Master',
    color: '#38BDF8',
    requirement: 'Win 15+ /puzzle or /wordle challenges',
    threshold: 15,
    check: (userData) => {
      const s = userData?.stats || {};
      return (Number(s.puzzlesWon) || 0) + (Number(s.wordleWins) || 0) >= 15;
    },
  },
  {
    key: 'dedicated',
    name: '🔥・Dedicated',
    color: '#FB7185',
    requirement: 'Reach a 7-day /daily streak (boosts daily streak multiplier up to 2.0x)',
    threshold: 7,
    check: (userData) => {
      const s = userData?.stats || {};
      return Math.max(Number(userData?.dailyStreak) || 0, Number(s.maxDailyStreak) || 0) >= 7;
    },
  },
];

async function findOrCreateCosmeticRole(guild, def, reason) {
  const existing = guild.roles.cache.find(
    (r) => r.name.toLowerCase() === def.name.toLowerCase(),
  );
  if (existing) {
    return { role: existing, created: false };
  }

  const botMember = guild.members?.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return { role: null, created: false };
  }

  try {
    const created = await guild.roles.create({
      name: def.name,
      colors: { primaryColor: def.color },
      hoist: false,
      mentionable: false,
      permissions: [],
      reason,
    });
    return { role: created, created: true };
  } catch (error) {
    logger.debug(`Could not create role ${def.name} in guild ${guild.id}:`, error?.message || error);
    return { role: null, created: false };
  }
}

export async function ensureProgressionAndAchievementRoles(
  guild,
  { includeLevelTiers = true, includeAchievements = true } = {},
) {
  const botMember = guild?.members?.me;
  if (!guild || !botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return {
      ok: false,
      levelTierRoles: {},
      achievementRoles: {},
      createdRoleIds: [],
      results: [],
    };
  }

  await guild.roles.fetch().catch(() => {});
  const levelTierRoles = {};
  const achievementRoles = {};
  const createdRoleIds = [];
  const newlyCreatedRoles = [];
  const results = [];

  if (includeLevelTiers) {
    for (const def of LEVEL_TIER_ROLES) {
      const { role, created } = await findOrCreateCosmeticRole(
        guild,
        def,
        'FallenAngel Setup — Level Progression Tier Role',
      );
      if (role) {
        levelTierRoles[String(def.level)] = role.id;
        if (created) {
          createdRoleIds.push(role.id);
          newlyCreatedRoles.push(role);
        }
        results.push({
          key: def.key,
          name: role.name,
          id: role.id,
          status: created ? 'created' : 'existing',
          summary: `Level ${def.level} chat tier`,
        });
      }
    }
  }

  if (includeAchievements) {
    for (const def of ACHIEVEMENT_ROLES) {
      const { role, created } = await findOrCreateCosmeticRole(
        guild,
        def,
        'FallenAngel Setup — Lifestyle Achievement Role',
      );
      if (role) {
        achievementRoles[def.key] = role.id;
        if (created) {
          createdRoleIds.push(role.id);
          newlyCreatedRoles.push(role);
        }
        results.push({
          key: def.key,
          name: role.name,
          id: role.id,
          status: created ? 'created' : 'existing',
          summary: def.requirement,
        });
      }
    }
  }

  // Position newly created progression/achievement roles below moderation & ping roles (above @everyone)
  if (newlyCreatedRoles.length > 0) {
    try {
      const memberRole = guild.roles.cache.find((r) => r.name.toLowerCase() === 'member');
      const basePos = memberRole ? Math.max(1, memberRole.position - 1) : 1;
      const positions = newlyCreatedRoles.map((role, idx) => ({
        role: role.id,
        position: Math.max(1, Math.min(botMember.roles.highest.position - 1, basePos + idx)),
      }));
      if (positions.length > 0) {
        await guild.roles.setPositions(positions).catch(() => {});
      }
    } catch {
      // Non-critical position tweak
    }
  }

  return {
    ok: true,
    levelTierRoles,
    achievementRoles,
    createdRoleIds,
    results,
  };
}

export function getLevelTierForLevel(level) {
  const lvl = Number(level) || 0;
  let matched = null;
  for (const tier of LEVEL_TIER_ROLES) {
    if (lvl >= tier.level) {
      matched = tier;
    }
  }
  return matched;
}

export async function syncMemberLevelTierRole(client, guild, member, level) {
  if (!guild || !member) return { unlockedRoleId: null, unlockedRoleName: null, tier: null, newlyAwarded: false };
  const botMember = guild.members?.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return { unlockedRoleId: null, unlockedRoleName: null, tier: null, newlyAwarded: false };
  }

  const targetTier = getLevelTierForLevel(level);
  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  const tierRoleMap = { ...(locks?.levelTierRoles || {}) };

  const tierRolesByLevel = new Map();
  let mapDirty = false;

  for (const tier of LEVEL_TIER_ROLES) {
    const storedId = tierRoleMap[String(tier.level)];
    let role = storedId ? guild.roles.cache.get(storedId) : null;
    if (!role) {
      role = guild.roles.cache.find((r) => r.name.toLowerCase() === tier.name.toLowerCase()) || null;
      if (role) {
        tierRoleMap[String(tier.level)] = role.id;
        mapDirty = true;
      }
    }
    if (role) {
      tierRolesByLevel.set(tier.level, role);
    }
  }

  if (targetTier && !tierRolesByLevel.has(targetTier.level)) {
    const { role, created } = await findOrCreateCosmeticRole(
      guild,
      targetTier,
      `Level ${targetTier.level} tier role`,
    );
    if (role) {
      tierRolesByLevel.set(targetTier.level, role);
      tierRoleMap[String(targetTier.level)] = role.id;
      mapDirty = true;
      if (created && locks) {
        locks.createdRoleIds = [...new Set([...(locks.createdRoleIds || []), role.id])];
      }
    }
  }

  if (mapDirty && locks) {
    await saveGuildChannelLocks(client, guild.id, {
      ...locks,
      levelTierRoles: tierRoleMap,
    }).catch(() => {});
  }

  const targetRole = targetTier ? tierRolesByLevel.get(targetTier.level) || null : null;
  let newlyAwarded = false;

  // Remove any other tier roles (lower or higher if level was adjusted) so profile stays clean
  for (const [tierLvl, role] of tierRolesByLevel.entries()) {
    if (targetRole && role.id === targetRole.id) continue;
    if (member.roles.cache.has(role.id) && role.position < botMember.roles.highest.position) {
      await member.roles.remove(role, `Replaced by level ${level} tier`).catch(() => {});
    }
  }

  if (targetRole && targetRole.position < botMember.roles.highest.position) {
    if (!member.roles.cache.has(targetRole.id)) {
      await member.roles.add(targetRole, `Reached Level ${level} (${targetTier.name})`).catch(() => {});
      newlyAwarded = true;
    }
  }

  return {
    unlockedRoleId: targetRole?.id || null,
    unlockedRoleName: targetRole?.name || targetTier?.name || null,
    tier: targetTier,
    newlyAwarded,
  };
}

export async function evaluateAndAwardAchievements(
  client,
  guild,
  member,
  userData,
  { channel = null, announce = true } = {},
) {
  if (!guild || !member || !userData) return { newlyUnlocked: [] };

  const botMember = guild.members?.me;
  const canManageRoles = Boolean(botMember?.permissions?.has(PermissionFlagsBits.ManageRoles));

  const locks = await getGuildChannelLocks(client, guild.id).catch(() => null);
  const achMap = { ...(locks?.achievementRoles || {}) };
  let locksDirty = false;

  if (!userData.stats || typeof userData.stats !== 'object') {
    userData.stats = {};
  }

  const newlyUnlocked = [];

  for (const def of ACHIEVEMENT_ROLES) {
    if (!def.check(userData)) continue;

    let role = achMap[def.key] ? guild.roles.cache.get(achMap[def.key]) : null;
    if (!role) {
      role = guild.roles.cache.find((r) => r.name.toLowerCase() === def.name.toLowerCase()) || null;
      if (!role && canManageRoles) {
        const res = await findOrCreateCosmeticRole(
          guild,
          def,
          `FallenAngel Achievement Role (${def.name})`,
        );
        role = res.role;
        if (role && res.created && locks) {
          locks.createdRoleIds = [...new Set([...(locks.createdRoleIds || []), role.id])];
        }
      }
      if (role) {
        achMap[def.key] = role.id;
        locksDirty = true;
      }
    }

    const statKey = `ach_${def.key}`;
    const alreadyRecorded = Number(userData.stats[statKey]) > 0;
    const alreadyHasRole = role ? member.roles.cache.has(role.id) : alreadyRecorded;

    if (role && canManageRoles && role.position < botMember.roles.highest.position && !member.roles.cache.has(role.id)) {
      await member.roles.add(role, `Achievement unlocked: ${def.name}`).catch(() => {});
    }

    if (!alreadyRecorded && !alreadyHasRole) {
      userData.stats[statKey] = Date.now();
      newlyUnlocked.push({
        key: def.key,
        name: role?.name || def.name,
        roleId: role?.id || null,
        requirement: def.requirement,
      });
    } else if (!alreadyRecorded) {
      userData.stats[statKey] = Date.now();
    }
  }

  if (locksDirty && locks) {
    await saveGuildChannelLocks(client, guild.id, {
      ...locks,
      achievementRoles: achMap,
    }).catch(() => {});
  }

  if (newlyUnlocked.length > 0) {
    const { setEconomyData } = await import('../utils/economy.js');
    await setEconomyData(client, guild.id, member.id, userData).catch(() => {});

    if (announce && channel?.isSendable?.()) {
      const unlockLines = newlyUnlocked.map(
        (u) => `${u.roleId ? `<@&${u.roleId}>` : `**${u.name}**`} — *${u.requirement}*`,
      );
      const embed = createGameEmbed({
        title: '🏆 Lifestyle Achievement Unlocked!',
        description: `<@${member.id}> unlocked a new achievement role!\n\n${unlockLines.join('\n')}`,
        color: 0xF59E0B,
        thumbnail: member.user.displayAvatarURL({ extension: 'png', size: 128 }),
        footer: 'Fallen Angel Achievements • Keep grinding!',
      });
      await channel.send({ embeds: [embed] }).catch(() => {});
    }
  }

  return { newlyUnlocked };
}

export function buildLevelTierGuideLines(levelTierRoles = {}, guild = null) {
  return LEVEL_TIER_ROLES.map((tier) => {
    const roleId = levelTierRoles?.[String(tier.level)] ||
      guild?.roles?.cache?.find((r) => r.name.toLowerCase() === tier.name.toLowerCase())?.id;
    const mention = roleId ? `<@&${roleId}>` : `**${tier.name}**`;
    return `• **Level ${tier.level}+** — ${mention}`;
  }).join('\n');
}

export function buildAchievementRoleGuideLines(achievementRoles = {}, guild = null) {
  return ACHIEVEMENT_ROLES.map((def) => {
    const roleId = achievementRoles?.[def.key] ||
      guild?.roles?.cache?.find((r) => r.name.toLowerCase() === def.name.toLowerCase())?.id;
    const mention = roleId ? `<@&${roleId}>` : `**${def.name}**`;
    return `• ${mention} — ${def.requirement}`;
  }).join('\n');
}
