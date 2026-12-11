import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMilestoneAnnouncementDescription,
  buildMilestoneMentionPayload,
  formatMilestoneReference,
} from '../src/services/voiceMilestoneService.js';

test('voice milestone references use configured role mentions', () => {
  assert.equal(
    formatMilestoneReference({
      hours: 100,
      label: 'Manay Insider',
      roleId: '1574369585350578187',
    }, 'hours'),
    '<@&1574369585350578187>',
  );
  assert.equal(
    formatMilestoneReference({
      hours: 200,
      label: 'Inner Circle',
      roleId: '1574685725839065108',
    }),
    '<@&1574685725839065108>',
  );
});

test('voice milestone reference falls back to tier text without a configured role', () => {
  assert.equal(
    formatMilestoneReference({ hours: 200, label: 'Inner Circle' }),
    '200 jam - Inner Circle',
  );
});

test('voice milestone announcement content mentions only the user', () => {
  const payload = buildMilestoneMentionPayload('1532814715821097158');

  assert.equal(payload.content, '<@1532814715821097158>');
  assert.deepEqual(payload.allowedMentions, {
    parse: [],
    users: ['1532814715821097158'],
  });
});

test('voice milestone test previews do not ping anyone', () => {
  const payload = buildMilestoneMentionPayload(
    '1532814715821097158',
    { isTest: true },
  );

  assert.equal(payload.content, '🧪 Ini preview pengumuman pesan voice milestone');
  assert.deepEqual(payload.allowedMentions, {
    parse: [],
    users: [],
  });
});

test('voice milestone announcement formats role and statistics like the requested embed', () => {
  const description = buildMilestoneAnnouncementDescription({
    userId: '1446806353090969601',
    guildName: 'Manay Society',
    totalMs: (5 * 60 + 4) * 60 * 1000,
    rank: 2,
    milestone: { roleId: '1570884378954039406' },
    next: { roleId: '1570884552442904776' },
    tierNumber: 1,
  });

  assert.ok(description.includes(
    'selamat buat <@1446806353090969601> yang berhasil mencapai\n' +
    '**<@&1570884378954039406>** di **Manay Society**',
  ));
  assert.ok(description.includes(
    '<a:clock:1571422433427324938> **Total Voice:** **5 jam 4 menit**',
  ));
  assert.ok(description.includes(
    '<:trophy:1571992156976193536> **Global Rank:** **#2**',
  ));
  assert.ok(description.includes(
    '<:tier1:1578139903290642492> **Current Milestone:** <@&1570884378954039406>',
  ));
  assert.ok(description.includes(
    '<:dart:1571992186751287549> **Next Milestone:** <@&1570884552442904776>',
  ));
});
