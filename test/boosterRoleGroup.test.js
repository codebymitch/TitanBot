// /boosterrole must be absorbed into a group command exposing a single
// "message" subcommand, i.e. the user-facing command becomes "/boosterrole message".

import test from 'node:test';
import assert from 'node:assert/strict';

import { buildCommandGroups } from '../src/handlers/loaders/commandGroupLoader.js';
import boosterrole from '../src/commands/Tools/boosterrole.js';

test('/boosterrole is grouped with a "message" subcommand', () => {
  const commands = new Map();
  commands.set('boosterrole', { ...boosterrole, category: 'Tools' });
  buildCommandGroups({ commands });

  const parent = commands.get('boosterrole');
  assert.ok(parent?.__isCommandGroup, 'expected a group parent at "boosterrole"');

  const json = parent.data.toJSON();
  assert.equal(json.name, 'boosterrole');
  assert.deepEqual(json.options.map((opt) => opt.name), ['message']);
  assert.equal(json.options[0].type, 1); // SUBCOMMAND
});
