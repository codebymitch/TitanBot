import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { LAYOUT, STATUS } from './config.js';
import { getRole, protectedIds } from './common.js';
import { VIP_ROLE_ID } from './vip.js';
import { BOOSTER_ROLE_ID } from './boosters.js';
import { getState, updateState } from './state.js';
import { infoEmbed, panel } from './lyft.js';
import { joinStatusVoiceChannel } from './status.js';

const norm = (s) => s.toLowerCase();
const compact = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function applyCustyPermissions(channel, custyRole, canSend = false) {
  const base = {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessages: canSend,
    SendMessagesInThreads: canSend,
    CreatePublicThreads: false,
    CreatePrivateThreads: false,
  };

  if (channel.type === ChannelType.GuildVoice) {
    base.SendMessages = false;
    base.SendMessagesInThreads = false;
    base.Connect = false;
    base.Speak = false;
    base.Stream = false;
    base.UseVAD = false;
  }

  await channel.permissionOverwrites.edit(custyRole, base);
}


async function applyStaffPermissions(channel, staffRole, client, everyone) {
  const staffAllow = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,
  ];

  await channel.permissionOverwrites.edit(everyone, {
    ViewChannel: false,
  });

  await channel.permissionOverwrites.edit(client.user.id, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    ManageChannels: true,
  });

  await channel.permissionOverwrites.edit(staffRole, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
  });
}

/**
 * Create/reuse the GleeMart layout and apply the existing Custy/Staff role permissions.
 * Existing channels referenced by the ticket config (Uber Eats panel/logs/categories)
 * are excluded by protectedIds() and are never modified.
 *
 * IMPORTANT:
 * - Custy is an existing server role; setup never creates it.
 * - Staff is an existing server role; setup never creates it.
 * - Existing non-protected GleeMart channels/categories are re-permissioned for these roles.
 * - Protected Uber Eats channels are never re-permissioned.
 */
