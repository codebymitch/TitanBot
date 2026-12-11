// scheduledSay.js
//
// Menyimpan pesan /say yang dijadwalkan dan menyediakan cron checker untuk
// mengirimnya otomatis saat jadwal tiba.

import { logger } from '../utils/logger.js';
import { logEvent } from '../utils/moderation.js';

// Key = token, value = { token, channelId, payload, logReason, responseType,
// userId, guildId, sendAt }
export const scheduledSayStore = new Map();

// Nama bulan Bahasa Indonesia & Inggris.
const MONTH_NAMES = {
    januari: 0, january: 0, jan: 0,
    februari: 1, february: 1, feb: 1,
    maret: 2, march: 2, mar: 2,
    april: 3, apr: 3,
    mei: 4, may: 4,
    juni: 5, june: 5, jun: 5,
    juli: 6, july: 6, jul: 6,
    agustus: 7, august: 7, aug: 7,
    september: 8, sept: 8, sep: 8,
    oktober: 9, october: 9, oct: 9,
    november: 10, nov: 10,
    desember: 11, december: 11, dec: 11,
};

// Konversi "5.00 PM" / "5:00 PM" / "17:00" / "5pm" menjadi [jam, menit].
function parseTimePart(timeStr) {
    if (!timeStr) return null;
    let t = timeStr.trim().toLowerCase();

    // Cari AM/PM.
    let isPM = false;
    let isAM = false;
    if (/pm$/i.test(t)) { isPM = true; t = t.replace(/pm$/i, '').trim(); }
    else if (/am$/i.test(t)) { isAM = true; t = t.replace(/am$/i, '').trim(); }

    // Pisahkan jam dan menit (pakai . atau :).
    const m = t.match(/^(\d{1,2})(?:[.:](\d{1,2}))?$/);
    if (!m) return null;

    let hour = parseInt(m[1], 10);
    const minute = m[2] ? parseInt(m[2], 10) : 0;

    if (hour > 23 || minute > 59) return null;

    if (isPM && hour < 12) hour += 12;
    if (isAM && hour === 12) hour = 0;

    return [hour, minute];
}

// Cari nama bulan dalam string dan kembalikan [namaBulan, indexPosisi].
function findMonth(text) {
    for (const [name, idx] of Object.entries(MONTH_NAMES)) {
        const re = new RegExp(`\\b${name}\\b`, 'i');
        const match = text.match(re);
        if (match) return [idx, match.index, match[0].length];
    }
    return null;
}

// Cari angka (tanggal) dalam string.
function findDay(text) {
    const m = text.match(/\b([1-9]|[12]\d|3[01])\b/);
    return m ? parseInt(m[1], 10) : null;
}

// Cari tahun 4 digit.
function findYear(text) {
    const m = text.match(/\b(20\d{2})\b/);
    return m ? parseInt(m[1], 10) : null;
}

// Cari pola waktu dalam string (misal "5.00 PM", "17:00", "5pm").
// Hanya match bila ada pemisah menit (: atau .) ATAU keterangan am/pm,
// supaya angka tanggal (misal "8") tidak salah terdeteksi sebagai jam.
function findTime(text) {
    // Pola 1: jam + menit (opsional am/pm), misal "17:00", "5.00 PM"
    let m = text.match(/\b(\d{1,2})[.:](\d{1,2})\s*(am|pm)?\b/i);
    if (m) {
        const time = `${m[1]}.${m[2]}${m[3] || ''}`;
        const parsed = parseTimePart(time);
        if (parsed) return parsed;
    }
    // Pola 2: jam + am/pm tanpa menit, misal "5pm"
    m = text.match(/\b(\d{1,2})\s*(am|pm)\b/i);
    if (m) {
        const parsed = parseTimePart(`${m[1]}${m[2]}`);
        if (parsed) return parsed;
    }
    return null;
}

