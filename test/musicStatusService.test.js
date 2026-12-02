import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildLiveStatusEmbed,
    buildStatusSnapshot,
} from '../src/services/musicStatusService.js';

const botIds = ['100000000000000001', '100000000000000002', '100000000000000003', '100000000000000004'];

function createMember(id, displayName, status, channel = null) {
    return {
        id,
        displayName,
        user: { username: displayName },
        presence: status ? { status, activities: [] } : null,
        voice: { channel },
    };
}

test('music status separates offline, available, and in-use bots', async () => {
    const members = new Map([
        [botIds[0], createMember(botIds[0], 'Manay Music (m1)', 'online')],
        [botIds[1], createMember(botIds[1], 'Manay Music (m2)', null)],
        [botIds[2], createMember(botIds[2], 'Manay Music (m3)', 'offline')],
        [botIds[3], createMember(botIds[3], 'Manay Music (m4)', 'idle', { id: '1570495902911701073', name: 'Music' })],
    ]);
    const guild = {
        members: {
            cache: members,
            fetch: async id => members.get(id),
        },
    };
    const config = {
        groups: [{
            id: 'manay-music',
            name: 'Manay Music',
            bots: botIds.map(id => ({ id })),
        }],
    };

    const snapshot = await buildStatusSnapshot(guild, config);
    const embed = buildLiveStatusEmbed(snapshot, 'Test Guild');

    assert.equal(snapshot.availableCount, 1);
    assert.equal(snapshot.offlineCount, 2);
    assert.equal(snapshot.inUseCount, 1);
    assert.match(embed.description, /<a:open:1573216908667523182> \*\*Manay Music \(m1\)\*\* · Tersedia/);
    assert.match(embed.description, /<a:loading1:1577755301631889540> \*\*Manay Music \(m2\)\*\* · Offline\n└ Bot sedang tertidur/);
    assert.match(embed.description, /<a:loading1:1577755301631889540> \*\*Manay Music \(m3\)\*\* · Offline\n└ Bot sedang tertidur/);
    assert.match(embed.description, /<a:close:1573216813238591518> \*\*Manay Music \(m4\)\*\* · digunakan\n└ <#1570495902911701073>/);
    assert.match(embed.description, /\*\*Offline\*\* · 2/);
    assert.match(embed.footer.text, /Total 4 bot musik/);
});
