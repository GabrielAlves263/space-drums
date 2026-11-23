import { ApiError } from '@/api/client'

export interface FormFailure {
  message: string
  /** Mensagem por campo (`details[].path` da API: 409 e 422). */
  fields: Record<string, string>
}

export function describeAuthError(error: unknown): FormFailure {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return { message: 'Não foi possível falar com o servidor. Tente novamente.', fields: {} }
    }
    const fields: Record<string, string> = {}
    if ((error.status === 409 || error.status === 422) && Array.isArray(error.details)) {
      for (const item of error.details as { path?: unknown; message?: unknown }[]) {
        if (typeof item.path === 'string' && typeof item.message === 'string') {
          fields[item.path] ??= item.message
        }
      }
    }
    if (error.status === 429) {
      return { message: 'Muitas tentativas. Aguarde um instante e tente de novo.', fields }
    }
    return { message: error.message, fields }
  }
  return { message: 'Algo deu errado. Tente novamente.', fields: {} }
}
