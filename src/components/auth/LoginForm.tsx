import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Lock, User } from 'lucide-react'
import { Button } from '@/shared/ui/button'
import { Field, Input } from '@/shared/ui/input'
import { describeAuthError } from './formErrors'
import { useAuth } from './useAuth'

export function LoginForm() {
  const { login, enterAsGuest } = useAuth()
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await login(identifier.trim(), password)
      navigate('/dashboard', { replace: true })
    } catch (failure) {
      setError(describeAuthError(failure).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Field icon={<User size={16} />}>
        <Input
          placeholder="Apelido/Email"
          autoComplete="username"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          required
        />
      </Field>
      <Field icon={<Lock size={16} />}>
        <Input
          type="password"
          placeholder="Senha"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </Field>
      {error && (
        <p role="alert" className="text-[12px] text-red-400">
          {error}
        </p>
      )}
      <div className="pt-3">
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Entrando…' : 'Entre'}
        </Button>
      </div>
      <p className="pt-2 text-center text-[13px] text-neutral-300">
        Ainda não possui uma conta?{' '}
        <Link to="/register" className="font-semibold text-gold hover:underline">
          Crie uma
        </Link>
      </p>
      <p className="text-center text-[12px] text-neutral-500">
        <button
          type="button"
          className="cursor-pointer hover:text-neutral-300 hover:underline"
          onClick={() => {
            enterAsGuest()
            navigate('/dashboard', { replace: true })
          }}
        >
          Entrar sem conta
        </button>
      </p>
    </form>
  )
}
