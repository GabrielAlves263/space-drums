import { api, apiEnabled, apiUrl } from '@/api/client'
import type { PieceId } from '@/settings/pieces'
import type { SampleDef } from './samples'

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024
export const MAX_LABEL_LENGTH = 40

export interface SampleUploadInput {
  file: File
  label: string
  piece: PieceId
}

/**
 * Fonte dos samples enviados pelo usuário. Hoje só existe a implementação da
 * API (docs/backend-requirements.md, 7.5); sem backend `available` é false e a
 * UI desabilita o envio. Trocar por outra fonte (ex. IndexedDB) é implementar
 * esta interface.
 */
export interface SampleRepository {
  readonly available: boolean
  list(): Promise<SampleDef[]>
  upload(input: SampleUploadInput): Promise<SampleDef>
  remove(id: string): Promise<void>
}

/** Validação feita no cliente antes de enviar; o servidor valida de novo. */
export function validateUpload(file: File | null, label: string): string | null {
  if (!file) return 'Escolha um arquivo .wav'
  if (!/\.wav$/i.test(file.name)) return 'O arquivo precisa ser .wav'
  if (file.size > MAX_UPLOAD_BYTES) return 'O arquivo passa de 2 MB'
  const trimmed = label.trim()
  if (trimmed.length === 0) return 'Dê um nome ao sample'
  if (trimmed.length > MAX_LABEL_LENGTH) return `Nome com no máximo ${MAX_LABEL_LENGTH} caracteres`
  return null
}

interface SampleDto {
  id: string
  label: string
  piece: PieceId
  gain: number
  isSystem: boolean
  fileUrl: string
}

function fromDto(dto: SampleDto): SampleDef {
  return {
    id: dto.id,
    label: dto.label,
    piece: dto.piece,
    gain: dto.gain,
    file: apiUrl(dto.fileUrl),
    remote: true,
    isSystem: dto.isSystem,
  }
}

export const apiSampleRepository: SampleRepository = {
  available: apiEnabled,

  async list() {
    const dtos = await api<SampleDto[]>('/samples')
    return dtos.map(fromDto)
  },

  async upload({ file, label, piece }) {
    const form = new FormData()
    form.set('file', file)
    form.set('label', label.trim())
    form.set('piece', piece)
    return fromDto(await api<SampleDto>('/samples', { method: 'POST', body: form }))
  },

  async remove(id) {
    await api<void>(`/samples/${encodeURIComponent(id)}`, { method: 'DELETE' })
  },
}

export const sampleRepository: SampleRepository = apiSampleRepository
