import { AuthLayout, BrandTitle } from '@/components/auth/AuthLayout'
import { RegisterForm } from '@/components/auth/RegisterForm'

export function RegisterPage() {
  return (
    <AuthLayout>
      <BrandTitle subtitle="Crie sua conta" />
      <RegisterForm />
    </AuthLayout>
  )
}
