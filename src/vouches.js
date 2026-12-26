import { PermissionFlagsBits as P, ChannelType, Events } from 'discord.js';

const guildId = '1281775484102774879';
const channelId = '1576785000966258728';
const green = 0x57f287;
const notify = (user, title, description, color) =>
  user
    .send({
      embeds: [
        { title, description, color, timestamp: new Date().toISOString() },
      ],
    })
    .catch(() => console.warn('Vouch DM unavailable'));

export async function installVouches(
  client,
  db,
  staff = process.env.VOUCH_STAFF_ROLE_ID || process.env.STAFF_ROLE_ID,
) {
  await db.query(`CREATE TABLE IF NOT EXISTS reviewed_vouches (
    id text PRIMARY KEY, member_id text NOT NULL, review_id text UNIQUE,
    reviewer text, decision text, credited_at timestamptz, post_id text
  )`);
  let log;
  const canReview = (r) =>
    r.id !== guildId &&
    (staff
      ? r.id === staff
      : !r.managed && r.permissions.any([P.ManageGuild, P.ManageChannels]));
  async function setup() {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;
    const roles = await guild.roles.fetch();
    const reviewers = roles.filter(canReview);
    const access = [P.ViewChannel, P.ReadMessageHistory];
    const overwrites = [
      { id: guildId, deny: [P.ViewChannel] },
      {
        id: client.user.id,
        allow: [...access, P.SendMessages, P.AttachFiles, P.EmbedLinks],
      },
      ...reviewers.map((r) => ({ id: r.id, allow: access })),
    ];
    const topic = 'Private vouch reviews • ' + client.user.id;
    const existing = (await guild.channels.fetch()).find(
      (c) => c?.topic === topic,
    );
    if (existing) {
      await existing.permissionOverwrites.set(overwrites);
      log = existing;
    } else {
      log = await guild.channels.create({
        name: 'vouch-log',
        type: ChannelType.GuildText,
        topic,
        permissionOverwrites: overwrites,
      });
    }
  }
  const report = (e) =>
    console.error('Vouch workflow failed', e.code ?? e.name);
  client.once(Events.ClientReady, () => setup().catch(report));

  async function submit(m) {
    if (
      !log ||
      m.guildId !== guildId ||
      m.channelId !== channelId ||
      m.author.bot ||
      m.webhookId
    )
      return;
    const photo = m.attachments.find((a) =>
      /^image\/(png|jpeg|webp|gif)$/i.test(a.contentType),
    );
    if (!photo) return;
    const inserted = await db.query(
      'INSERT INTO reviewed_vouches(id,member_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',
      [m.id, m.author.id],
    );
    if (!inserted.rows.length) return;
    const name = 'vouch.' + photo.contentType.split('/')[1];
    let review;
    try {
      review = await log.send({
        files: [{ attachment: photo.url, name }],
        embeds: [
          {
            title: '⏳ Pending vouch',
            description: '<@' + m.author.id + '>',
            color: 0xfaa61a,
            image: { url: 'attachment://' + name },
            footer: { text: m.id },
          },
        ],
        allowedMentions: { parse: [] },
      });

      await db.query('UPDATE reviewed_vouches SET review_id=$1 WHERE id=$2', [
        review.id,
        m.id,
      ]);
      await review.edit({
        components: [
          {
            type: 1,
            components: ['Accept', 'Decline'].map((label, i) => ({
              type: 2,
              label,
              style: i ? 4 : 3,
              custom_id: 'photoVouch:' + label,
            })),
          },
        ],
      });
      await m.delete();
    } catch (e) {
      await db.query('DELETE FROM reviewed_vouches WHERE id=$1', [m.id]);
      if (review) await review.delete().catch(report);
      await notify(
        m.author,
        'Vouch submission failed',
        'Please contact staff. Your original may still be visible.',
        0xed4245,
      );
      throw e;
    }
    await notify(
      m.author,
      '⏳ Vouch Submitted',
      'Your vouch was sent to the ' +
        m.guild.name +
        ' team for review.\n\nWe’ll notify you once it has been approved or declined.',
      0xfaa61a,
    );
  }

  async function decide(i) {
    if (
      !i.isButton() ||
      !/^photoVouch:(Accept|Decline)$/.test(i.customId) ||
      !log ||
      i.channelId !== log.id ||
      i.guildId !== guildId
    )
      return;
    if (
      !i.memberPermissions.has(P.Administrator) &&
      !i.member.roles.cache.some(canReview)
    )
      return i.reply({ content: 'Staff only.', flags: 64 });
    await i.deferReply({ flags: 64 });
    const accept = i.customId === 'photoVouch:Accept';
    const decision = accept ? 'Approved' : 'Declined';
    const conn = await db.connect();
    let user, approval, milestone;
    try {
      await conn.query('BEGIN');
      const {
        rows: [row],
      } = await conn.query(
        'SELECT * FROM reviewed_vouches WHERE review_id=$1 FOR UPDATE',
        [i.message.id],
      );
      if (!row || row.decision) {
        await conn.query('ROLLBACK');
        return i.editReply('Already reviewed or unavailable.');
      }
      const id = row.member_id;
      user = await client.users.fetch(id);
      let post;
      if (accept) {
        await conn.query('SELECT pg_advisory_xact_lock($1::bigint)', [id]);
        const {
          rows: [stats],
        } = await conn.query(
          `SELECT count(credited_at)::int AS total,
          max(credited_at) + interval '24 hours' AS eligible FROM reviewed_vouches WHERE member_id=$1`,
          [id],
        );
        const now = Date.now();
        const credit = !stats.eligible || +new Date(stats.eligible) <= now;
        const next = credit ? now + 86400000 : +new Date(stats.eligible);
        if (credit)
          await conn.query(
            'UPDATE reviewed_vouches SET credited_at=$1 WHERE id=$2',
            [new Date(now), row.id],
          );
        const photo = (await i.message.fetch(true)).attachments.first();
        const target = await client.channels.fetch(channelId);
        const total = stats.total + Number(credit);
        const progress = ((total - 1) % 5) + 1;
        const remaining = 5 - progress;
        const reward = '5 credited vouches = $10 Uber Eats Direct credit.';
        const unlock = remaining
          ? remaining +
            (remaining === 1
              ? ' more credited vouch unlocks '
              : ' more credited vouches unlock ')
          : 'You unlocked ';
        approval = [
          'Your vouch was approved and posted publicly.',
          '',
          'Thank you for sharing your experience with Nibble!',
          '',
          'Vouch progress: **' + progress + '/5**',
          unlock + '**$10 Uber Eats Direct credit** in <#' + channelId + '>.',
          'Next credit counts <t:' + Math.floor(next / 1000) + ':R>.',
        ].join('\n');
        if (credit && progress === 5) {
          milestone =
            '🎁 **5/5 reached** — <@' +
            id +
            '> (ID ' +
            id +
            ') earned reward #' +
            total / 5 +
            '. Please add **$10 Uber Eats Direct credit** manually.';
        }
        post = await target.send({
          nonce: row.id,
          enforceNonce: true,
          allowedMentions: { parse: [] },
          files: [{ attachment: photo.url, name: photo.name }],
          embeds: [
            {
              title: '⭐ Verified Vouch',
              color: green,
              thumbnail: { url: user.displayAvatarURL() },
              description:
                '<@' +
                id +
                '>\n\nLeave a vouch in <#' +
                channelId +
                '>.\n**' +
                reward +
                '**\n──────────────\n🎁 **Progress: ' +
                progress +
                '/5 credited vouches**\n🕓 Next vouch can count <t:' +
                Math.floor(next / 1000) +
                ':R>.\n\nOnly one vouch counts toward rewards every 24 hours. Extra vouches still post.',
              image: { url: 'attachment://' + photo.name },
            },
          ],
        });
      }
      await conn.query(
        'UPDATE reviewed_vouches SET decision=$1, reviewer=$2, post_id=$3 WHERE id=$4',
        [decision, i.user.id, post?.id ?? null, row.id],
      );
      await conn.query('COMMIT');
    } catch (e) {
      await conn.query('ROLLBACK');
      report(e);
      return i.editReply(
        'Review failed. Check the public channel before retrying.',
      );
    } finally {
      conn.release();
    }
    await i.message
      .edit({
        content:
          decision +
          ' by <@' +
          i.user.id +
          '>' +
          (milestone ? '\n' + milestone : ''),
        allowedMentions: { parse: [] },
        embeds: [
          {
            ...i.message.embeds[0].toJSON(),
            title: 'Vouch ' + decision,
            color: accept ? green : 0xed4245,
          },
        ],
        components: [],
      })
      .catch(report);
    let reply = decision;
    if (milestone) {
      try {
        await log.send({ content: milestone, allowedMentions: { parse: [] } });
      } catch (error) {
        report(error);
        reply += '\nStaff alert failed. ' + milestone;
      }
    }
    await notify(
      user,
      accept ? '✅ Vouch Approved' : 'Vouch Declined',
      accept ? approval : 'Your vouch was declined. Contact staff for details.',
      accept ? green : 0xed4245,
    );
    await i.editReply(reply);
  }
  client.on(Events.MessageCreate, (m) => submit(m).catch(report));
  client.buttons.set('photoVouch', { execute: decide });
}
