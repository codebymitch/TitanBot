import test from 'node:test';
import assert from 'node:assert/strict';
import { Collection, Events } from 'discord.js';
import { PGlite } from '@electric-sql/pglite';
import { installVouches } from '../src/vouches.js';

test('private review, staff authorization, replay and daily credit', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  db.connect = async () => ({ query: db.query.bind(db), release() {} });
  const guildId = '1281775484102774879',
    channelId = '1576785000966258728';
  const events = {},
    alerts = [],
    reviews = [],
    posts = [],
    dms = [];
  const photo = {
    url: 'https://example.org/test.png',
    name: 'vouch.png',
    contentType: 'image/png',
  };
  const attachments = new Collection([['1', photo]]);
  const user = {
    id: '123',
    displayAvatarURL: () => photo.url,
    send: async (p) => dms.push(p),
  };
  const log = {
    id: '222',
    send: async (p) => {
      if (p.content) return alerts.push(p.content);
      const review = {
        id: String(reviews.length + 1),
        attachments,
        embeds: [{ toJSON: () => p.embeds[0] }],
        fetch: async () => review,
        edit: async (options) => Object.assign(review, options),
      };
      reviews.push(review);
      return review;
    },
  };
  const roles = new Collection([['staff', { id: 'staff' }]]);
  const guild = {
    name: 'GleeMart',
    roles: { fetch: async () => roles },
    channels: {
      fetch: async () => new Collection(),
      create: async (p) => {
        assert.ok(
          p.permissionOverwrites.find((o) => o.id === guildId).deny.length,
        );
        return log;
      },
    },
  };
  const client = {
    buttons: new Map(),
    user: { id: 'bot' },
    guilds: { cache: new Map([[guildId, guild]]) },
    on: (k, v) => (events[k] = v),
    users: { fetch: async () => user },
    channels: {
      fetch: async () => ({
        send: async (p) => {
          posts.push(p);
          return { id: '999' };
        },
      }),
    },
  };
  client.once = client.on;
  await installVouches(client, db, 'staff');
  await events[Events.ClientReady]();
  let deleted = 0;
  const submit = (id) =>
    events[Events.MessageCreate]({
      guildId,
      channelId,
      id,
      guild,
      author: user,
      attachments,
      delete: async () => deleted++,
    });
  const decide = (message, action = 'Accept', access = true) =>
    client.buttons.get('photoVouch').execute({
      guildId,
      channelId: log.id,
      message,
      isButton: () => true,
      customId: 'photoVouch:' + action,
      user: { id: '88' },
      memberPermissions: { has: () => false },
      member: { roles: { cache: access ? roles : new Collection() } },
      reply: async () => {},
      deferReply: async () => {},
      editReply: async () => {},
    });
  await submit('10');
  await submit('10');
  assert.equal(deleted, 1);
  assert.match(dms[0].embeds[0].title, /Submitted/);
  await decide(reviews[0], 'Accept', false);
  assert.equal(posts.length, 0);
  await decide(reviews[0]);
  await decide(reviews[0]);
  assert.equal(posts.length, 1);
  assert.equal(dms.at(-1).embeds[0].title, '✅ Vouch Approved');
  assert.ok(
    dms
      .at(-1)
      .embeds[0].description.includes(
        '4 more credited vouches unlock **$10 Uber Eats Direct credit**',
      ),
  );
  await submit('11');
  await decide(reviews[1], 'Decline');
  assert.equal(posts.length, 1);
  assert.match(dms.at(-1).embeds[0].title, /Declined/);
  await submit('12');
  await decide(reviews[2]);
  assert.match(posts[1].embeds[0].description, /1\/5/);
  await db.query(
    "UPDATE reviewed_vouches SET credited_at=credited_at-interval '25 hours'",
  );
  await submit('13');
  await decide(reviews[3]);
  assert.match(posts[2].embeds[0].description, /2\/5/);
  for (let n = 3; n <= 6; n++) {
    await db.query(
      "UPDATE reviewed_vouches SET credited_at=credited_at-interval '25 hours'",
    );
    await submit(String(n + 11));
    await decide(reviews.at(-1));
    assert.ok(
      dms
        .at(-1)
        .embeds[0].description.includes('**' + (n === 6 ? 1 : n) + '/5**'),
    );
    assert.equal(alerts.length, n >= 5 ? 1 : 0);
    if (n === 5) {
      assert.ok(alerts[0].includes('<@123>'));
      await decide(reviews.at(-1));
      await submit('20');
      await decide(reviews.at(-1));
      assert.equal(alerts.length, 1);
    }
  }
});
