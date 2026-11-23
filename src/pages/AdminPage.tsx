import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { api } from '@/api/client'
import type { KitDto, SampleDto } from '@/api/types'
import { AdminKits } from '@/components/admin/AdminKits'
import { AdminSamples } from '@/components/admin/AdminSamples'
import { adminErrorMessage } from '@/components/admin/adminErrors'

/** Painel do administrador: kits e samples do sistema (rotas /admin/*). */
export function AdminPage() {
  const [samples, setSamples] = useState<SampleDto[] | null>(null)
  const [kits, setKits] = useState<KitDto[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const [nextSamples, nextKits] = await Promise.all([
        api<SampleDto[]>('/samples'),
        api<KitDto[]>('/kits'),
      ])
      setSamples(nextSamples)
      setKits(nextKits)
      setError(null)
    } catch (failure) {
      setError(adminErrorMessage(failure))
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-extrabold tracking-wide">
          <span className="text-white">SPACE</span> <span className="text-accent">DRUMS</span>
          <span className="ml-3 text-sm font-semibold text-neutral-400">Administração</span>
        </h1>
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 text-[13px] text-neutral-300 hover:text-white"
        >
          <ArrowLeft size={15} />
          Voltar ao app
        </Link>
      </header>

      {error && (
        <p role="alert" className="mb-4 text-[13px] text-red-400">
          {error}
        </p>
      )}
      {samples && kits ? (
        <div className="space-y-6">
          <AdminSamples samples={samples} reload={reload} />
          <AdminKits kits={kits} samples={samples} reload={reload} />
        </div>
      ) : (
        !error && <p className="text-sm text-neutral-500">Carregando…</p>
      )}
    </div>
  )
}
