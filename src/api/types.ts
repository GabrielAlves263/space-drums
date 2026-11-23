import type { MappingSettings } from '@/mapping/yawZones'
import type { PieceId } from '@/settings/pieces'
import type { PieceSettingsMap } from '@/settings/sampleSettings'

/** Formatos de resposta da API (docs/backend-requirements.md, seção 7). */

export interface User {
  id: string
  nickname: string
  email: string
  role: 'user' | 'admin'
}

export interface SettingsDto {
  selectedKitId: string | null
  pieces: PieceSettingsMap
  mapping: MappingSettings
  /** null = o usuário nunca salvou ajustes no servidor. */
  updatedAt: string | null
}

export type SettingsPayload = Omit<SettingsDto, 'updatedAt'>

export interface KitDto {
  id: string
  name: string
  isSystem: boolean
  ownerId: string | null
  pieces: PieceSettingsMap
  updatedAt: string
}

export interface SampleDto {
  id: string
  label: string
  piece: PieceId
  gain: number
  isSystem: boolean
  sizeBytes: number
  durationMs: number | null
  fileUrl: string
}
