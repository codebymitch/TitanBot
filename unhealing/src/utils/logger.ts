const levels = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof levels;

const secrets = () =>
  [process.env.DISCORD_TOKEN, process.env.DATABASE_URL].filter((s): s is string => !!s && s.length > 8);

export function redact(text: string): string {
  let out = text;
  for (const s of secrets()) out = out.split(s).join('[REDACTED]');
  return out.replace(/[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,}/g, '[REDACTED_TOKEN]');
}

function emit(level: Level, msg: string, meta?: Record<string, unknown>) {
  const min = levels[(process.env.LOG_LEVEL as Level) in levels ? (process.env.LOG_LEVEL as Level) : 'info'];
  if (levels[level] < min) return;
  const line = redact(JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta }, (_k, v) =>
    v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : typeof v === 'bigint' ? v.toString() : v));
  (level === 'error' ? console.error : console.log)(line);
}

export const log = {
  debug: (m: string, x?: Record<string, unknown>) => emit('debug', m, x),
  info: (m: string, x?: Record<string, unknown>) => emit('info', m, x),
  warn: (m: string, x?: Record<string, unknown>) => emit('warn', m, x),
  error: (m: string, x?: Record<string, unknown>) => emit('error', m, x),
};
