import { buildApp } from './app'
import { loadEnv } from './config/env'
import { createDb } from './db'
import { DiskStorage } from './storage/storage'

const env = loadEnv()
const db = createDb()
const app = await buildApp({ env, db, storage: new DiskStorage(env.UPLOAD_DIR) })

const shutdown = async () => {
  await app.close()
  await db.$disconnect()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

await app.listen({ port: env.PORT, host: '0.0.0.0' })
