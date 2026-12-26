import { getGmChannel } from './common.js';
import { getState, updateState } from './state.js';

const ANNOUNCEMENT = `# 🛍️ WELCOME TO GLEEMART
### Your Service, Simplified.

Welcome to **GleeMart!** We appreciate you choosing us. Our goal is to provide customers with discounted access to select services through an organized ordering process, dedicated staff assistance, and convenient Discord ticket support.

Before placing an order, please read this announcement carefully. By purchasing through GleeMart, you acknowledge and agree to the policies, payment requirements, and service expectations outlined below.

---

## 🚗 OUR AVAILABLE SERVICES

GleeMart currently offers two services:

### 🍔 Uber Eats — 50% OFF
- Receive **50% off eligible Uber Eats orders**.
- $30 minimum order requirement.
- No maximum order amount.
- Delivery orders only.
- Orders are handled through our Uber Eats ticket and group-order process.
- Customers must follow the instructions provided in their ticket, including submitting the required checkout screenshot and order details.

### 🚘 Lyft — 50% OFF
- Receive **50% off eligible Lyft rides**.
- $15 minimum ride requirement.
- No maximum ride amount.
- Available ride types include Regular, XL, and Black Truck (Luxury).
- Customers must provide accurate pickup and drop-off information.
- A ride quote screenshot is required so staff can review the ride and confirm the applicable amount.

Please use the appropriate service ticket when requesting an order. Uber Eats and Lyft have separate ordering processes, so make sure you select the correct service.

---

## ⭐ VIP MEMBERSHIP

Want additional savings?

GleeMart offers a VIP membership for **$20 per month**.

VIP members receive:
- **50% OFF Uber Eats.**
- **50% OFF Lyft.**
- Access to VIP pricing for the duration of an active membership.
- A **separate merchant-funded reward worth up to $40** after each eligible completed paid transaction, subject to merchant authorization. Redemption is limited to once per qualifying transaction. This is not an automatic $40 cash payout or part of the original transaction.

VIP membership is valid for one month after payment is confirmed. Once the membership expires, the VIP role is removed. To renew, open a ticket and follow the renewal instructions provided by staff.

---

## 🚀 SERVER BOOSTER BENEFIT

We appreciate everyone who supports GleeMart by boosting the server.

Members with the **Boosters** role receive **60% OFF Uber Eats and Lyft** instead of the regular 50%. Discounts do not stack, and the minimum order requirements remain in effect.

---

## ⏳ ORDER COMPLETION TIMES

**Please read this section carefully before ordering.**

Order completion can take anywhere from **5 minutes to 1 hour**.

However, these are estimated time intervals, not guaranteed completion times. GleeMart does not control every factor that determines when a service request can be completed.

We cannot promise that an order will be completed immediately or within a specific number of minutes.

### What happens if your order takes longer than one hour?

If your order has not been completed after one hour, our system will automatically send you a message inside your ticket.

You will be asked whether you would prefer to:

1. **Save your order for another time** — pause the request and arrange to continue it later.
2. **Continue waiting** — allow additional time for the order to be completed.

Please respond to the automated message so staff know how you would like to proceed.

### Important customer notice

We do **not** recommend shopping with GleeMart if:
- You are in a hurry.
- You need an order completed immediately.
- You have a strict deadline.
- You cannot wait for an unpredictable completion interval.

If you need something urgently, GleeMart may not be the right service for your situation.

We would rather you understand our timing expectations before purchasing than become dissatisfied because an order took longer than expected.

---

## 💳 ACCEPTED PAYMENT METHODS

GleeMart currently accepts ONLY the following payment methods:

- **Chime**
- **Zelle**
- **Cryptocurrency**

We do not accept other payment methods unless an official announcement from GleeMart states otherwise.

Please wait for staff to provide or confirm the appropriate payment instructions before sending money.

**Never send payment to an individual claiming to represent GleeMart without verifying the instructions through your official ticket.**

Customers must provide accurate payment confirmation when requested. Falsified payment screenshots, fraudulent claims, or chargeback abuse may result in removal from the server and refusal of future service.

---

## 🚫 STRICT NO-REFUND POLICY

**ALL SALES ARE FINAL. GLEEMART MAINTAINS A STRICT NO-REFUND POLICY.**

Once payment has been submitted and an order has entered the service process, payments are non-refundable.

Please understand:
- Order delays do not qualify for refunds.
- Longer-than-expected completion times do not qualify for refunds.
- Changing your mind after purchasing does not qualify for a refund.
- Incorrect information submitted by the customer does not qualify for a refund.
- Failure to read or understand our policies does not create an exception.

Please make sure you understand the service, pricing, payment requirements, and expected wait times before placing an order.

By proceeding with a purchase, you acknowledge this policy.

---

## 🎫 ORDERING THROUGH TICKETS

All service requests must go through the appropriate GleeMart ticket system.

When opening a ticket:

1. Select the service you want.
2. Carefully provide the requested information.
3. Double-check your details before submitting.
4. Follow the instructions provided by the bot and staff.
5. Wait for staff confirmation and payment instructions.
6. Remain available in your ticket in case additional information is needed.

Please do not open multiple tickets for the same order or repeatedly message staff about an active request.

Keep all order-related communication inside your designated ticket so your request can be properly tracked.

---

## 📜 SERVER RULES & CUSTOMER CONDUCT

We expect everyone to maintain a respectful and organized environment.

The following behavior is strictly prohibited:

**1. No Advertising or Promotion**
- No promoting outside businesses, servers, products, or services without authorization.
- No unsolicited advertisements.

**2. No Spamming**
- No repeated messages, unnecessary mentions, excessive ticket creation, or flooding channels.

**3. No Bullying or Harassment**
- No targeting, threatening, insulting, or harassing other members.

**4. Respect Staff**
- Disrespect toward staff, harassment, or deliberately disrupting staff operations will not be tolerated.
- You may ask questions or raise concerns respectfully.

**5. No Scamming or Fraud**
- No fake payment confirmations, fraudulent claims, impersonation, or attempts to exploit GleeMart's services.

**6. Follow Staff Instructions**
- Follow channel instructions, ticket procedures, and reasonable staff directions.
- Do not attempt to bypass service procedures or verification requirements.

### Enforcement

Rule violations may result in an **automatic timeout or ban**, depending on the violation and severity.

Repeated violations or serious misconduct may result in permanent removal from GleeMart.

---

## 🔐 ACCOUNT & TRANSACTION SAFETY

For your protection:
- Only trust official GleeMart channels and verified staff.
- Never share your Discord password, login codes, or account recovery information.
- Do not follow suspicious payment links or instructions sent through unofficial direct messages.
- Report suspicious accounts or impersonators to staff.

GleeMart staff will never need your Discord password or authentication codes to process an order.

---

## 🤝 FINAL ACKNOWLEDGMENT

We want every customer to know exactly what they are purchasing and what to expect before placing an order.

GleeMart is designed for customers who value discounted services and are comfortable with variable completion times.

By placing an order, you acknowledge that you have read and understood:

- Our service offerings and pricing.
- Our payment requirements.
- Our estimated completion times.
- Our strict no-refund policy.
- Our ticket procedures.
- Our server rules and conduct expectations.

Thank you for choosing **GleeMart**.

We appreciate your business, patience, and support. Please order responsibly, communicate respectfully, and allow our staff the time needed to handle your request.

**— GLEEMART MANAGEMENT**`;

