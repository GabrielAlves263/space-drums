import { loadEnv } from '../src/config/env'
import { createDb } from '../src/db'
import { runSeed } from '../src/seed'
import { DiskStorage } from '../src/storage/storage'

const env = loadEnv()
const db = createDb()
try {
  await runSeed({ env, db, storage: new DiskStorage(env.UPLOAD_DIR) })
  console.log('Seed concluído.')
} finally {
  await db.$disconnect()
}
