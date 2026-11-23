import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Lock, Mail, User } from 'lucide-react'
import { Button } from '@/shared/ui/button'
import { Field, Input } from '@/shared/ui/input'
import { describeAuthError } from './formErrors'
import { useAuth } from './useAuth'

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="mt-1 text-[12px] text-red-400">
      {message}
    </p>
  )
}

export function RegisterForm() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [nickname, setNickname] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})

  const submit = async () => {
    setBusy(true)
    setError(null)
    setFields({})
    try {
      await register(nickname.trim(), email.trim(), password)
      navigate('/dashboard', { replace: true })
    } catch (failure) {
      const described = describeAuthError(failure)
      setFields(described.fields)
      // Com erro por campo, a mensagem geral só repete o que já aparece embaixo dele.
      setError(Object.keys(described.fields).length > 0 ? null : described.message)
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
      <div>
        <Field icon={<User size={16} />}>
          <Input
            placeholder="Escolha um apelido"
            autoComplete="username"
            minLength={3}
            maxLength={24}
            pattern="[A-Za-z0-9_\-]+"
            title="Letras, números, _ e -"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            required
          />
        </Field>
        <FieldError message={fields.nickname} />
      </div>
      <div>
        <Field icon={<Mail size={16} />}>
          <Input
            type="email"
            placeholder="seu@email.com"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <FieldError message={fields.email} />
      </div>
      <div>
        <Field icon={<Lock size={16} />}>
          <Input
            type="password"
            placeholder="Mínimo 8 caracteres"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <FieldError message={fields.password} />
      </div>
      {error && (
        <p role="alert" className="text-[12px] text-red-400">
          {error}
        </p>
      )}
      <div className="pt-3">
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Cadastrando…' : 'Cadastrar-se'}
        </Button>
      </div>
      <p className="pt-2 text-center text-[13px] text-neutral-300">
        Já tem uma conta?{' '}
        <Link to="/login" className="font-semibold text-gold hover:underline">
          Faça login
        </Link>
      </p>
    </form>
  )
}
