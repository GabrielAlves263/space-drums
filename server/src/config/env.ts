import 'dotenv/config'
import { z } from 'zod'

const bool = z.enum(['true', 'false']).transform((value) => value === 'true')

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default('7d'),
  COOKIE_NAME: z.string().default('sd_session'),
  COOKIE_SECURE: bool.default(false),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  SEED_SAMPLES_DIR: z.string().default('../public/samples'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(2_097_152),
  MAX_USER_SAMPLES: z.coerce.number().int().positive().default(20),
  MAX_USER_KITS: z.coerce.number().int().positive().default(30),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  SEED_ADMIN_NICKNAME: z.string().default('admin'),
  SEED_ADMIN_EMAIL: z.string().default('admin@example.com'),
  SEED_ADMIN_PASSWORD: z.string().default('troque-esta-senha'),
})

export type Env = z.infer<typeof schema> & { corsOrigins: string[]; jwtExpiresInSeconds: number }

const DEFAULT_SECRET_HINT = 'troque-por-um-segredo'

/** Converte "7d", "12h", "30m", "90s" ou "3600" em segundos. */
export function parseDuration(value: string): number {
  const match = /^(\d+)\s*([smhd]?)$/.exec(value.trim())
  if (!match) throw new Error(`JWT_EXPIRES_IN inválido: ${value}`)
  const amount = Number(match[1])
  const unit = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[match[2] as '' | 's' | 'm' | 'h' | 'd']
  return amount * unit
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source)
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Variáveis de ambiente inválidas: ${detail}`)
  }
  const env = parsed.data
  if (env.NODE_ENV === 'production' && env.JWT_SECRET.startsWith(DEFAULT_SECRET_HINT)) {
    throw new Error('JWT_SECRET com valor padrão: defina um segredo próprio em produção.')
  }
  return {
    ...env,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    jwtExpiresInSeconds: parseDuration(env.JWT_EXPIRES_IN),
  }
}
