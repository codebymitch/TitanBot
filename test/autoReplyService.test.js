import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addRule,
  buildResponsePayload,
  clearAutoReplyCooldowns,
  clearRules,
  editRule,
  getRules,
  handleAutoReply,
  normalizeRule,
  removeRule,
  ruleMatchesMessage,
  setRuleEnabled,
} from '../src/services/autoReplyService.js';

const GUILD_ID = '123456789012345678';
const CHANNEL_ID = '234567890123456789';
const USER_ID = '345678901234567890';

function createClient() {
  const values = new Map();
  return {
    values,
    db: {
      async get(key, fallback = null) {
        return values.has(key) ? structuredClone(values.get(key)) : fallback;
      },
      async set(key, value) {
        values.set(key, structuredClone(value));
        return true;
      },
    },
  };
}

function createMessage({ content = '', authorId = USER_ID } = {}) {
  const sent = [];
  const message = {
    guild: { id: GUILD_ID, name: 'Example Server' },
    channel: {
      id: CHANNEL_ID,
      name: 'general',
      async send(payload) {
        sent.push(payload);
        return payload;
      },
    },
    author: {
      id: authorId,
      username: 'ExampleUser',
      displayName: 'Example User',
      bot: false,
    },
    content,
  };
  return { message, sent };
}

test('legacy rules normalize and retain catch-all behavior', () => {
  const rule = normalizeRule({
    id: '1',
    channelId: CHANNEL_ID,
    trigger: null,
    reply: 'Legacy reply',
  });

  assert.equal(rule.responseType, 'text');
  assert.equal(rule.matchMode, 'contains');
  assert.equal(rule.trigger, null);
  assert.equal(ruleMatchesMessage(rule, { channel: { id: CHANNEL_ID }, content: 'anything' }), true);
});

test('addRule persists validated rules and rejects duplicate triggers', async () => {
  const client = createClient();
  const input = {
    channelId: CHANNEL_ID,
    trigger: 'help',
    matchMode: 'contains',
    responseType: 'text',
    reply: 'Halo {username}',
  };

  const created = await addRule(client, GUILD_ID, input);
  const duplicate = await addRule(client, GUILD_ID, input);

  assert.equal(created.created, true);
  assert.equal(duplicate.created, false);
  assert.equal(created.rule.id, '1');
  assert.equal((await getRules(client, GUILD_ID)).length, 1);
});

test('addRule rejects blank triggers, missing text and invalid embed colors', async () => {
  const client = createClient();

  await assert.rejects(
    addRule(client, GUILD_ID, {
      channelId: CHANNEL_ID,
      trigger: '  ',
      responseType: 'text',
      reply: 'Hello',
    }),
    /Trigger wajib diisi/,
  );
  await assert.rejects(
    addRule(client, GUILD_ID, {
      channelId: CHANNEL_ID,
      trigger: 'help',
      responseType: 'text',
    }),
    /Isi balasan teks wajib diisi/,
  );
  await assert.rejects(
    addRule(client, GUILD_ID, {
      channelId: CHANNEL_ID,
      trigger: 'help',
      responseType: 'embed',
      embed: { title: 'Help', color: 'blue' },
    }),
    /Warna embed harus berformat hex/,
  );
});

test('exact and contains matching are case-insensitive and channel-scoped', () => {
  const base = {
    enabled: true,
    channelId: CHANNEL_ID,
    trigger: 'Help',
    matchMode: 'contains',
  };

  assert.equal(ruleMatchesMessage(base, {
    channel: { id: CHANNEL_ID },
    content: 'I need HELP please',
  }), true);
  assert.equal(ruleMatchesMessage({ ...base, matchMode: 'exact' }, {
    channel: { id: CHANNEL_ID },
    content: ' help ',
  }), true);
  assert.equal(ruleMatchesMessage({ ...base, matchMode: 'exact' }, {
    channel: { id: CHANNEL_ID },
    content: 'please help',
  }), false);
  assert.equal(ruleMatchesMessage(base, {
    channel: { id: '999999999999999999' },
    content: 'help',
  }), false);
});

