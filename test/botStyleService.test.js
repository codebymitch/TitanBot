import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyDefaultBotStyle,
  applyDefaultBotStyleToGuild,
  DEFAULT_BOT_STYLE,
} from '../src/services/botStyleService.js';

test('default bot display style is Sakura Toon with the configured colors', () => {
  assert.equal(DEFAULT_BOT_STYLE.display_name_font_id, 3);
  assert.equal(DEFAULT_BOT_STYLE.display_name_effect_id, 4);
  assert.deepEqual(DEFAULT_BOT_STYLE.display_name_colors, [0xD8F4DC, 0xFFFFFF]);
});

test('default style is applied per guild and a failure does not stop other guilds', async () => {
  const requests = [];
  const client = {
    guilds: {
      cache: new Map([
        ['g1', { id: 'g1' }],
        ['g2', { id: 'g2' }],
      ]),
    },
    rest: {
      async patch(route, options) {
        requests.push({ route, body: options.body });
        if (route.includes('/g1/')) throw new Error('missing permission');
      },
    },
  };

  const result = await applyDefaultBotStyle(client);

  assert.deepEqual(result, { applied: 1, failed: 1 });
  assert.equal(requests.length, 2);
  assert.ok(requests.every(({ route }) => route.endsWith('/members/%40me')));
  assert.ok(requests.every(({ body }) => body.display_name_font_id === 3));
  assert.ok(requests.every(({ body }) => body.display_name_effect_id === 4));
  assert.ok(requests.every(({ body }) => body.display_name_colors.join(',') === '14218460,16777215'));
});

test('default style for a newly joined guild is applied once', async () => {
  let requests = 0;
  const client = {
    rest: {
      async patch() {
        requests += 1;
      },
    },
  };
  const guild = { id: 'new-guild' };

  assert.equal(await applyDefaultBotStyleToGuild(client, guild), true);
  assert.equal(await applyDefaultBotStyleToGuild(client, guild), true);
  assert.equal(requests, 1);
});
