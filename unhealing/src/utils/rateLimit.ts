import { WindowCounter } from '../services/security.js';

const counter = new WindowCounter();
setInterval(() => counter.sweep(60_000), 60_000).unref();

/** Per-user command rate limit: returns true if the call is allowed. */
export function allow(userId: string, limit = 8, windowMs = 10_000): boolean {
  return counter.hit(`cmd:${userId}`, windowMs) <= limit;
}
