import type { Metadata } from 'next';
import { AuthForm } from '@/components/AuthForm';

export const metadata: Metadata = {
  title: 'Create account - InternMail',
  description: 'Sign up for a free InternMail account.',
};

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
