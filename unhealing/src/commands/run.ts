import { embed } from '../theme.js';
import { UserError } from '../utils/errors.js';
import { allow } from '../utils/rateLimit.js';
import { log } from '../utils/logger.js';
import { findHandler } from './index.js';
import type { Ctx } from './util.js';

/** Single entry for both slash and text commands: rate limit, handler lookup, then the shared handler (which does permission checks). */
export async function runCommand(ctx: Ctx, group: string | null, sub: string): Promise<void> {
  if (!allow(ctx.user.id)) throw new UserError('You are sending commands too quickly. Slow down.');
  const h = findHandler(group, sub);
  if (!h) throw new UserError('Unknown command.');
  await h(ctx);
}

export function errorEmbed(e: unknown) {
  const user = e instanceof UserError;
  if (!user) log.error('command failed', { err: e });
  return embed(user ? 'Not allowed' : 'Error', user ? (e as Error).message : 'Something went wrong. Nothing was charged twice and the error was logged.', 'danger');
}
