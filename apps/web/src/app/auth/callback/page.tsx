'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Workspace } from '@cosmivo/types';
import { BrandLogo } from '@/components/BrandLogo';
import { Card, LoadingState, StatusFeedback } from '@/components/ui/primitives';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth, type AuthUser } from '@/lib/auth-context';
import { ensureSupabaseClient, getSupabaseClient } from '@/lib/supabase';

export default function AuthCallbackPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function completeCallback() {
      const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
      if (!supabase) {
        if (active) {
          setError('Supabase Auth is not configured in NEXT_PUBLIC_SUPABASE_URL / ANON_KEY.');
        }
        return;
      }

      try {
        const params = new URLSearchParams(window.location.search);
        const errorDesc = params.get('error_description') ?? params.get('error');
        if (errorDesc) {
          throw new Error(errorDesc);
        }

        const code = params.get('code');
        let accessToken: string | null = null;

        if (code) {
          const { data, error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeErr) {
            throw new Error(exchangeErr.message);
          }
          accessToken = data.session?.access_token ?? null;
        }

        if (!accessToken) {
          const { data, error: sessionErr } = await supabase.auth.getSession();
          if (sessionErr) {
            throw new Error(sessionErr.message);
          }
          accessToken = data.session?.access_token ?? null;
        }

        if (!accessToken) {
          router.replace('/login?verified=1');
          return;
        }

        const meRes = await apiFetch<{ user: AuthUser; workspaces: Workspace[] }>('/auth/me', {
          token: accessToken,
        });
        if (!active) return;

        setSession(accessToken, meRes.user, meRes.workspaces);
        const nextPath = params.get('next');
        if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')) {
          router.replace(nextPath);
          return;
        }
        if (!meRes.user.email_verified || meRes.workspaces.length === 0) {
          router.replace('/onboarding');
        } else {
          router.replace('/dashboard');
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiClientError || err instanceof Error) {
          setError(err.message);
        } else {
          setError('Unable to complete Supabase authentication callback.');
        }
      }
    }

    void completeCallback();
    return () => {
      active = false;
    };
  }, [router, setSession]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F5EF] px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <BrandLogo href="/" size="lg" showTagline />
        </div>
        <Card>
          {error ? (
            <div className="space-y-4">
              <StatusFeedback type="error" message={error} />
              <p className="text-center text-sm text-[#4E5E55]">
                <Link href="/login" className="font-medium text-[#173F32] underline">
                  Return to sign in
                </Link>
              </p>
            </div>
          ) : (
            <LoadingState label="Completing Supabase sign-in..." />
          )}
        </Card>
      </div>
    </div>
  );
}
