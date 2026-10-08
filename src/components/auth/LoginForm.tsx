import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, User } from 'lucide-react'
import { Button } from '@/shared/ui/button'
import { Field, Input } from '@/shared/ui/input'
import { useFakeAuth } from './useFakeAuth'

export function LoginForm() {
  const { login } = useFakeAuth()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        login(identifier, password)
      }}
    >
      <Field icon={<User size={16} />}>
        <Input
          placeholder="Apelido/Email"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          required
        />
      </Field>
      <Field icon={<Lock size={16} />}>
        <Input
          type="password"
          placeholder="Senha"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </Field>
      <div className="pt-3">
        <Button type="submit" className="w-full">
          Entre
        </Button>
      </div>
      <p className="pt-2 text-center text-[13px] text-neutral-300">
        Ainda não possui uma conta?{' '}
        <Link to="/register" className="font-semibold text-gold hover:underline">
          Crie uma
        </Link>
      </p>
    </form>
  )
}
