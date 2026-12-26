import { getState, updateState } from './state.js';
const CHANNEL = '1577489822422016031';
const ROLE = '1576393151680225290';
const messages = {
  online: '🟢 **GleeMart is OPEN!** Tickets are open and orders are actively being processed. Open a ticket to get started!',
  idle: '🟡 **GleeMart is still OPEN — Slow Queue.** We are experiencing high order volume or slower processing. You can still open a ticket, but please allow extra time.',
  dnd: '🔴 **GleeMart is CLOSED.** Tickets are closed and orders are not running due to network or processing issues. Please wait for service to reopen.',
};
let busy = false;
export async function announceService(client, now = new Date()) {
  if (busy || !client.isReady()) return;
  busy = true;
  try {
    const channel = await client.channels.fetch(CHANNEL);
    if (!channel?.isTextBased() || !channel.guild) return;
    const guild = channel.guild;
    const state = await getState(client, guild.id);
    const status = client.user.presence?.status || 'online';
    const service = state.status;
    const mode = status === 'dnd' || service === 'closed' ? 'dnd' : status === 'idle' || service === 'slow' ? 'idle' : status === 'online' ? 'online' : null;
    if (!mode) return;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(now).map(p => [p.type,p.value]));
    const slot = [parts.year,parts.month,parts.day,parts.hour].join('-');
    const previous = state.serviceAnnouncement || {};
    const due = Number(parts.hour) % 6 === 0 && parts.minute === '00' && previous.slot !== slot;
    const changed = previous.mode !== mode;
    if (!(changed || (mode !== 'dnd' && due))) return;
    await channel.send({ content: '<@&' + ROLE + '>\n' + messages[mode], allowedMentions: { parse: [], roles: [ROLE] } });
    await updateState(client, guild.id, s => { s.serviceAnnouncement = { mode, slot: due ? slot : previous.slot || null }; });
  } finally { busy = false; }
}