export async function setupLayout(client, guild, { staffRole } = {}) {
  await guild.channels.fetch();

  const protectedSet = await protectedIds(client, guild.id);
  const report = { created: [], reused: [], skipped: [] };
  const everyone = guild.roles.everyone.id;

  // Use the existing server roles. Do not create replacement roles.
  const custyRole = await getRole(guild, 'Custy', { create: false });
  const resolvedStaffRole = staffRole || await getRole(guild, 'Staff', { create: false });

  if (!custyRole) {
    throw new Error('GleeMart setup could not find the existing "Custy" role. No replacement role was created.');
  }

  if (!resolvedStaffRole) {
    throw new Error('GleeMart setup could not find the existing "Staff" role. No replacement role was created.');
  }

  const staffOverwrites = [
    { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels,
      ],
    },
    {
      id: resolvedStaffRole.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
  ];

  const found = {};

  for (const group of LAYOUT) {
    let category = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory
      && !protectedSet.has(c.id) && norm(c.name) === norm(group.category));

    if (!category) {
      category = await guild.channels.create({
        name: group.category,
        type: ChannelType.GuildCategory,
        permissionOverwrites: group.staffOnly
          ? staffOverwrites
          : [{
              id: custyRole.id,
              allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
              deny: [PermissionFlagsBits.SendMessages],
            }],
        reason: 'GleeMart setup',
      });
      report.created.push(group.category);
    } else if (group.staffOnly) {
      // Existing staff category: apply the Staff role permissions instead of leaving
      // only @everyone permissions in place.
      await category.permissionOverwrites.set(staffOverwrites);
      report.reused.push(group.category);
    } else {
      await applyCustyPermissions(category, custyRole, false);
      report.reused.push(group.category);
    }

    for (const def of group.channels) {
      const type = def.type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText;
      const names = [def.name, ...(def.legacyNames || [])].map(norm);
      if (def.id === 'status') names.push(...Object.values(STATUS).map((s) => norm(s.name)));

      const sameName = guild.channels.cache.filter((c) => c.type === type && names.includes(norm(c.name)));
      const existing = sameName.find((c) => !protectedSet.has(c.id));

      if (existing) {
        found[def.id] = existing.id;

        if (group.staffOnly || def.staff) {
          await existing.permissionOverwrites.set(staffOverwrites);
        } else if (def.type === 'voice' && def.id === 'status') {
          await applyCustyPermissions(existing, custyRole, false);
          await existing.permissionOverwrites.edit(client.user.id, {
            ViewChannel: true,
            Connect: true,
            Speak: true,
            Stream: true,
            UseVAD: true,
            ManageChannels: true,
          });

          // Apply the currently persisted status name to the existing channel.
          const statusState = await getState(client, guild.id);
          const statusDef = STATUS[statusState.status] || STATUS.open;
          if (existing.name !== statusDef.name) {
            await existing.setName(statusDef.name, 'GleeMart service status setup');
          }

          // Join the single locked service-status voice channel as GleeMart.
          await joinStatusVoiceChannel(client, guild, existing);
        } else {
          await applyCustyPermissions(existing, custyRole, def.id === 'general');
        }

        report.reused.push(def.name);
        continue;
      }

      if (sameName.size) {
        report.skipped.push(def.name + ' (name belongs to a protected existing channel)');
        continue;
      }

      let overwrites;

      if (def.type === 'voice') {
        overwrites = [
          {
            id: everyone,
            allow: [PermissionFlagsBits.ViewChannel],
            deny: [
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.Speak,
              PermissionFlagsBits.Stream,
              PermissionFlagsBits.UseVAD,
            ],
          },
          {
            id: custyRole.id,
            allow: [PermissionFlagsBits.ViewChannel],
            deny: [
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.Speak,
              PermissionFlagsBits.Stream,
              PermissionFlagsBits.UseVAD,
            ],
          },
          {
            id: client.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.Speak,
              PermissionFlagsBits.Stream,
              PermissionFlagsBits.UseVAD,
              PermissionFlagsBits.ManageChannels,
            ],
          },
        ];
      } else if (def.staff) {
        overwrites = staffOverwrites;
      } else {
        overwrites = [{
          id: custyRole.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.ReadMessageHistory,
            ...(def.id === 'general' ? [PermissionFlagsBits.SendMessages] : []),
          ],
          deny: def.id === 'general'
            ? [
                PermissionFlagsBits.SendMessagesInThreads,
                PermissionFlagsBits.CreatePublicThreads,
                PermissionFlagsBits.CreatePrivateThreads,
              ]
            : [
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.SendMessagesInThreads,
                PermissionFlagsBits.CreatePublicThreads,
                PermissionFlagsBits.CreatePrivateThreads,
              ],
        }];
      }

      const ch = await guild.channels.create({
        name: def.name,
        type,
        parent: category.id,
        ...(overwrites ? { permissionOverwrites: overwrites } : {}),
        reason: 'GleeMart setup',
      });

      found[def.id] = ch.id;

      if (def.type === 'voice' && def.id === 'status') {
        await joinStatusVoiceChannel(client, guild, ch);
      }

      report.created.push(def.name);
    }
  }

  // Refresh the existing Lyft info/panel message so branding changes are applied
  // to the channel that is already in the server. Do not create duplicate messages.
  const lyftInfoChannel = guild.channels.cache.find((ch) =>
    ch.type === ChannelType.GuildText && norm(ch.name) === norm('🚕・lyft-info')
  );

  if (lyftInfoChannel) {
    const botMessages = await lyftInfoChannel.messages.fetch({ limit: 50 });
    const infoMessage = botMessages.find((m) =>
      m.author?.id === client.user.id && m.embeds?.[0]?.title?.includes('OFF Lyft')
    );

    if (infoMessage) {
      await infoMessage.edit({ embeds: [infoEmbed()] });
    } else {
      await lyftInfoChannel.send({ embeds: [infoEmbed()] });
    }

    report.reused.push('🚕・lyft-info (Lyft branding refreshed)');
  } else {
    report.skipped.push('🚕・lyft-info branding (channel not found)');
  }

  // Refresh the existing Lyft ticket-channel panel so its text layout uses the
  // same small Lyft icon and large logo branding as the Lyft info panel.
  // Edit the existing panel when present; do not create duplicates.
  const lyftTicketsChannel = guild.channels.cache.find((ch) =>
    ch.type === ChannelType.GuildText && norm(ch.name) === norm('🎫・lyft-tickets')
  );

  if (lyftTicketsChannel) {
    const botMessages = await lyftTicketsChannel.messages.fetch({ limit: 50 });
    const panelMessage = botMessages.find((m) =>
      m.author?.id === client.user.id && m.embeds?.[0]?.title === '🚕 Book a Lyft'
    );

    if (panelMessage) {
      await panelMessage.edit(panel());
    } else {
      await lyftTicketsChannel.send(panel());
    }

    report.reused.push('🎫・lyft-tickets (Lyft branding refreshed)');
  } else {
    report.skipped.push('🎫・lyft-tickets branding (channel not found)');
  }

  // Add only the Uber Eats info channel next to the existing Uber Eats ticket.
  // The existing Uber Eats ticket/log/group-link channels are never moved, renamed,
  // re-permissioned, or otherwise modified.
  const uberTicket = guild.channels.cache.find((ch) => {
    const name = norm(ch.name);
    return ch.type === ChannelType.GuildText
      && name.includes('uber')
      && name.includes('eats')
      && !name.includes('log')
      && !name.includes('group');
  });

  if (uberTicket) {
    let uberInfo = guild.channels.cache.find((ch) =>
      ch.type === ChannelType.GuildText && compact(ch.name) === compact('uber eats info')
    );

    if (!uberInfo) {
      uberInfo = await guild.channels.create({
        name: 'ℹ️・uber eats info',
        type: ChannelType.GuildText,
        parent: uberTicket.parentId || undefined,
        permissionOverwrites: [{
          id: custyRole.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
          deny: [
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.SendMessagesInThreads,
            PermissionFlagsBits.CreatePublicThreads,
            PermissionFlagsBits.CreatePrivateThreads,
          ],
        }],
        reason: 'GleeMart Uber Eats info channel',
      });

      await uberInfo.send({
        embeds: [{
          color: 0x00D084,
          title: '🍔 Uber Eats',
          description: [
            '**50% OFF Uber Eats — Delivery Only**',
            '',
            '💰 **Minimum Order:** $30',
            '🚚 **Delivery Only**',
            '♾️ **Maximum:** No maximum',
            '💎 **VIP:** 50% OFF + separate merchant-funded reward up to $40 per eligible completed paid transaction',
            '🚀 **Boosters:** 60% OFF',
            '',
            '**Accepted Payments**',
            'Chime • Zelle • Crypto',
            '',
            'Open the Uber Eats ticket to place your order.',
          ].join('\\n'),
        }],
      });

      report.created.push('ℹ️・uber eats info');
    } else {
      if (uberInfo.parentId !== uberTicket.parentId && uberTicket.parentId) {
        await uberInfo.setParent(uberTicket.parentId, {
          lockPermissions: false,
          reason: 'GleeMart Uber Eats info channel placement',
        });
      }
      const infoMessages = await uberInfo.messages.fetch({ limit: 50 });
      const existingInfo = infoMessages.find((message) =>
        message.author?.id === client.user.id && message.embeds?.[0]?.title === '🍔 Uber Eats'
      );
      const updatedInfoPayload = {
        embeds: [{
          color: 0x00D084,
          title: '🍔 Uber Eats',
          description: [
            '**50% OFF Uber Eats — Delivery Only**',
            '',
            '💰 **Minimum Order:** $30',
            '🚚 **Delivery Only**',
            '♾️ **Maximum:** No maximum',
            '💎 **VIP:** 50% OFF + separate merchant-funded reward up to $40 per eligible completed paid transaction',
            '🚀 **Boosters:** 60% OFF',
            '',
            '**Accepted Payments**',
            'Chime • Zelle • Crypto',
            '',
            'Open the Uber Eats ticket to place your order.',
          ].join('\\n'),
        }],
      };
      if (existingInfo) await existingInfo.edit(updatedInfoPayload);
      else await uberInfo.send(updatedInfoPayload);
      report.reused.push('ℹ️・uber eats info (discount text refreshed)');
    }

    if (uberInfo.parentId === uberTicket.parentId) {
      await uberInfo.setPosition(uberTicket.position);
    }
  } else {
    report.skipped.push('ℹ️・uber eats info (existing Uber Eats ticket channel was not found)');
  }

  // Create/reuse the Uber Eats transcript channel inside the existing Uber Eats category.
  // This is separate from the existing global GleeMart transcript channel so Uber Eats
  // tickets can keep their transcripts inside the Uber Eats category.
  const uberCategory = guild.channels.cache.find((ch) =>
    ch.type === ChannelType.GuildCategory && compact(ch.name) === compact('🍔 UBER EATS')
  );

  if (uberCategory) {
    let uberTranscripts = guild.channels.cache.find((ch) =>
      ch.type === ChannelType.GuildText && compact(ch.name) === compact('📜・uber eats transcripts')
    );

    if (!uberTranscripts) {
      uberTranscripts = await guild.channels.create({
        name: '📜・uber eats transcripts',
        type: ChannelType.GuildText,
        parent: uberCategory.id,
        permissionOverwrites: staffOverwrites,
        reason: 'GleeMart Uber Eats transcript channel',
      });

      report.created.push('📜・uber eats transcripts');
    } else {
      if (uberTranscripts.parentId !== uberCategory.id) {
        await uberTranscripts.setParent(uberCategory.id, {
          lockPermissions: false,
          reason: 'GleeMart Uber Eats transcript channel placement',
        });
      }
      await uberTranscripts.permissionOverwrites.set(staffOverwrites);
      report.reused.push('📜・uber eats transcripts');
    }
  } else {
    report.skipped.push('📜・uber eats transcripts (Uber Eats category was not found)');
  }

  // Restrict the existing Uber Eats group-links channel by Staff role hierarchy.
  // Staff can view/read only; every non-managed role above Staff can also send messages.
  // Roles below Staff (including @everyone/Custy) cannot see the channel.
  const uberEatsGroupLink = guild.channels.cache.find((ch) => {
    const name = norm(ch.name);
    return ch.type === ChannelType.GuildText
      && name.includes('uber')
      && name.includes('eats')
      && name.includes('group')
      && !name.includes('log');
  });

  if (uberEatsGroupLink) {
    const higherRoles = guild.roles.cache.filter((role) =>
      !role.managed
      && role.id !== guild.id
      && role.position > resolvedStaffRole.position
    );

    await uberEatsGroupLink.permissionOverwrites.edit(everyone, {
      ViewChannel: false,
      SendMessages: false,
      ReadMessageHistory: false,
    });

    await uberEatsGroupLink.permissionOverwrites.edit(client.user.id, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      ManageChannels: true,
    });

    await uberEatsGroupLink.permissionOverwrites.edit(resolvedStaffRole, {
      ViewChannel: true,
      SendMessages: false,
      ReadMessageHistory: true,
      SendMessagesInThreads: false,
      CreatePublicThreads: false,
      CreatePrivateThreads: false,
    });

    for (const role of higherRoles.values()) {
      await uberEatsGroupLink.permissionOverwrites.edit(role, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        SendMessagesInThreads: true,
        CreatePublicThreads: true,
        CreatePrivateThreads: true,
      });
    }

    report.reused.push(uberEatsGroupLink.name + ' (Staff hierarchy permissions)');
  } else {
    report.skipped.push('Uber Eats group-links permissions (existing group-links channel was not found)');
  }

  const vip = await guild.roles.fetch(VIP_ROLE_ID).catch(() => null);
  const boosters = await guild.roles.fetch(BOOSTER_ROLE_ID).catch(() => null);
  if (!vip || !boosters) throw new Error('Configured VIP or Booster role is missing. Check role IDs before setup.');

  await updateState(client, guild.id, (s) => {
    Object.assign(s.channels, found);
    s.roles = {
      vip: vip.id,
      boosters: boosters.id,
      custy: custyRole.id,
      staff: resolvedStaffRole.id,
    };
    s.staffRoleId = resolvedStaffRole.id;
  });

  return report;
}


