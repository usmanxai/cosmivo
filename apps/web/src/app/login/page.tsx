'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Workspace } from '@cosmivo/types';
import { BrandLogo } from '@/components/BrandLogo';
import { Button, Card, StatusFeedback } from '@/components/ui/primitives';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth, type AuthUser } from '@/lib/auth-context';
import {
  ensureSupabaseClient,
  getMissingSupabaseMessage,
  getSupabaseClient,
  isSupabaseClientConfigured,
} from '@/lib/supabase';

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsVerify, setNeedsVerify] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [supabaseEnabled, setSupabaseEnabled] = useState<boolean>(() => isSupabaseClientConfigured());
  const [configChecked, setConfigChecked] = useState<boolean>(() => isSupabaseClientConfigured());
  const [missingConfigMessage, setMissingConfigMessage] = useState<string>('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('verified') === '1') {
        setInfo('Email verified. Sign in to continue into your workspace.');
      }
    }

    if (isSupabaseClientConfigured()) {
      setSupabaseEnabled(true);
      setConfigChecked(true);
      return;
    }

    let active = true;
    void ensureSupabaseClient().then((client) => {
      if (!active) return;
      if (client) {
        setSupabaseEnabled(true);
      } else {
        setMissingConfigMessage(getMissingSupabaseMessage());
      }
      setConfigChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setNeedsVerify(false);
    setLoading(true);
    try {
      const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
      if (supabase) {
        const { data, error: supaErr } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (supaErr || !data.session?.access_token) {
          const msg = supaErr?.message ?? 'Invalid email or password';
          if (msg.toLowerCase().includes('confirm')) {
            setNeedsVerify(true);
          }
          throw new Error(msg);
        }
        const meRes = await apiFetch<{ user: AuthUser; workspaces: Workspace[] }>('/auth/me', {
          token: data.session.access_token,
        });
        setSession(data.session.access_token, meRes.user, meRes.workspaces);
        if (!meRes.user.email_verified || meRes.workspaces.length === 0) {
          router.push('/onboarding');
        } else {
          router.push('/dashboard');
        }
        return;
      }

      const res = await apiFetch<{
        access_token: string;
        user: AuthUser;
        workspaces: Workspace[];
      }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setSession(res.access_token, res.user, res.workspaces);
      if (!res.user.email_verified || res.workspaces.length === 0) {
        router.push('/onboarding');
      } else {
        router.push('/dashboard');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Unable to reach Cosmivo API. Ensure the backend server is running.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
    if (!supabase || !email) return;
    setResending(true);
    setError(null);
    try {
      const { error: resendErr } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: {
          emailRedirectTo:
            typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined,
        },
      });
      if (resendErr) throw new Error(resendErr.message);
      setInfo(`Verification email re-sent to ${email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email');
    } finally {
      setResending(false);
    }
  }

  async function handleResetPassword() {
    const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
    if (!supabase) return;
    if (!email.trim()) {
      setError('Enter your work email above first to receive a password reset link.');
      return;
    }
    setError(null);
    setInfo(null);
    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo:
        typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined,
    });
    if (resetErr) {
      setError(resetErr.message);
    } else {
      setInfo(`Password reset link sent to ${email.trim()}.`);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F5EF] px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <BrandLogo href="/" size="lg" showTagline />
        </div>
        <Card>
          <h1 className="text-xl font-semibold text-[#173F32]">Sign in to Cosmivo</h1>
          <p className="mt-1 text-sm text-[#4E5E55]">
            Access your AI calling workspace, voice agents, and call logs.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <StatusFeedback type="error" message={error} />
            <StatusFeedback type="success" message={info} />
            {configChecked && !supabaseEnabled && missingConfigMessage ? (
              <StatusFeedback type="info" message={missingConfigMessage} />
            ) : null}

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
                placeholder="you@company.in"
                className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-[#173F32]">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>

            <Button type="submit" loading={loading} className="w-full">
              Sign in
            </Button>
          </form>

          {supabaseEnabled ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleResetPassword}
                className="text-xs font-medium text-[#173F32] hover:underline"
              >
                Forgot password?
              </button>
              {needsVerify ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={resending}
                  onClick={handleResendVerification}
                >
                  Resend confirmation email
                </Button>
              ) : null}
            </div>
          ) : null}

          <p className="mt-5 text-center text-sm text-[#4E5E55]">
            New to the Cosmivo pilot?{' '}
            <Link href="/signup" className="font-medium text-[#173F32] underline">
              Create an account
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
