'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Workspace } from '@cosmivo/types';
import { BrandLogo } from '@/components/BrandLogo';
import { Button, Card, StatusFeedback } from '@/components/ui/primitives';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth, type AuthUser } from '@/lib/auth-context';

export default function SignupPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        access_token: string;
        user: AuthUser;
        workspaces: Workspace[];
        dev_verification_token?: string;
      }>('/auth/signup', {
        method: 'POST',
        body: { full_name: fullName, email, password },
      });
      setSession(res.access_token, res.user, res.workspaces);
      if (res.dev_verification_token && typeof window !== 'undefined') {
        window.sessionStorage.setItem('cosmivo.dev_verify_token', res.dev_verification_token);
      }
      router.push('/onboarding');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to reach Cosmivo API. Ensure the backend server is running.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F5EF] px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <BrandLogo href="/" size="lg" showTagline />
        </div>
        <Card>
          <h1 className="text-xl font-semibold text-[#173F32]">Create your Cosmivo account</h1>
          <p className="mt-1 text-sm text-[#4E5E55]">
            Start your controlled pilot workspace with browser voice testing.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <StatusFeedback type="error" message={error} />

            <div>
              <label htmlFor="full-name" className="block text-sm font-medium text-[#173F32]">
                Full Name
              </label>
              <input
                id="full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aarav Sharma"
                className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-[#173F32]">
                Work Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="aarav@company.in"
                className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-[#173F32]">
                Password (min 10 chars)
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={10}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>

            <Button type="submit" loading={loading} className="w-full">
              Create account
            </Button>
          </form>

          <p className="mt-5 text-center text-sm text-[#4E5E55]">
            Already have a Cosmivo workspace?{' '}
            <Link href="/login" className="font-medium text-[#173F32] underline">
              Sign in
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
