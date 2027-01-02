// src/commands/Community/realm.js — Veil Server Interlink ("Me:Zero Fracture")

import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { withErrorHandling } from '../../utils/errorHandler.js';
import { toDiscordTimestamp } from '../../utils/economy.js';
import {
  ME_ZERO_LORE,
  buildBalanceMeter,
  createInviteCode,
  createRealmEmbed,
  executeCrossRealmRobSkirmish,
  executeRealmRaid,
  getActiveRealmLink,
  getAlignmentMeta,
  getCouncilChronicleData,
  getGuildSide,
  giftCrossRealmCoins,
  linkViaInviteCode,
  linkViaTargetGuild,
  proposeCouncilDecree,
  sendFractureChallenge,
  startCrossRealmPuzzleSkirmish,
  startJointGiveaway,
  summonCouncilSession,
  switchRealmMode,
  unlinkRealms,
} from '../../services/realmService.js';

export default {
  slashOnly: true,
  category: 'Community',
  data: new SlashCommandBuilder()
    .setName('realm')
    .setDescription('Veil Server Interlink (Me:Zero Fracture) — link realms, chat, war, peace & council')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('link')
        .setDescription('Link two Public Community servers (instant for same owner, or redeem ZERO-XXXX)')
        .addStringOption((opt) =>
          opt
            .setName('target_server_id')
            .setDescription('Target server ID (instant link if you own both servers)')
            .setRequired(false)
            .setAutocomplete(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('code')
            .setDescription('15-minute fracture code (ZERO-XXXX) from another server owner')
            .setRequired(false)
            .setMaxLength(16),
        )
        .addStringOption((opt) =>
          opt
            .setName('alignment')
            .setDescription('Realm alignment for this server (defaults to Bright Golden)')
            .setRequired(false)
            .addChoices(
              { name: '☀️ Bright Golden Realm (#F5C418)', value: 'bright_golden' },
              { name: '🩸 Dark Crimson Realm (#DC2626)', value: 'dark_crimson' },
            ),
        )
        .addStringOption((opt) =>
          opt
            .setName('mode')
            .setDescription('Starting dimensional state (defaults to Peace Treaty)')
            .setRequired(false)
            .addChoices(
              { name: '🕊️ Peace Treaty', value: 'peace' },
              { name: '⚔️ Realm War', value: 'war' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('invite-code')
        .setDescription('Generate a 15-minute Me:Zero fracture code (ZERO-XXXX) for another owner')
        .addStringOption((opt) =>
          opt
            .setName('alignment')
            .setDescription('Choose your server Realm alignment')
            .setRequired(true)
            .addChoices(
              { name: '☀️ Bright Golden Realm', value: 'bright_golden' },
              { name: '🩸 Dark Crimson Realm', value: 'dark_crimson' },
            ),
        )
        .addStringOption((opt) =>
          opt
            .setName('mode')
            .setDescription('Proposed initial dimensional state')
            .setRequired(false)
            .addChoices(
              { name: '🕊️ Peace Treaty', value: 'peace' },
              { name: '⚔️ Realm War', value: 'war' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('challenge')
        .setDescription('Send an official Me:Zero Fracture Challenge DM & alert to another server Owner')
        .addStringOption((opt) =>
          opt
            .setName('server_id')
            .setDescription('Target server ID where Fallen Angel is also present')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('mode')
            .setDescription('Challenge mode (Peace Treaty or Realm War)')
            .setRequired(true)
            .addChoices(
              { name: '🕊️ Peace Treaty', value: 'peace' },
              { name: '⚔️ Realm War', value: 'war' },
            ),
        )
        .addStringOption((opt) =>
          opt
            .setName('alignment')
            .setDescription('Your Realm alignment (defaults to Bright Golden)')
            .setRequired(false)
            .addChoices(
              { name: '☀️ Bright Golden Realm', value: 'bright_golden' },
              { name: '🩸 Dark Crimson Realm', value: 'dark_crimson' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('unlink')
        .setDescription('Seal the Me:Zero fracture and disconnect both realms (Owner only)'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('status')
        .setDescription('View live Me:Zero Fracture status, alignments, Balance Meter & Scoreboard'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('gift')
        .setDescription('Gift Coins from your wallet to a member in the linked server (Peace State)')
        .addStringOption((opt) =>
          opt
            .setName('target_user_id')
            .setDescription('Recipient in the linked server (search by username or paste ID)')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('amount')
            .setDescription('Coins to send from your wallet')
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(1000000000),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('giveaway')
        .setDescription('Launch a shared Joint Giveaway across both linked servers (Peace State)')
        .addStringOption((opt) =>
          opt
            .setName('prize')
            .setDescription('Giveaway prize')
            .setRequired(true)
            .setMaxLength(140),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('duration_minutes')
            .setDescription('Duration in minutes (default: 10)')
            .setRequired(false)
            .setMinValue(1)
            .setMaxValue(10080),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('winners')
            .setDescription('Number of winners (default: 1)')
            .setRequired(false)
            .setMinValue(1)
            .setMaxValue(10),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('economy_amount')
            .setDescription('Optional Coins auto-deposited to winner bank')
            .setRequired(false)
            .setMinValue(0)
            .setMaxValue(1000000000),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('raid')
        .setDescription('Launch a cross-server raid across Me:Zero (War State)'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('skirmish')
        .setDescription('Launch a cross-realm Puzzle Duel or Cross-Realm Rob skirmish (War State)')
        .addStringOption((opt) =>
          opt
            .setName('type')
            .setDescription('Skirmish type')
            .setRequired(true)
            .addChoices(
              { name: '🧩 Cross-Realm Puzzle Duel', value: 'puzzle' },
              { name: '🕶️ Cross-Realm Rob Heist', value: 'rob' },
            ),
        )
        .addStringOption((opt) =>
          opt
            .setName('target_user_id')
            .setDescription('Target member in the linked server (optional for Rob; random if omitted)')
            .setRequired(false)
            .setAutocomplete(true),
        ),
    )
    .addSubcommandGroup((group) =>
      group
        .setName('council')
        .setDescription('The Me:Zero Council — Fallen Angel presides as silent Listener & Arbiter')
        .addSubcommand((sub) =>
          sub
            .setName('summon')
            .setDescription('Summon both server owners/leaders into a formal Me:Zero Council Session')
            .addStringOption((opt) =>
              opt
                .setName('topic')
                .setDescription('Topic of the Council Session')
                .setRequired(true)
                .setMaxLength(240),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('propose')
            .setDescription('Issue a monochrome Me:Zero Binding Decree requiring both owners to Sign Oath')
            .addStringOption((opt) =>
              opt
                .setName('terms')
                .setDescription('Decree terms')
                .setRequired(true)
                .addChoices(
                  { name: '🕊️ Peace Ceasefire', value: 'peace_ceasefire' },
                  { name: '💰 Treasury Tribute', value: 'tribute' },
                  { name: '⚔️ War Rules', value: 'war_rules' },
                  { name: '🎉 Joint Event', value: 'joint_event' },
                ),
            )
            .addStringOption((opt) =>
              opt
                .setName('duration')
                .setDescription('Binding duration')
                .setRequired(true)
                .addChoices(
                  { name: '24 Hours (24h)', value: '24h' },
                  { name: '3 Days (3d)', value: '3d' },
                  { name: '7 Days (7d)', value: '7d' },
                ),
            )
            .addIntegerOption((opt) =>
              opt
                .setName('tribute_amount')
                .setDescription('Coin tribute amount (for Tribute terms; default 2,500)')
                .setRequired(false)
                .setMinValue(100)
                .setMaxValue(1000000000),
            )
            .addStringOption((opt) =>
              opt
                .setName('notes')
                .setDescription('Additional decree stipulations')
                .setRequired(false)
                .setMaxLength(300),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('chronicle')
            .setDescription('View the Me:Zero Council Chronicle transcript & oath records')
            .addIntegerOption((opt) =>
              opt
                .setName('limit')
                .setDescription('Number of recent entries to display (default: 15)')
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(25),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('mode')
            .setDescription('Shift the Me:Zero dimensional state between Peace Treaty and Realm War (Owner)')
            .addStringOption((opt) =>
              opt
                .setName('state')
                .setDescription('Target dimensional state')
                .setRequired(true)
                .addChoices(
                  { name: '🕊️ Peace Treaty', value: 'peace' },
                  { name: '⚔️ Realm War', value: 'war' },
                ),
            ),
        ),
    ),

  async autocomplete(interaction, client) {
    try {
      const focused = interaction.options.getFocused(true);
      const q = String(focused.value || '').trim().toLowerCase();

      if (focused.name === 'target_server_id' || focused.name === 'server_id') {
        const sub = interaction.options.getSubcommand(false);
        const candidates = [];
        for (const guild of client.guilds.cache.values()) {
          if (guild.id === interaction.guildId) continue;
          const isOwned = guild.ownerId === interaction.user.id;
          if (sub === 'link' && !isOwned) continue;
          const isMember = isOwned || guild.members.cache.has(interaction.user.id);
          const isPublic = guild.features?.includes('COMMUNITY');
          if (!isMember && !isPublic) continue;

          const visTag = isPublic ? 'Public Community' : 'Private → Auto-Public';
          const ownerTag = isOwned ? '👑 Yours' : '🌐 Mutual';
          const label = `${guild.name} (${guild.id}) • ${ownerTag} • ${visTag}`.slice(0, 100);
          if (!q || label.toLowerCase().includes(q)) {
            candidates.push({
              name: label,
              value: guild.id,
              score: isOwned ? 2 : isMember ? 1 : 0,
            });
          }
        }
        candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
        return await interaction.respond(
          candidates.slice(0, 25).map(({ name, value }) => ({ name, value })),
        );
      }

      if (focused.name === 'target_user_id') {
        const link = await getActiveRealmLink(interaction.guildId);
        if (!link) return await interaction.respond([]);
        const sideInfo = getGuildSide(link, interaction.guildId);
        const partnerGuild =
          client.guilds.cache.get(sideInfo.partnerGuildId) ||
          (await client.guilds.fetch(sideInfo.partnerGuildId).catch(() => null));
        if (!partnerGuild) return await interaction.respond([]);

        if (partnerGuild.members.cache.size < 10) {
          await partnerGuild.members.fetch({ limit: 50 }).catch(() => {});
        }
        const choices = [];
        for (const m of partnerGuild.members.cache.values()) {
          if (m.user.bot || m.id === interaction.user.id) continue;
          const label = `${m.user.username} (${m.id}) — ${partnerGuild.name}`.slice(0, 100);
          if (!q || label.toLowerCase().includes(q)) {
            choices.push({ name: label, value: m.id });
          }
          if (choices.length >= 25) break;
        }
        return await interaction.respond(choices);
      }

      await interaction.respond([]);
    } catch {
      await interaction.respond([]).catch(() => {});
    }
  },

  execute: withErrorHandling(async (interaction, _config, client) => {
    if (!interaction.guild) {
      return await InteractionHelper.safeEditReply(interaction, {
        content: 'Run `/realm` inside a Discord server.',
      });
    }

    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (group === 'council') {
      if (sub === 'summon') {
        const topic = interaction.options.getString('topic', true);
        const res = await summonCouncilSession(client, interaction.guild, interaction.member, topic);
        if (!res.ok) {
          return await InteractionHelper.safeEditReply(interaction, {
            embeds: [createRealmEmbed({ title: '⚖️ Council Summon Blocked', description: res.error, color: 0xdc2626 })],
          });
        }
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [res.embed],
        });
      }

      if (sub === 'propose') {
        const termsType = interaction.options.getString('terms', true);
        const durationKey = interaction.options.getString('duration', true);
        const tributeAmount = interaction.options.getInteger('tribute_amount') || 0;
        const notes = interaction.options.getString('notes') || '';

        const res = await proposeCouncilDecree(client, interaction.guild, interaction.member, {
          termsType,
          durationKey,
          tributeAmount,
          notes,
        });
        if (!res.ok) {
          return await InteractionHelper.safeEditReply(interaction, {
            embeds: [createRealmEmbed({ title: '⚖️ Council Proposal Rejected', description: res.error, color: 0xdc2626 })],
          });
        }
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRealmEmbed({
              title: '📜 Me:Zero Binding Decree Issued',
              description: `The decree has been posted in both servers' **#${ME_ZERO_LORE.councilChannelName}** chambers. Both Server Owners must click **✍️ Sign Oath** to enact it.`,
              color: ME_ZERO_LORE.whiteInt,
            }),
          ],
        });
      }

      if (sub === 'chronicle') {
        const limit = interaction.options.getInteger('limit') || 15;
        const res = await getCouncilChronicleData(interaction.guild.id, limit);
        if (!res.ok) {
          return await InteractionHelper.safeEditReply(interaction, {
            embeds: [createRealmEmbed({ title: '📜 Council Chronicle', description: res.error, color: 0xdc2626 })],
          });
        }
        const lines = res.entries.map((e) => {
          const t = toDiscordTimestamp(e.ts || Date.now(), 't');
          return `\`${t}\` **[${e.guildName || 'Realm'}]** ${e.authorTag || ''}: ${e.content}`;
        });
        const activeDecrees = res.councils.filter((c) => c.status === 'active' || c.status === 'violated');
        const decreeSummary = activeDecrees
          .slice(0, 5)
          .map((c) => `• **${c.termsType || c.topic}** — \`${c.status.toUpperCase()}\`${c.violatorGuildId ? ` (⚠️ Violated by \`${c.violatorGuildId}\`)` : ''}`)
          .join('\n');

        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRealmEmbed({
              title: '📜 Me:Zero Council Chronicle',
              description: lines.length > 0 ? lines.join('\n').slice(0, 3800) : '*No council words or decrees inscribed yet.*',
              color: ME_ZERO_LORE.whiteInt,
              fields: decreeSummary ? [{ name: 'Recent Decrees & Oaths', value: decreeSummary, inline: false }] : [],
              footer: 'Fallen Angel • Silent Listener & Arbiter of Me:Zero',
            }),
          ],
        });
      }

      if (sub === 'mode') {
        const targetMode = interaction.options.getString('state', true);
        const res = await switchRealmMode(client, interaction.guild, interaction.user.id, targetMode);
        if (!res.ok) {
          return await InteractionHelper.safeEditReply(interaction, {
            embeds: [createRealmEmbed({ title: '⚖️ Mode Shift Denied', description: res.error, color: 0xdc2626 })],
          });
        }
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRealmEmbed({
              title: res.mode === 'war' ? '⚔️ Realm War Initiated' : '🕊️ Peace Treaty Restored',
              description: `Me:Zero dimensional state shifted to **${res.mode === 'war' ? '⚔️ Realm War' : '🕊️ Peace Treaty'}**.`,
              color: ME_ZERO_LORE.whiteInt,
            }),
          ],
        });
      }
    }

    if (sub === 'invite-code') {
      const alignment = interaction.options.getString('alignment', true);
      const mode = interaction.options.getString('mode') || 'peace';
      const res = await createInviteCode(client, interaction.guild, interaction.user.id, alignment, mode);
      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '🌑 Fracture Code Denied', description: res.error, color: 0xdc2626 })],
          flags: MessageFlags.Ephemeral,
        });
      }
      const alignMeta = getAlignmentMeta(alignment);
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createRealmEmbed({
            title: '🌑 Me:Zero 15-Minute Fracture Code Generated',
            description: [
              `Share this code with the other Server Owner to collide in **Me:Zero**:`,
              '',
              `## \`${res.request.code}\``,
              '',
              `**Your Alignment:** ${alignMeta.badge}`,
              `**Proposed State:** ${mode === 'war' ? '⚔️ Realm War' : '🕊️ Peace Treaty'}`,
              `**Expires:** ${toDiscordTimestamp(res.request.expiresAt, 'R')}`,
              res.convertedToPublic
                ? '\n🌐 *This private server was automatically upgraded to **Public Community** to enter Me:Zero.*'
                : '',
            ].filter(Boolean).join('\n'),
            color: ME_ZERO_LORE.whiteInt,
            footer: 'They run /realm link code:' + res.request.code,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'link') {
      const targetId = interaction.options.getString('target_server_id')?.trim();
      const code = interaction.options.getString('code')?.trim();
      const alignment = interaction.options.getString('alignment') || 'bright_golden';
      const mode = interaction.options.getString('mode') || 'peace';

      if (!targetId && !code) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRealmEmbed({
              title: '🌑 Missing Link Target',
              description:
                'Provide either `target_server_id:<id>` (instant link if you own both servers) or `code:ZERO-XXXX` (from another server owner).',
              color: 0xdc2626,
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      const res = code
        ? await linkViaInviteCode(client, interaction.guild, interaction.user.id, code, { mode })
        : await linkViaTargetGuild(client, interaction.guild, targetId, interaction.user.id, { alignment, mode });

      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '🌑 Fracture Could Not Open', description: res.error, color: 0xdc2626 })],
          flags: MessageFlags.Ephemeral,
        });
      }

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createRealmEmbed({
            title: res.sameOwner ? '⚡ Same-Owner Instant Link Established!' : '🌑 Me:Zero Fracture Opened!',
            description: [
              `Linked **${res.link.metadata?.guildAName || res.link.guildAId}** ⇄ **${res.link.metadata?.guildBName || res.link.guildBId}**!`,
              '',
              `• Public Channel: <#${res.link.guildAId === interaction.guildId ? res.link.guildAChannelId : res.link.guildBChannelId}>`,
              `• Council Chamber: <#${res.link.guildAId === interaction.guildId ? res.link.guildACouncilChannelId : res.link.guildBCouncilChannelId}>`,
              res.convertedNames?.length
                ? `\n🌐 **Public Community Upgrade:** ${res.convertedNames.join(' & ')} converted from Private to Public Community.`
                : '',
            ].filter(Boolean).join('\n'),
            color: ME_ZERO_LORE.whiteInt,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'challenge') {
      const targetId = interaction.options.getString('server_id', true).trim();
      const mode = interaction.options.getString('mode', true);
      const alignment = interaction.options.getString('alignment') || 'bright_golden';

      const res = await sendFractureChallenge(client, interaction.guild, targetId, interaction.user.id, mode, alignment);
      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '🌑 Challenge Failed', description: res.error, color: 0xdc2626 })],
          flags: MessageFlags.Ephemeral,
        });
      }

      // Case A auto-linked if user owned both servers
      if (res.sameOwner && res.link) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRealmEmbed({
              title: '⚡ Same-Owner Instant Link Established!',
              description: `Both servers belong to you, so Fallen Angel linked them instantly without a permission prompt! Check <#${res.link.guildAId === interaction.guildId ? res.link.guildAChannelId : res.link.guildBChannelId}>.`,
              color: ME_ZERO_LORE.whiteInt,
            }),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createRealmEmbed({
            title: '⚔️ Official Me:Zero Fracture Challenge Sent!',
            description: [
              `Challenge dispatched to the Owner of **${res.targetGuild.name}** (<@${res.targetGuild.ownerId}>).`,
              '',
              `• **Owner DM Sent:** ${res.dmSent ? '✅ Yes' : '⚠️ DMs closed'}`,
              `• **Server Staff Alert Sent:** ${res.alertSent ? '✅ Yes' : '⚠️ No alert channel found'}`,
              `• **Proposed State:** ${mode === 'war' ? '⚔️ Realm War' : '🕊️ Peace Treaty'}`,
              res.convertedToPublic
                ? '\n🌐 *This server was automatically upgraded to **Public Community** to enter Me:Zero.*'
                : '',
            ].filter(Boolean).join('\n'),
            color: ME_ZERO_LORE.whiteInt,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'unlink') {
      const res = await unlinkRealms(client, interaction.guild, interaction.user.id);
      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '🛡️ Cannot Seal Barrier', description: res.error, color: 0xdc2626 })],
          flags: MessageFlags.Ephemeral,
        });
      }
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createRealmEmbed({
            title: res.oathBroken ? '⚠️ Fracture Severed — Oath-Breaker Marked' : '🛡️ Me:Zero Barrier Sealed',
            description: res.oathBroken
              ? `You severed the link with **${res.partnerGuildName}** before a signed Council Decree expired. Fallen Angel has publicly recorded an **Oath-Breaker** mark.`
              : `Disconnected from **${res.partnerGuildName}**. The Me:Zero barrier has been restored.`,
            color: res.oathBroken ? 0xdc2626 : ME_ZERO_LORE.voidInt,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'status') {
      const link = await getActiveRealmLink(interaction.guild.id, { bypassCache: true });
      if (!link) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRealmEmbed({
              title: '🌑 Me:Zero — Barrier Intact (Unlinked)',
              description: [
                ME_ZERO_LORE.description,
                '',
                'This server is not currently linked across **Me:Zero**.',
                '• Same owner of two servers? Run `/realm link target_server_id:<id>`',
                '• Different owners? Run `/realm invite-code` or `/realm challenge server_id:<id> mode:<peace|war>`',
              ].join('\n'),
              color: ME_ZERO_LORE.voidInt,
            }),
          ],
        });
      }

      const [guildA, guildB] = await Promise.all([
        client.guilds.fetch(link.guildAId).catch(() => null),
        client.guilds.fetch(link.guildBId).catch(() => null),
      ]);
      const nameA = guildA?.name || link.metadata?.guildAName || link.guildAId;
      const nameB = guildB?.name || link.metadata?.guildBName || link.guildBId;
      const metaA = getAlignmentMeta(link.guildAAlignment);
      const metaB = getAlignmentMeta(link.guildBAlignment);
      const now = Date.now();

      const rebalanceLine =
        link.rebalanceExpiresAt > now
          ? `🖤 **Dimensional Rebalance Active:** ${link.rebalanceSide === 'A' ? nameA : nameB} has **${link.rebalanceMultiplier}×** underdog bounty until ${toDiscordTimestamp(link.rebalanceExpiresAt, 'R')}${link.rebalanceShieldUntil > now ? ` + Shield until ${toDiscordTimestamp(link.rebalanceShieldUntil, 'R')}` : ''}`
          : '⚖️ Balanced — no active Fallen Angel intervention.';

      const treatyLine =
        link.ceasefireUntil > now
          ? `🕊️ Signed **Peace Ceasefire** active until ${toDiscordTimestamp(link.ceasefireUntil, 'F')}`
          : link.mode === 'peace'
            ? '🕊️ **Peace State:** +15% Harmony XP & Coin Bonus, `/realm gift`, and `/realm giveaway` active.'
            : '⚔️ **War State:** `/realm raid`, `/realm skirmish`, and `#🌑・me-zero` `/puzzle` & `/rob` skirmishes active.';

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createRealmEmbed({
            title: '🌑 Me:Zero Fracture — Live Status & Scoreboard',
            description: [
              treatyLine,
              '',
              '**Me:Zero Balance Meter**',
              buildBalanceMeter(link, nameA, nameB),
            ].join('\n'),
            color: ME_ZERO_LORE.whiteInt,
            fields: [
              {
                name: `${metaA.badge}`,
                value: `**${nameA}**\nWar Score: **${link.guildAScore}** · Raids: **${link.guildARaids}**\nGifts Sent: **$${Number(link.guildAGifts || 0).toLocaleString()}**`,
                inline: true,
              },
              {
                name: `${metaB.badge}`,
                value: `**${nameB}**\nWar Score: **${link.guildBScore}** · Raids: **${link.guildBRaids}**\nGifts Sent: **$${Number(link.guildBGifts || 0).toLocaleString()}**`,
                inline: true,
              },
              {
                name: 'Fallen Angel Balance Watch',
                value: rebalanceLine,
                inline: false,
              },
              ...(link.oathBreakerGuildId
                ? [{ name: '⚠️ Oath-Breaker Record', value: `Server \`${link.oathBreakerGuildId}\` broke Council terms.`, inline: false }]
                : []),
            ],
            footer: `Link ID: ${link.id} • #${ME_ZERO_LORE.channelName}`,
          }),
        ],
      });
    }

    if (sub === 'gift') {
      const targetUserId = interaction.options.getString('target_user_id', true).trim();
      const amount = interaction.options.getInteger('amount', true);
      const res = await giftCrossRealmCoins(client, interaction.guild, interaction.user, targetUserId, amount);
      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '🕊️ Harmony Gift Failed', description: res.error, color: 0xdc2626 })],
        });
      }
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createRealmEmbed({
            title: '🕊️ Harmony Gift Delivered!',
            description: `Sent **$${res.amount.toLocaleString()} Coins** across **Me:Zero** to **${res.recipientTag}** (*${res.partnerGuildName}*).\nYour New Wallet: **$${res.newWallet.toLocaleString()} Coins**`,
            color: 0xf5c418,
          }),
        ],
      });
    }

    if (sub === 'giveaway') {
      const prize = interaction.options.getString('prize', true);
      const durationMinutes = interaction.options.getInteger('duration_minutes') || 10;
      const winners = interaction.options.getInteger('winners') || 1;
      const economyAmount = interaction.options.getInteger('economy_amount') || 0;

      const res = await startJointGiveaway(client, interaction.guild, interaction.user, {
        prize,
        durationMinutes,
        winners,
        economyAmount,
      });
      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '🎉 Joint Giveaway Blocked', description: res.error, color: 0xdc2626 })],
        });
      }
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createRealmEmbed({
            title: '🎉 Joint Giveaway Launched Across Me:Zero!',
            description: `**${res.giveaway.prize}** is now live in **#${ME_ZERO_LORE.channelName}** across BOTH collided servers! Ends ${toDiscordTimestamp(res.giveaway.endsAt, 'R')}.`,
            color: ME_ZERO_LORE.whiteInt,
          }),
        ],
      });
    }

    if (sub === 'raid') {
      const res = await executeRealmRaid(client, interaction.guild, interaction.user);
      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '⚔️ Raid Blocked', description: res.error, color: 0xdc2626 })],
        });
      }
      return await InteractionHelper.safeEditReply(interaction, { embeds: [res.embed] });
    }

    if (sub === 'skirmish') {
      const type = interaction.options.getString('type', true);
      if (type === 'puzzle') {
        const res = await startCrossRealmPuzzleSkirmish(client, interaction.guild, interaction.user);
        if (!res.ok) {
          return await InteractionHelper.safeEditReply(interaction, {
            embeds: [createRealmEmbed({ title: '🧩 Puzzle Skirmish Blocked', description: res.error, color: 0xdc2626 })],
          });
        }
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createRealmEmbed({
              title: '🧩 Cross-Realm Puzzle Skirmish Deployed!',
              description: `A live puzzle race has been posted in **#${ME_ZERO_LORE.channelName}** on BOTH servers!`,
              color: ME_ZERO_LORE.whiteInt,
            }),
          ],
        });
      }

      const targetUserId = interaction.options.getString('target_user_id')?.trim() || null;
      const res = await executeCrossRealmRobSkirmish(client, interaction.guild, interaction.user, targetUserId);
      if (!res.ok) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [createRealmEmbed({ title: '🕶️ Cross-Realm Heist Blocked', description: res.error, color: 0xdc2626 })],
        });
      }
      return await InteractionHelper.safeEditReply(interaction, { embeds: [res.embed] });
    }
  }, { command: 'realm' }),
};