/**
 * Refresh only the existing Uber Eats informational embed.
 * Unlike setupLayout, this never changes channel permissions, parents or tickets.
 */
export async function refreshUberEatsInfo(client, guild) {
  await guild.channels.fetch();
  const channel = guild.channels.cache.find((ch) =>
    ch.type === ChannelType.GuildText && compact(ch.name) === compact('uber eats info')
  );
  if (!channel?.isTextBased()) return { status: 'missing' };
  const payload = {
    embeds: [{
      color: 0x00D084,
      title: '🍔 Uber Eats',
      description: [
        '**50% OFF Uber Eats — Delivery Only**',
        '',
        '💰 **Minimum Order:** $30',
        '🚚 **Delivery Only**',
        '♾️ **Maximum:** No maximum',
        '💎 **VIP:** 50% OFF + separate authorized merchant-funded reward up to $40 per eligible completed paid transaction',
        '🚀 **Boosters:** 60% OFF',
        '',
        '**Accepted Payments**',
        'Chime • Zelle • Crypto',
        '',
        'Open the Uber Eats ticket to place your order.',
      ].join('\n'),
    }],
  };
  const recent = await channel.messages.fetch({ limit: 50 });
  const existing = recent.find((message) =>
    message.author?.id === client.user.id && message.embeds?.[0]?.title === '🍔 Uber Eats'
  );
  if (existing) await existing.edit(payload);
  else await channel.send(payload);
  return { status: existing ? 'updated' : 'posted', channelId: channel.id };
}
