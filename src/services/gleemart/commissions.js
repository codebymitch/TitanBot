import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits as P,
  escapeMarkdown,
} from 'discord.js';
import { authorize, balance, locked, mutate, LedgerError, requireThat } from './commissionLedger.js';

const logName = '💰・commission-logs';
const usd = (n) => '$' + (Number(n) / 100).toFixed(2);
const stamp = (date) => '<t:' + Math.floor(new Date(date).getTime() / 1000) + ':f>';
const service = (row) => (row.service === 'uber' ? 'Uber Eats' : 'Lyft');
const paid = (r) =>
  r.paid_at
    ? 'Paid • confirmed by <@' + r.paid_by + '> ' + stamp(r.paid_at)
    : r.due
      ? 'Outstanding'
      : 'Cleared by correction';
const hasRole = (member, role) => Boolean(role && member?.roles?.cache?.has(role));

async function settings(db, guild) {
  return (await db.query('SELECT channel,staff_role FROM gm_commission_settings WHERE guild=$1', [guild]))
    .rows[0];
}

async function setup(db, guild, role) {
  requireThat(
    role && role !== guild.id && guild.roles.cache.has(role),
    'Configure a dedicated ticket staff role first.',
  );
  const channels = await guild.channels.fetch();
  const category =
    channels.find((c) => c?.type === ChannelType.GuildCategory && c.name.trim().toLowerCase() === 'staff') ||
    channels.find((c) => c?.type === ChannelType.GuildCategory && c.name.trim().toLowerCase() === '🔒 staff');
  requireThat(category, 'Run /staffrules setup first to create Staff.');
  const permissionOverwrites = [
    { id: guild.id, deny: [P.ViewChannel] },
    { id: role, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] },
    { id: guild.members.me.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.EmbedLinks] },
  ];
  const saved = (await settings(db, guild.id))?.channel;
  let channel =
    channels.get(saved) ||
    channels.find(
      (c) => c?.parentId === category.id && c.name === logName && c.type === ChannelType.GuildText,
    );
  const options = { name: logName, parent: category.id, permissionOverwrites };
  if (channel) channel = await channel.edit(options);
  else channel = await guild.channels.create({ ...options, type: ChannelType.GuildText });
  await db.query(
    `INSERT INTO gm_commission_settings(guild,channel,staff_role) VALUES ($1,$2,$3)
    ON CONFLICT (guild) DO UPDATE SET channel=EXCLUDED.channel,staff_role=EXCLUDED.staff_role`,
    [guild.id, channel.id, role],
  );
  await db.query(
    `UPDATE gm_commissions SET channel=$2,message=NULL,dirty=true
    WHERE guild=$1 AND channel<>$2 AND paid_at IS NULL AND due>0`,
    [guild.id, channel.id],
  );
  return channel.id;
}

export function notification(r, total, owner) {
  const closed = !!r.paid_at || !r.due;
  const content = [
    `<@${owner}> • <@${r.staff}> • **${service(r)}** • \`${r.reference}\``,
    `Original ${usd(r.original)} • Customer ${usd(r.customer)} • ${stamp(r.recorded_at)}`,
    `**${paid(r)}** • Fee ${usd(r.due)}` + (r.fee !== r.due ? ' (original fee ' + usd(r.fee) + ')' : ''),
    `Outstanding balance at update **${usd(total)}**`,
  ].join('\n');
  const button = new ButtonBuilder()
    .setStyle(ButtonStyle.Success)
    .setLabel('Commission Fee Confirmed')
    .setCustomId('gmcommission:' + r.id + ':' + r.due)
    .setDisabled(closed);
  return {
    content,
    allowedMentions: { parse: [], users: [...new Set([owner, r.staff])] },
    components: [new ActionRowBuilder().addComponents(button)],
  };
}