function splitMessages(text, limit = 1900) {
  const lines = text.split('\n');
  const chunks = [];
  let current = '';

  for (const line of lines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length > limit && current) {
      chunks.push(current);
      current = line;
    } else {
      current = next;
    }
    if (current.length > limit) {
      throw new Error('A single announcement line exceeds Discord message limits.');
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

export async function postGleeMartAnnouncement(client, guild) {
  const state = await getState(client, guild.id);
  const channel = await getGmChannel(client, guild, 'announcements');
  if (!channel?.isTextBased() || !channel.send) {
    throw new Error('The saved GleeMart announcements channel is unavailable. Run /gleemart setup first.');
  }

  const chunks = splitMessages(ANNOUNCEMENT);
  const previousIds = state.announcementMessageIds ?? [];
  const messages = [];

  // Refresh the announcement in place when it has already been posted.
  for (let i = 0; i < chunks.length; i += 1) {
    const existing = previousIds[i]
      ? await channel.messages.fetch(previousIds[i]).catch(() => null)
      : null;
    const payload = { content: chunks[i], allowedMentions: { parse: [] } };
    messages.push(existing
      ? await existing.edit(payload)
      : await channel.send(payload));
  }

  // Remove any obsolete trailing parts if the refreshed announcement is shorter.
  for (const obsoleteId of previousIds.slice(chunks.length)) {
    const obsolete = await channel.messages.fetch(obsoleteId).catch(() => null);
    if (obsolete) await obsolete.delete();
  }

  await updateState(client, guild.id, (s) => {
    s.announcementMessageIds = messages.map((message) => message.id);
  });

  return {
    alreadyPosted: previousIds.length > 0,
    updated: previousIds.length > 0,
    count: messages.length,
  };
}
