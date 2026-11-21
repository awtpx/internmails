import type { Metadata } from 'next';
import { AuthForm } from '@/components/AuthForm';

export const metadata: Metadata = {
  title: 'Sign in - InternMail',
  description: 'Sign in to your InternMail console.',
};

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
