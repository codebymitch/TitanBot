import test from 'node:test';
import assert from 'node:assert/strict';
import { Collection, MessageFlags } from 'discord.js';
import button from '../src/interactions/buttons/gleemart/showLand.js';
import modal from '../src/interactions/modals/gleemart/showLand.js';
import { eligible, showLandButton, landModal } from '../src/services/gleemart/showLand.js';

function fixture() {
  const sent = [];
  const state = {
    channels: { vouches: 'v' },
    lyftTickets: { ticket: { userId: 'customer', bookedAt: 'today', status: 'awaiting_vouch' } },
  };
  const db = new Map([['gleemart:g:state', state]]);
  const photo = {
    url: 'https://cdn.discordapp.com/attachments/1/2/private.jpg',
    size: 500,
    height: 50,
    width: 30,
    contentType: 'image/jpeg',
  };
  const channel = {
    id: 'v',
    isTextBased: () => true,
    send: async (p) => {
      sent.push(p);
      return { id: 'receipt' };
    },
  };
  const i = {
    guildId: 'g',
    guild: { id: 'g', channels: { fetch: async (id) => (id === 'v' ? channel : null) } },
    channelId: 'ticket',
    user: { id: 'customer' },
    fields: { getUploadedFiles: () => new Collection([['a', photo]]) },
    deferReply: async (p) => assert.equal(p.flags, MessageFlags.Ephemeral),
    editReply: (p) => p.content,
    showModal: (m) => m.toJSON(),
    reply: (p) => p.content,
  };
  return { i, client: { db }, photo, sent, state, channel };
}

test('registered photo button and one-file modal match both service routes', async () => {
  for (const service of ['uber', 'lyft']) {
    assert.equal(showLandButton(service).toJSON().custom_id, button.name + ':' + service);
    const form = landModal(service).toJSON();
    assert.equal(form.custom_id, modal.name + ':' + service);
    assert.equal(form.components[0].component.max_values, 1);
    assert.match(form.components[0].description, /publicly in vouches/);
  }
  const { i, client } = fixture();
  assert.equal((await button.execute(i, client, ['lyft'])).custom_id, 'land_photo:lyft');
});

test('ticket owner and correct arrival stage required on submission', async () => {
  const { i, client, sent, state } = fixture();
  const check = (stage) => async () => ({ userId: 'customer', uberEatsFlow: { stage } });
  assert.equal(await eligible(i, client, 'uber', check('placing_order')), false);
  state.lyftTickets.ticket.status = 'cancelled';
  assert.equal(await eligible(i, client, 'lyft'), false);
  i.user.id = 'other';
  assert.match(await modal.execute(i, client, ['uber'], check('order_placed')), /Only the customer/);
  assert.equal(sent.length, 0);
});

test('Lyft photo goes to vouches once and leaves the review flow untouched', async () => {
  const { i, client, sent, state } = fixture();
  const post = () => modal.execute(i, client, ['lyft']);
  const results = await Promise.all([post(), post()]);
  assert.match(results.join(' '), /already/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].files[0].name, 'arrival.jpg');
  assert.doesNotMatch(sent[0].content, /customer|ticket|private/);
  assert.equal(state.lyftTickets.ticket.status, 'awaiting_vouch');
});

test('Uber Eats rejects non-images, oversize and foreign sources and supports retry', async () => {
  const { i, client, sent, photo, state, channel } = fixture();
  const post = () =>
    modal.execute(i, client, ['uber'], async () => ({
      userId: 'customer',
      uberEatsFlow: { stage: 'order_placed' },
    }));
  const valid = { ...photo };
  for (const changes of [
    { size: 9000000 },
    { contentType: 'text/plain' },
    { url: 'https://example.org/photo.png' },
  ]) {
    Object.assign(photo, valid, changes);
    assert.match(await post(), /Choose one/);
  }
  Object.assign(photo, valid);
  state.channels.vouches = null;
  assert.match(await post(), /unavailable/);
  state.channels.vouches = 'v';
  const send = channel.send;
  channel.send = async () => {
    throw Error('offline');
  };
  assert.match(await post(), /Could not confirm/);
  channel.send = send;
  assert.match(await post(), /posted in <#v>/);
  assert.equal(sent.length, 1);
});
