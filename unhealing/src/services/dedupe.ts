import { prisma } from '../db.js';

/**
 * Claim an event key exactly once across all running instances.
 * Returns true for the first caller and false for every later one (primary-key conflict).
 * Fails open (returns true) if the database is unavailable so commands are not silently dropped.
 */
export async function claimEvent(key: string): Promise<boolean> {
  try {
    const r = await prisma.processedEvent.createMany({ data: [{ key }], skipDuplicates: true });
    return r.count === 1;
  } catch {
    return true;
  }
}

export const pruneEvents = (olderThanMs = 24 * 3_600_000) =>
  prisma.processedEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - olderThanMs) } } });
