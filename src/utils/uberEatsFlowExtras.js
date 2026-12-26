import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { buildUberEatsFlowEmbed } from './uberEatsFlow.js';

export function buildUberEatsPaymentConfirmationButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ubereats_payment_confirmed').setLabel('Staff: Payment Confirmed').setStyle(ButtonStyle.Success).setEmoji('💵'),
    ),
  ];
}

export function buildUberEatsHourWaitButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ubereats_wait').setLabel('Wait').setStyle(ButtonStyle.Primary).setEmoji('⏳'),
      new ButtonBuilder().setCustomId('ubereats_save_credit').setLabel('Save as Credit').setStyle(ButtonStyle.Secondary).setEmoji('💳'),
    ),
  ];
}

export function buildUberEatsOrderPlacedStaffButton() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ubereats_order_placed').setLabel('Staff: Order Placed').setStyle(ButtonStyle.Success).setEmoji('🛒'),
    ),
  ];
}

export function buildUberEatsOrderPlacedButtons(trackingUrl) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel('Track').setStyle(ButtonStyle.Link).setURL(trackingUrl).setEmoji('⚡️'),
      new ButtonBuilder().setCustomId('ubereats_review').setLabel('Leave Review').setStyle(ButtonStyle.Primary).setEmoji('⭐'),
    ),
  ];
}

export function buildUberEatsOrderPlacedEmbed(guild, customerTotal) {
  return buildUberEatsFlowEmbed(guild, '✅ Uber Eats Order Placed', [
    'Your Uber Eats order has been placed successfully.',
    '**Amount Paid:** $' + Number(customerTotal || 0).toFixed(2),
    '**Status:** Order placed — use **⚡️ Track** below to follow your order.',
    'Thank you for ordering with GleeMart. Please leave a review using the button below.',
  ].join('\n'));
}

export function buildUberEatsPlacingOrderEmbed(guild, customerTotal) {
  return buildUberEatsFlowEmbed(guild, '💵 Payment Confirmed · Placing Your Order', [
    '**Payment has been confirmed.**',
    'GleeMart staff is now placing your Uber Eats order.',
    '**Please wait while your order is being placed.**',
    '**Amount Paid:** $' + Number(customerTotal || 0).toFixed(2),
    'If the order wait reaches **1 hour**, you will receive options to continue waiting or save the paid amount as credit for a future order.',
  ].join('\n'));
}

const UBER_EATS_LOGO = 'https://www.google.com/s2/favicons?sz=256&domain=ubereats.com';
export function buildUberEatsProofEmbed(guild, flow, trackingUrl) {
  const total = Number(flow.finalTotal || 0);
  const paid = Number(flow.customerTotal || 0);
  const saved = Math.max(0, total - paid);
  const restaurant = String(flow.restaurantName || flow.restaurant || flow.deliveryDetails?.restaurantName || flow.details?.restaurantName || 'Uber Eats').slice(0, 200);
  const placed = Math.floor(Date.now() / 1000);
  const items = Array.isArray(flow.items) ? flow.items.map(item => typeof item === 'string' ? item : item?.name).filter(Boolean).join('\n').slice(0, 1024) : '';
  const embed = buildUberEatsFlowEmbed(guild, '✅ ' + restaurant, [
    '**Uber Eats · ' + (flow.fulfillment === 'pickup' ? 'Pickup' : 'Delivery') + '**',
    '',
    '🛒 **Order placed.** Saved $' + saved.toFixed(2) + ' on this order.',
    'Open a ticket to start your own order.',
  ].join('\n')).setAuthor({ name: 'GleeMart · Order Confirmed' })
    .addFields(
      { name: '🛒 Cart Total', value: '$' + total.toFixed(2) },
      { name: '💰 Customer Paid', value: '$' + paid.toFixed(2) },
      { name: '💸 Total Saved', value: '$' + saved.toFixed(2) },
      { name: '📦 Status', value: '✅ Placed' },
      { name: '🎟️ Discount', value: (total > 0 ? Math.round(saved / total * 100) : 0) + '% OFF' },
      { name: '🕒 Placed', value: '<t:' + placed + ':R>' },
      { name: '🍴 Items Ordered', value: items || 'Item details not available' },
    );
  embed.setThumbnail(UBER_EATS_LOGO);
  const check = guild?.emojis?.cache?.find(e => e.animated && e.available !== false && /^(green_?check|check_?green|animated_?check|checkmark|check|verified)$/i.test(e.name));
  if (check) embed.setDescription(embed.data.description.replace('🛒 **Order placed.**', '<a:' + check.name + ':' + check.id + '> **Order placed.**'));
  return embed;
}

export function buildUberEatsReviewEmbed(guild, review, userId) {
  return buildUberEatsFlowEmbed(guild, '⭐ New Uber Eats Review', [
    '**Customer:** <@' + userId + '>',
    'Review: ' + review.trim(),
  ].join('\n'));
}