test('edit, toggle, remove and clear manage rules', async () => {
  const client = createClient();
  const { rule } = await addRule(client, GUILD_ID, {
    channelId: CHANNEL_ID,
    trigger: 'help',
    responseType: 'text',
    reply: 'Old response',
  });

  const edited = await editRule(client, GUILD_ID, rule.id, {
    trigger: 'support',
    reply: 'New response',
    cooldownSeconds: 15,
  });
  assert.equal(edited.trigger, 'support');
  assert.equal(edited.reply, 'New response');
  assert.equal(edited.cooldownSeconds, 15);

  const disabled = await setRuleEnabled(client, GUILD_ID, rule.id, false);
  assert.equal(disabled.enabled, false);
  assert.equal(await removeRule(client, GUILD_ID, rule.id), true);
  assert.equal(await removeRule(client, GUILD_ID, rule.id), false);

  await addRule(client, GUILD_ID, {
    channelId: CHANNEL_ID,
    trigger: 'faq',
    responseType: 'text',
    reply: 'See FAQ',
  });
  assert.equal(await clearRules(client, GUILD_ID), 1);
  assert.equal((await getRules(client, GUILD_ID)).length, 0);
});

test('text and embed payloads render placeholders without broad mentions', () => {
  const context = {
    author: { id: USER_ID, username: 'ExampleUser', displayName: 'Example User' },
    guild: { name: 'Example Server' },
    channel: { name: 'general' },
  };
  const textPayload = buildResponsePayload({
    responseType: 'text',
    reply: 'Hi {user} ({username}) in {server} #{channel}',
  }, context);

  assert.equal(
    textPayload.content,
    `Hi <@${USER_ID}> (Example User) in Example Server #general`,
  );
  assert.deepEqual(textPayload.allowedMentions, { parse: [], users: [USER_ID] });

  const embedPayload = buildResponsePayload({
    responseType: 'embed',
    embed: {
      title: 'Help for {username}',
      description: 'Welcome to {server}, {user}!',
      color: '#5865F2',
      footer: 'From {channel}',
      url: 'https://example.com/help',
      image: 'https://example.com/image.png',
      thumbnail: 'https://example.com/thumb.png',
    },
  }, context);
  const [embed] = embedPayload.embeds;

  assert.equal(embed.title, 'Help for Example User');
  assert.equal(embed.description, `Welcome to Example Server, <@${USER_ID}>!`);
  assert.equal(embed.color, 0x5865F2);
  assert.equal(embed.footer.text, 'From general');
  assert.deepEqual(embedPayload.allowedMentions, { parse: [], users: [USER_ID] });
});

test('a null trigger creates a catch-all rule that replies to every message', async () => {
  clearAutoReplyCooldowns();
  const client = createClient();
  const { created, rule } = await addRule(client, GUILD_ID, {
    channelId: CHANNEL_ID,
    trigger: null,
    responseType: 'text',
    reply: 'Balasan otomatis',
    cooldownSeconds: 0,
  });

  assert.equal(created, true);
  assert.equal(rule.trigger, null);

  const duplicate = await addRule(client, GUILD_ID, {
    channelId: CHANNEL_ID,
    trigger: null,
    responseType: 'text',
    reply: 'Balasan lain',
  });
  assert.equal(duplicate.created, false);

  const { message, sent } = createMessage({ content: 'pesan apa saja' });
  await handleAutoReply(message, client, 1000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].content, 'Balasan otomatis');
  clearAutoReplyCooldowns();
});

test('message handler sends only one match and enforces per-user cooldown', async () => {
  clearAutoReplyCooldowns();
  const client = createClient();
  await addRule(client, GUILD_ID, {
    channelId: CHANNEL_ID,
    trigger: 'help',
    matchMode: 'contains',
    responseType: 'text',
    reply: 'Help response',
    cooldownSeconds: 10,
  });
  await addRule(client, GUILD_ID, {
    channelId: CHANNEL_ID,
    trigger: 'help',
    matchMode: 'exact',
    responseType: 'text',
    reply: 'Exact response',
    cooldownSeconds: 10,
  });

  const first = createMessage({ content: 'help' });
  await handleAutoReply(first.message, client, 1000);
  assert.equal(first.sent.length, 1);
  assert.equal(first.sent[0].content, 'Exact response');

  const sameUser = createMessage({ content: 'help' });
  await handleAutoReply(sameUser.message, client, 2000);
  assert.equal(sameUser.sent.length, 0);

  const otherUser = createMessage({ content: 'help', authorId: '456789012345678901' });
  await handleAutoReply(otherUser.message, client, 2000);
  assert.equal(otherUser.sent.length, 1);

  const afterCooldown = createMessage({ content: 'help' });
  await handleAutoReply(afterCooldown.message, client, 12000);
  assert.equal(afterCooldown.sent.length, 1);
  clearAutoReplyCooldowns();
});
