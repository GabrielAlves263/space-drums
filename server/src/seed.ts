import argon2 from 'argon2'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Env } from './config/env'
import type { Db } from './db'
import {
  DEFAULT_PIECE_VALUES,
  DEFAULT_SAMPLE_BY_PIECE,
  PIECE_IDS,
  type PieceId,
  type PieceSettings,
  type PieceSettingsMap,
} from './shared/pieces'
import { parseWav } from './shared/wav'
import type { Storage } from './storage/storage'

/** Ids e ganhos idênticos a BUILTIN_SAMPLES do front (já gravados nos localStorage dos usuários). */
export const SYSTEM_SAMPLES: { id: string; piece: PieceId; label: string; gain: number }[] = [
  { id: 'kick-acoustic', piece: 'kick', label: 'Kick_Acoustic_01.wav', gain: 1 },
  { id: 'kick-deep', piece: 'kick', label: 'Kick_Deep_02.wav', gain: 1 },
  { id: 'snare-crack', piece: 'snare', label: 'Snare_Crack_01.wav', gain: 0.85 },
  { id: 'snare-rim', piece: 'snare', label: 'Snare_Rim_01.wav', gain: 0.8 },
  { id: 'snare-vinyl01', piece: 'snare', label: 'Snare_Vinyl_01.wav', gain: 0.65 },
  { id: 'hihat-closed', piece: 'hihat', label: 'HiHat_Closed_01.wav', gain: 0.55 },
  { id: 'hihat-open', piece: 'hihat', label: 'HiHat_Open_01.wav', gain: 0.5 },
  { id: 'crash', piece: 'crash', label: 'Crash_01.wav', gain: 1 },
  { id: 'ride', piece: 'ride', label: 'Ride_01.wav', gain: 1.2 },
  { id: 'tom', piece: 'tom', label: 'Tom_01.wav', gain: 0.9 },
  { id: 'tom-short', piece: 'tom', label: 'Tom_Short_01.wav', gain: 0.9 },
]

type Overrides = Partial<Record<PieceId, Partial<PieceSettings>>>

function preset(overrides: Overrides): PieceSettingsMap {
  const map = {} as PieceSettingsMap
  for (const piece of PIECE_IDS) {
    map[piece] = {
      ...DEFAULT_PIECE_VALUES,
      sampleId: DEFAULT_SAMPLE_BY_PIECE[piece],
      ...overrides[piece],
    }
  }
  return map
}

/** Espelha SYSTEM_KITS de src/kits/kits.ts. */
export const SYSTEM_KITS: { name: string; pieces: PieceSettingsMap }[] = [
  { name: 'Standard', pieces: preset({}) },
  {
    name: 'Rock',
    pieces: preset({
      kick: { sampleId: 'kick-deep', volume: 85 },
      snare: { sampleId: 'snare-crack', volume: 85 },
      hihat: { sampleId: 'hihat-open', volume: 70 },
      crash: { volume: 82 },
      ride: { volume: 70 },
      tom: { pitch: -4, volume: 80 },
    }),
  },
  {
    name: 'Jazz',
    pieces: preset({
      kick: { sampleId: 'kick-acoustic', volume: 60, pitch: 2 },
      snare: { sampleId: 'snare-rim', volume: 65 },
      hihat: { sampleId: 'hihat-closed', volume: 65 },
      crash: { volume: 60 },
      ride: { volume: 85 },
      tom: { pitch: 3, volume: 65 },
    }),
  },
  {
    name: 'Electronic',
    pieces: preset({
      kick: { sampleId: 'kick-deep', pitch: 6 },
      snare: { sampleId: 'snare-rim', pitch: 5 },
      hihat: { sampleId: 'hihat-closed', pitch: 8 },
      crash: { pitch: 4 },
      ride: { pitch: 6 },
      tom: { pitch: -8 },
    }),
  },
]

/** Idempotente: pode rodar a cada subida sem duplicar nada. */
export async function runSeed(deps: { env: Env; db: Db; storage: Storage }): Promise<void> {
  const { env, db, storage } = deps
  const samplesDir = path.resolve(env.SEED_SAMPLES_DIR)

  for (const sample of SYSTEM_SAMPLES) {
    const fileName = `${sample.id}.wav`
    const data = await readFile(path.join(samplesDir, fileName))
    const info = parseWav(data)
    await storage.save(fileName, data)
    await db.sample.upsert({
      where: { id: sample.id },
      create: {
        id: sample.id,
        ownerId: null,
        piece: sample.piece,
        label: sample.label,
        fileName,
        gain: sample.gain,
        sizeBytes: data.length,
        durationMs: info.durationMs,
      },
      update: { fileName, sizeBytes: data.length, durationMs: info.durationMs },
    })
  }

  for (const kit of SYSTEM_KITS) {
    const existing = await db.kit.findFirst({
      where: { ownerId: null, name: { equals: kit.name, mode: 'insensitive' } },
      select: { id: true },
    })
    if (existing) continue // não sobrescreve edições feitas por um admin
    await db.kit.create({
      data: {
        ownerId: null,
        name: kit.name,
        pieces: {
          create: PIECE_IDS.map((piece) => ({ piece, ...kit.pieces[piece] })),
        },
      },
    })
  }

  const admin = await db.user.findFirst({
    where: {
      OR: [
        { nickname: { equals: env.SEED_ADMIN_NICKNAME, mode: 'insensitive' } },
        { email: { equals: env.SEED_ADMIN_EMAIL, mode: 'insensitive' } },
      ],
    },
  })
  if (!admin) {
    await db.user.create({
      data: {
        nickname: env.SEED_ADMIN_NICKNAME,
        email: env.SEED_ADMIN_EMAIL,
        passwordHash: await argon2.hash(env.SEED_ADMIN_PASSWORD, { type: argon2.argon2id }),
        role: 'admin',
      },
    })
  } else if (admin.role !== 'admin') {
    await db.user.update({ where: { id: admin.id }, data: { role: 'admin' } })
  }
}
