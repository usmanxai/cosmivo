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

export default function SignupPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [supabaseEnabled, setSupabaseEnabled] = useState<boolean>(() => isSupabaseClientConfigured());
  const [configChecked, setConfigChecked] = useState<boolean>(() => isSupabaseClientConfigured());
  const [missingConfigMessage, setMissingConfigMessage] = useState<string>('');

  useEffect(() => {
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
    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    setLoading(true);
    try {
      const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
      if (supabase) {
        const redirectTo =
          typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined;
        const { data, error: supaErr } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName },
            emailRedirectTo: redirectTo,
          },
        });
        if (supaErr) {
          throw new Error(supaErr.message);
        }
        if (data.session?.access_token) {
          const meRes = await apiFetch<{ user: AuthUser; workspaces: Workspace[] }>('/auth/me', {
            token: data.session.access_token,
          });
          setSession(data.session.access_token, meRes.user, meRes.workspaces);
          router.push('/onboarding');
          return;
        }
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setInfo('An account with this email may already exist. Try signing in or check your inbox.');
          return;
        }
        setAwaitingConfirm(true);
        setInfo('Account created! Please check your email and click the confirmation link before signing in.');
        return;
      }

      const res = await apiFetch<{
        access_token: string;
        user: AuthUser;
        workspaces: Workspace[];
        dev_verification_token?: string;
      }>('/auth/signup', {
        method: 'POST',
        body: { full_name: fullName, email, password },
      });
      if (res.access_token) {
        setSession(res.access_token, res.user, res.workspaces);
      }
      if (res.dev_verification_token && typeof window !== 'undefined') {
        window.sessionStorage.setItem('cosmivo.dev_verify_token', res.dev_verification_token);
      }
      router.push('/onboarding');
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

  async function handleResend() {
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
      setError(err instanceof Error ? err.message : 'Could not resend verification email.');
    } finally {
      setResending(false);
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
            Launch your AI calling workspace and test voice agents in your browser.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <StatusFeedback type="error" message={error} />
            <StatusFeedback type="success" message={info} />
            {configChecked && !supabaseEnabled && missingConfigMessage ? (
              <StatusFeedback type="info" message={missingConfigMessage} />
            ) : null}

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

          {awaitingConfirm && supabaseEnabled ? (
            <div className="mt-3 text-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={resending}
                onClick={handleResend}
              >
                Resend confirmation email
              </Button>
            </div>
          ) : null}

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
