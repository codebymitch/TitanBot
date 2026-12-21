import { z } from 'zod';

const schema = z.object({
  DISCORD_TOKEN: z.string().min(20, 'DISCORD_TOKEN is missing'),
  DISCORD_CLIENT_ID: z.string().regex(/^\d{15,25}$/, 'DISCORD_CLIENT_ID must be a snowflake'),
  DATABASE_URL: z.string().startsWith('postgres', 'DATABASE_URL must be a PostgreSQL URL'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  DEV_GUILD_ID: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // CLIENT_ID is accepted as an alias (the legacy TitanBot code in this repo used it).
  const merged = { ...source, DISCORD_CLIENT_ID: source.DISCORD_CLIENT_ID ?? source.CLIENT_ID };
  const parsed = schema.safeParse(merged);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${missing}`);
  }
  return parsed.data;
}
