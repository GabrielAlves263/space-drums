import { ApiError } from '@/api/client'

interface Detail {
  kitName?: string
  usedIn?: string
  count?: number
  message?: string
}

/** Mensagem legível para um erro da API, incluindo onde um sample está em uso (409). */
export function adminErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Não foi possível concluir'
  if (error.status === 0) return 'Sem conexão com o servidor'
  if (error.status === 403) return 'Apenas administradores'
  if (error.status === 413) return 'Arquivo grande demais'
  if (error.status === 415) return 'O arquivo não é um WAV válido (PCM 16/24 bits, até 48 kHz e 10 s)'

  const details = Array.isArray(error.details) ? (error.details as Detail[]) : []
  if (error.status === 409) {
    const kits = details.map((d) => d.kitName).filter(Boolean)
    const settings = details.find((d) => d.usedIn === 'settings')
    const parts = [
      kits.length ? `kits: ${kits.join(', ')}` : '',
      settings ? `ajustes de ${settings.count} usuário(s)` : '',
    ].filter(Boolean)
    if (parts.length) return `Em uso em ${parts.join(' e ')}`
  }
  const first = details.find((d) => typeof d.message === 'string')?.message
  return first ? `${error.message}: ${first}` : error.message
}
