// Roda em cada worker antes das suítes: aponta tudo para o banco e a pasta de teste.
import path from 'node:path'

export const TEST_DB_NAME = 'spacedrums_test'
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? `postgresql://spacedrums:spacedrums@localhost:5432/${TEST_DB_NAME}`

process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = TEST_DATABASE_URL
process.env.JWT_SECRET = 'segredo-de-teste-com-mais-de-16-chars'
process.env.CORS_ORIGINS = 'http://localhost:5173'
process.env.UPLOAD_DIR = path.resolve(import.meta.dirname, '../.test-uploads')
process.env.SEED_SAMPLES_DIR = path.resolve(import.meta.dirname, '../../public/samples')
process.env.SEED_ADMIN_NICKNAME = 'admin'
process.env.SEED_ADMIN_EMAIL = 'admin@example.com'
process.env.SEED_ADMIN_PASSWORD = 'senha-do-admin-123'
process.env.AUTH_RATE_LIMIT_MAX = '1000'
process.env.UPLOAD_RATE_LIMIT_MAX = '1000'
process.env.MAX_USER_SAMPLES = '3'
process.env.MAX_USER_KITS = '3'
