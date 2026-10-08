import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, Mail, User } from 'lucide-react'
import { Button } from '@/shared/ui/button'
import { Field, Input } from '@/shared/ui/input'
import { useFakeAuth } from './useFakeAuth'

export function RegisterForm() {
  const { register } = useFakeAuth()
  const [nickname, setNickname] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        register(nickname, email, password)
      }}
    >
      <Field icon={<User size={16} />}>
        <Input
          placeholder="Escolha um apelido"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          required
        />
      </Field>
      <Field icon={<Mail size={16} />}>
        <Input
          type="email"
          placeholder="seu@email.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </Field>
      <Field icon={<Lock size={16} />}>
        <Input
          type="password"
          placeholder="Mínimo 8 caracteres"
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </Field>
      <div className="pt-3">
        <Button type="submit" className="w-full">
          Cadastrar-se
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