// Parse string datetime menjadi Date.
// Support: "2026-12-08 17:00", "8 desember 5.00 PM", "desember 8 jam 5 sore",
// "8 dec 5pm", "17:00" (hari ini/ besok bila sudah lewat), dll.
export function parseSchedule(input) {
    if (!input) return null;
    const text = String(input).trim();

    // 1. Coba ISO/format standar dulu.
    const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})[T ]?(\d{1,2})?:?(\d{2})?$/);
    if (isoMatch) {
        const [, year, month, day, hour = '0', minute = '0'] = isoMatch;
        const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
        if (!isNaN(date.getTime())) return date;
    }

    // 2. Cari komponen bulan, tanggal, tahun, waktu.
    const monthInfo = findMonth(text);
    const day = findDay(text);
    const year = findYear(text);
    const time = findTime(text);

    if (!monthInfo && !day && !time) return null;

    const now = new Date();
    let targetMonth = monthInfo ? monthInfo[0] : now.getMonth();
    let targetDay = day;
    let targetYear = year;

    // Kalau tidak ada tanggal tapi ada bulan, pakai 1.
    if (!targetDay) targetDay = 1;

    // Kalau tidak ada tahun, inferensi.
    if (!targetYear) {
        targetYear = now.getFullYear();
        // Kalau bulan+tanggal sudah lewat tahun ini, pakai tahun depan.
        const testDate = new Date(targetYear, targetMonth, targetDay);
        if (testDate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
            targetYear += 1;
        }
    }

    const hour = time ? time[0] : 0;
    const minute = time ? time[1] : 0;

    const date = new Date(targetYear, targetMonth, targetDay, hour, minute);

    // Kalau hanya ada waktu tanpa tanggal/bulan, pastikan di masa depan.
    if (!monthInfo && !day && time) {
        if (date <= now) date.setDate(date.getDate() + 1);
    } else if (date <= now) {
        // Kalau tanggalnya sudah lewat, geser ke hari berikutnya (untuk kasus
        // user lupa tanggal tapi waktu sudah lewat) — return null agar user
        // diberi pesan error.
        return null;
    }

    if (isNaN(date.getTime())) return null;
    return date;
}

// Format Date ke string Indonesia (misal "8 Desember 2026, 17.00 WIB").
export function formatSchedule(date) {
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
        'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const d = date.getDate();
    const mon = months[date.getMonth()];
    const y = date.getFullYear();
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return `${d} ${mon} ${y}, ${h}.${m} WIB`;
}

// Tambah pesan ke antrian jadwal.
export function scheduleSay(pending) {
    scheduledSayStore.set(pending.token, pending);
    logger.info(`Scheduled /say #${pending.token} for ${formatSchedule(new Date(pending.sendAt))}`);
}

// Hapus pesan jadwal (misal saat dibatalkan).
export function cancelScheduledSay(token) {
    scheduledSayStore.delete(token);
}

// Kirim semua pesan yang jadwalnya sudah tiba. Dipanggil oleh cron setiap menit.
export async function processDueScheduledSay(client) {
    const now = Date.now();
    const due = [];

    for (const [token, pending] of scheduledSayStore) {
        if (pending.sendAt <= now) {
            due.push(pending);
        }
    }

    for (const pending of due) {
        scheduledSayStore.delete(pending.token);
        try {
            const channel = await client.channels.fetch(pending.channelId).catch(() => null);
            if (!channel) {
                logger.warn(`Scheduled /say #${pending.token}: channel not found, skipping.`);
                continue;
            }

            const sentMessage = await channel.send(pending.payload);
            logger.info(`Scheduled /say #${pending.token} sent to ${channel.id}.`);

            const guild = client.guilds.cache.get(pending.guildId);
            await logEvent({
                client,
                guild,
                event: {
                    action: pending.responseType === 'embed' ? 'Bot Embed Sent (Scheduled)' : 'Bot Message Sent (Scheduled)',
                    target: `${channel} (${channel.id})`,
                    executor: `User ${pending.userId}`,
                    reason: (pending.logReason || '').slice(0, 200),
                    metadata: {
                        channelId: channel.id,
                        messageId: sentMessage.id,
                        moderatorId: pending.userId,
                        responseType: pending.responseType,
                        scheduled: true,
                        scheduledAt: pending.sendAt,
                    },
                },
            }).catch((err) => logger.warn(`Scheduled /say #${pending.token} log failed:`, err.message));
        } catch (error) {
            logger.error(`Scheduled /say #${pending.token} failed to send:`, error);
        }
    }

    return due.length;
}
