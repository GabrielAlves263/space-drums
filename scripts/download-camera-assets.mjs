#!/usr/bin/env node
// Prepara os assets locais do módulo de câmera (sem CDN em produção):
//  1. copia o WASM do MediaPipe de node_modules (versão fixada no package.json);
//  2. baixa o modelo (URL versionada) e verifica o SHA-256 do lock.
//
// Uso:
//   node scripts/download-camera-assets.mjs                      # verifica/baixa
//   node scripts/download-camera-assets.mjs --trust-first-use    # 1ª vez: grava o checksum no lock
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const lockPath = resolve(root, 'scripts/camera-assets.lock.json')
const trustFirstUse = process.argv.includes('--trust-first-use')

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const fail = (msg) => {
  console.error(`✗ ${msg}`)
  process.exit(1)
}

const lock = JSON.parse(await readFile(lockPath, 'utf8'))

// 1) WASM
const pkgPath = resolve(root, 'node_modules/@mediapipe/tasks-vision/package.json')
if (!existsSync(pkgPath)) fail('@mediapipe/tasks-vision não está instalado (rode npm install).')
const installed = JSON.parse(await readFile(pkgPath, 'utf8')).version
if (installed !== lock.tasksVisionVersion) {
  fail(`@mediapipe/tasks-vision ${installed} instalado, mas o lock espera ${lock.tasksVisionVersion}.`)
}
const wasmTo = resolve(root, lock.wasm.to)
await rm(wasmTo, { recursive: true, force: true })
await mkdir(dirname(wasmTo), { recursive: true })
await cp(resolve(root, lock.wasm.from), wasmTo, { recursive: true })
console.log(`✓ WASM ${installed} → ${lock.wasm.to}`)

// 2) Modelo
const modelTo = resolve(root, lock.model.to)
let data = existsSync(modelTo) ? await readFile(modelTo) : null
if (!data || (lock.model.sha256 && sha256(data) !== lock.model.sha256)) {
  console.log(`↓ baixando ${lock.model.url}`)
  const res = await fetch(lock.model.url).catch((e) => fail(`download falhou: ${e.cause?.code ?? e.message}`))
  if (!res.ok) fail(`download falhou: HTTP ${res.status}`)
  data = Buffer.from(await res.arrayBuffer())
}
const digest = sha256(data)

if (!lock.model.sha256) {
  if (!trustFirstUse) {
    fail(
      `o lock ainda não tem checksum do modelo. SHA-256 baixado: ${digest}\n` +
        '  Confira a origem e rode com --trust-first-use para gravá-lo no lock.',
    )
  }
  lock.model.sha256 = digest
  await writeFile(lockPath, JSON.stringify(lock, null, 2) + '\n')
  console.log(`✎ checksum gravado no lock: ${digest}`)
} else if (digest !== lock.model.sha256) {
  fail(`checksum do modelo diverge!\n  esperado: ${lock.model.sha256}\n  obtido:   ${digest}`)
}
await mkdir(dirname(modelTo), { recursive: true })
await writeFile(modelTo, data)
console.log(`✓ modelo (${(data.length / 1e6).toFixed(1)} MB, sha256 ok) → ${lock.model.to}`)