// Commit accounting first. A failed Discord call leaves dirty=true for setup to retry.
export async function publish(pool, guild, id) {
  return locked(pool, guild.id, async (db) => {
    const r = (await db.query('SELECT * FROM gm_commissions WHERE guild=$1 AND id=$2', [guild.id, id]))
      .rows[0];
    if (!r.dirty) return;
    const channel = await guild.channels.fetch(r.channel);
    const payload = notification(r, await balance(db, guild.id, r.staff), guild.ownerId);
    let message;
    if (r.message) {
      try {
        message = await channel.messages.edit(r.message, payload);
      } catch (e) {
        if (e.code !== 10008) throw e;
      }
    }
    if (!message) message = await channel.send({ ...payload, nonce: 'gm' + r.id, enforceNonce: true });
    await db.query('UPDATE gm_commissions SET message=$2,dirty=false WHERE id=$1', [r.id, message.id]);
  });
}

export async function report(db, guild, action, staff, page) {
  if (action === 'balance' || action === 'staff')
    return `<@${staff}> owes **${usd(await balance(db, guild, staff))}**.`;
  if (action === 'summary') {
    const r = (
      await db.query(
        `SELECT sum(due) FILTER(WHERE paid_at IS NULL) outstanding,
      sum(due) FILTER(WHERE paid_at IS NOT NULL) collected FROM gm_commissions WHERE guild=$1`,
        [guild],
      )
    ).rows[0];
    return 'Outstanding **' + usd(r.outstanding) + '** • Collected **' + usd(r.collected) + '**';
  }
  const offset = (page - 1) * 5;
  let lines;
  if (action === 'leaderboard') {
    const { rows } = await db.query(
      `SELECT staff,sum(due) total FROM gm_commissions WHERE guild=$1 AND paid_at IS NULL AND due>0
      GROUP BY staff ORDER BY total DESC,staff LIMIT 6 OFFSET $2`,
      [guild, offset],
    );
    lines = rows.map((r) => `<@${r.staff}> • ${usd(r.total)}`);
  } else {
    const { rows } = await db.query(
      `SELECT * FROM (
      SELECT c.*, recorded_at AS event, NULL::integer delta, NULL::text reason, recorded_by actor FROM gm_commissions c
      UNION ALL SELECT c.*,a.created,a.delta,a.reason,a.actor FROM gm_commissions c JOIN gm_commission_adjustments a ON c.id=a.entry
    ) h WHERE guild=$1 AND ($2::text IS NULL OR staff=$2) ORDER BY event DESC,id DESC LIMIT 6 OFFSET $3`,
      [guild, staff, offset],
    );
    lines = rows.map((r) => {
      const title = `\`${r.reference}\` <@${r.staff}> • ${stamp(r.event)} • by <@${r.actor}>`;
      if (r.delta !== null)
        return title + '\nAdjustment ' + usd(r.delta) + ' • ' + escapeMarkdown(r.reason.replace(/\s+/g, ' '));
      return (
        title +
        `\n${service(r)} • Original ${usd(r.original)} • Customer ${usd(r.customer)} • Fee ${usd(r.fee)} → ${usd(r.due)} • ${paid(r)}`
      );
    });
  }
  return (
    'Page ' +
    page +
    '\n' +
    (lines.slice(0, 5).join('\n') || 'No entries.') +
    (lines.length > 5 ? '\nMore on page ' + (page + 1) : '')
  );
}

