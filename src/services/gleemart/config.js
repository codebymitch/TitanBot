// GleeMart non-Uber-Eats configuration. Nothing here touches the Uber Eats ticket system.
export const PRICING = Object.freeze({
  ubereats: Object.freeze({ label: 'Uber Eats', minimum: 30, maximum: null, discountPercent: 50 }),
  lyft: Object.freeze({ label: 'Lyft', minimum: 15, maximum: null, discountPercent: 50 }),
  vipDiscountPercent: 70,
  boosterDiscountPercent: 60,
  vipRewardMaxUsd: 40,
  vipPriceUsd: 20,
});

export const ROLES = Object.freeze({ vip: 'VIP', booster: 'Boosters', custy: 'Custy' });
export const PAYMENT_METHODS = ['Chime', 'Zelle', 'Crypto'];
export const LYFT_RIDE_TYPES = Object.freeze({
  regular: 'Regular',
  xl: 'XL',
  black: 'Black Truck (Luxury)',
});

export const STATUS = Object.freeze({
  open: { key: 'open', name: '🟢・OPEN' },
  slow: { key: 'slow', name: '🟡・SLOW QUEUE' },
  closed: { key: 'closed', name: '🔴・CLOSED' },
});

// type: text | voice. `id` is the key under which the channel id is stored in GleeMart state.
// The Uber Eats category and its channels are intentionally NOT part of this layout.
export const LAYOUT = Object.freeze([
  { category: '🛍️ GLEEMART', channels: [
    { id: 'welcome', name: '📌・welcome' },
    { id: 'announcements', name: '📢・announcements' },
    { id: 'status', name: STATUS.open.name, type: 'voice', legacyNames: ['🟢・service-status'] },
    { id: 'pricing', name: '💰・pricing' },
    { id: 'vip', name: '💎・vip' },
    { id: 'boosters', name: '🚀・boosters' },
    { id: 'reviews', name: '⭐・reviews' },
  ] },
  { category: '🚕 LYFT', channels: [
    { id: 'lyftInfo', name: '🚕・lyft-info' },
    { id: 'lyftTickets', name: '🎫・lyft-tickets' },
    { id: 'lyftLogs', name: '🚕・lyft-logs', staff: true },
  ] },
  { category: '🎫 ORDER SUPPORT', channels: [
    { id: 'openTicket', name: '🎟️・open-ticket' },
  ] },
  { category: '💬 COMMUNITY', channels: [
    { id: 'general', name: '💬・general' },
    { id: 'proof', name: '📸・proof' },
    { id: 'vouches', name: '⭐・vouches' },
  ] },
  { category: '🔒 STAFF', staffOnly: true, channels: [
    { id: 'staffChat', name: '📋・staff-chat', staff: true },
    { id: 'vipPayments', name: '💳・vip-payments', staff: true },
    { id: 'ticketLogs', name: '🎫・ticket-logs', staff: true },
    { id: 'transcripts', name: '📜・transcripts', staff: true },
  ] },
]);
