import { AuthLayout, BrandTitle } from '@/components/auth/AuthLayout'
import { LoginForm } from '@/components/auth/LoginForm'

export function LoginPage() {
  return (
    <AuthLayout>
      <BrandTitle subtitle="Entrar" />
      <LoginForm />
    </AuthLayout>
  )
}
