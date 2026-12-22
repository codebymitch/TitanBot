import { PrismaClient, Prisma } from '@prisma/client';

export const prisma = new PrismaClient({ log: [{ emit: 'stdout', level: 'error' }] });
export type Tx = Prisma.TransactionClient;