export async function handle(i, pool, config, button) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const reply = (content) => i.editReply({ content, allowedMentions: { parse: [] } });
  let saved;
  try {
    requireThat(i.guild, 'Use this in the server.');
    const guild = i.guild,
      actor = i.user.id,
      owner = actor === guild.ownerId;
    const existing = await settings(pool, guild.id);
    const role =
      (!button && i.options.getSubcommand() === 'setup' && i.options.getRole('role')?.id) ||
      existing?.staff_role ||
      config?.ticketStaffRoleId;
    const isStaff = role !== guild.id && hasRole(i.member, role);
    const action = button ? 'settle' : i.options.getSubcommand();
    const target = button ? null : i.options.getUser('staff');
    const staff = target?.id || actor;
    authorize(action, owner, isStaff, staff === actor);
    if (action === 'setup') {
      const channel = await locked(pool, guild.id, (db) => setup(db, guild, role));
      const pending = await pool.query(
        'SELECT id FROM gm_commissions WHERE guild=$1 AND dirty ORDER BY id LIMIT 21',
        [guild.id],
      );
      for (const row of pending.rows.slice(0, 20)) await publish(pool, guild, row.id);
      return reply(
        'Commission logs ready in <#' +
          channel +
          '>.' +
          (pending.rows.length > 20 ? ' Run setup again for remaining logs.' : ''),
      );
    }
    if (!['record', 'adjust', 'settle'].includes(action)) {
      const filter = action === 'history' && owner && !target ? null : staff;
      return reply(await report(pool, guild.id, action, filter, i.options.getInteger('page') || 1));
    }
    if (action === 'record' && staff !== actor) {
      const member = await guild.members.fetch(staff);
      requireThat(
        !member.user.bot && role !== guild.id && hasRole(member, role),
        'Select a member with the ticket staff role.',
      );
    }
    const values = button
      ? { id: button[0], expected: button[1], message: i.message.id }
      : Object.fromEntries(
          ['reference', 'service', 'original', 'customer', 'delta', 'reason'].map((k) => [
            k,
            i.options.getString(k),
          ]),
        );
    saved = await locked(pool, guild.id, async (db) => {
      const { channel, staff_role } = (await settings(db, guild.id)) || {};
      requireThat(
        !channel || staff_role === role || button,
        'Staff settings changed. Run the command again.',
      );
      requireThat(
        channel && (!button || i.channelId === channel),
        'Check the log channel or run /commission setup.',
      );
      const row = await mutate(db, {
        ...values,
        guild: guild.id,
        actor,
        owner,
        isStaff,
        action,
        staff,
        channel,
        request: i.id,
      });
      return { row, total: await balance(db, guild.id, row.staff) };
    });
    await publish(pool, guild, saved.row.id);
  } catch (e) {
    if (e instanceof LedgerError) return reply(e.message);
    console.error('Commission operation failed', e.code || e.name);
    return reply(
      saved
        ? 'Entry saved. Discord update pending. Run /commission setup to retry.'
        : 'Could not complete operation. Check history and log channel permissions before retrying.',
    );
  }
  return reply(`${paid(saved.row)} • ${saved.row.reference} • Remaining balance ${usd(saved.total)}`);
}

// Called only after the authorized staff modal persists a paid placement.
// Commission failures must never send a completed order back through placement.
export async function recordPlacedUber(i, pool, flow) {
  const ref = 'UE-' + i.channelId;
  let saved;
  try {
    const { guild, user } = i;
    requireThat(
      flow.stage === 'order_placed' &&
        flow.paymentConfirmedAt &&
        flow.orderPlacedAt &&
        flow.orderPlacedBy === user.id,
      'No verified paid placement.',
    );
    saved = await locked(pool, guild.id, async (db) => {
      const config = await settings(db, guild.id);
      requireThat(config, 'Owner must run /commission setup.');
      const owner = guild.ownerId === user.id;
      const staff = hasRole(i.member, config.staff_role);
      requireThat(owner || staff, 'Check the commission staff role.');
      const prior = await db.query('SELECT * FROM gm_commissions WHERE guild=$1 AND reference=$2', [
        guild.id,
        ref,
      ]);
      if (prior.rows.length) {
        const row = prior.rows[0];
        requireThat(
          row.service === 'uber' && row.staff === user.id,
          'Reference already assigned. Check history.',
        );
        return row;
      }
      return mutate(db, {
        guild: guild.id,
        channel: config.channel,
        actor: user.id,
        staff: user.id,
        owner,
        isStaff: staff,
        action: 'record',
        service: 'uber',
        reference: ref,
        original: String(flow.finalTotal),
        customer: String(flow.customerTotal),
      });
    });
    await publish(pool, guild, saved.id);
    return 'Commission logged • ' + ref + ' • ' + usd(saved.due);
  } catch (err) {
    if (saved) {
      console.warn('Uber commission notification pending', ref, err.code || err.name);
      return 'Commission saved. Owner can retry delivery with /commission setup.';
    }
    const detail =
      err instanceof LedgerError ? err.message : 'Check /commission history before recording manually.';
    console.warn('Uber commission needs review', ref, detail);
    return 'Commission needs review • ' + ref + ' • ' + detail;
  }
}
