import path from 'node:path'
import { execSync } from 'node:child_process'
import { PrismaClient } from '@prisma/client'

const NAME = 'spacedrums_test'
const DB_URL =
  process.env.TEST_DATABASE_URL ?? `postgresql://spacedrums:spacedrums@localhost:5432/${NAME}`

/** Cria o banco de teste (se faltar) e aplica as migrations. */
export default async function setup() {
  const adminUrl = DB_URL.replace(new RegExp(`/${NAME}(\\?.*)?$`), '/postgres$1')
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } })
  try {
    const rows = await admin.$queryRawUnsafe<unknown[]>(
      `SELECT 1 FROM pg_database WHERE datname = '${NAME}'`,
    )
    if (rows.length === 0) await admin.$executeRawUnsafe(`CREATE DATABASE ${NAME}`)
  } finally {
    await admin.$disconnect()
  }
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: DB_URL },
    stdio: 'pipe',
  })
}
