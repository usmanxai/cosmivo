'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, MailCheck } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { Badge, Button, Card, LoadingState, StatusFeedback } from '@/components/ui/primitives';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { getSupabaseClient, isSupabaseClientConfigured } from '@/lib/supabase';

export default function OnboardingPage() {
  const router = useRouter();
  const { token, user, workspaces, loading, setSession, refreshMe } = useAuth();
  const [verifyToken, setVerifyToken] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [useCase, setUseCase] = useState('consented_lead_followup');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const supabaseEnabled = isSupabaseClientConfigured();

  useEffect(() => {
    if (!loading && (!token || !user)) {
      router.replace('/login');
      return;
    }
    if (typeof window !== 'undefined') {
      const saved = window.sessionStorage.getItem('cosmivo.dev_verify_token');
      if (saved) setVerifyToken(saved);
    }
  }, [loading, token, user, router]);

  if (loading || !user || !token) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <LoadingState />
      </div>
    );
  }

  async function handleVerifyEmail(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/verify-email', {
        method: 'POST',
        body: { email: user.email, token: verifyToken },
      });
      await refreshMe();
      setFeedback({ type: 'success', msg: 'Email verified. You can now create your workspace.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Verification failed',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateWorkspace(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiFetch('/workspaces', {
        method: 'POST',
        token,
        body: {
          name: workspaceName,
          timezone,
          permitted_use_case: useCase,
        },
      });
      await refreshMe();
      router.push('/dashboard');
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Workspace creation failed',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F5EF] px-4 py-12">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 flex items-center justify-between">
          <BrandLogo href="/" size="md" showTagline />
          <Badge tone="beige">Pilot Onboarding</Badge>
        </div>

        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />

        {/* Step 1: Email Verification (FR-01) */}
        <Card className="mt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MailCheck className="h-5 w-5 text-[#173F32]" />
              <h2 className="text-lg font-semibold text-[#173F32]">1. Verify your email</h2>
            </div>
            <Badge tone={user.email_verified ? 'success' : 'warning'}>
              {user.email_verified ? 'Verified' : 'Required'}
            </Badge>
          </div>
          {!user.email_verified ? (
            supabaseEnabled ? (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-[#4E5E55]">
                  Please confirm your email via the link sent by Supabase Auth to{' '}
                  <span className="font-medium">{user.email}</span>, then refresh your status.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    loading={submitting}
                    onClick={async () => {
                      const supabase = getSupabaseClient();
                      if (!supabase) return;
                      setSubmitting(true);
                      setFeedback(null);
                      const { error: resendErr } = await supabase.auth.resend({
                        type: 'signup',
                        email: user.email,
                        options: {
                          emailRedirectTo:
                            typeof window !== 'undefined'
                              ? `${window.location.origin}/auth/callback`
                              : undefined,
                        },
                      });
                      setSubmitting(false);
                      setFeedback(
                        resendErr
                          ? { type: 'error', msg: resendErr.message }
                          : { type: 'success', msg: `Confirmation email sent to ${user.email}.` },
                      );
                    }}
                  >
                    Resend confirmation email
                  </Button>
                  <Button
                    type="button"
                    loading={submitting}
                    onClick={async () => {
                      const supabase = getSupabaseClient();
                      if (!supabase) return;
                      setSubmitting(true);
                      setFeedback(null);
                      const { data } = await supabase.auth.refreshSession();
                      const freshToken = data.session?.access_token;
                      if (freshToken) {
                        const meRes = await apiFetch<{ user: typeof user; workspaces: typeof workspaces }>(
                          '/auth/me',
                          { token: freshToken },
                        );
                        setSession(freshToken, meRes.user, meRes.workspaces);
                      } else {
                        await refreshMe();
                      }
                      setSubmitting(false);
                    }}
                  >
                    Refresh verification status
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleVerifyEmail} className="mt-4 space-y-3">
                <p className="text-sm text-[#4E5E55]">
                  Enter the verification token issued for{' '}
                  <span className="font-medium">{user.email}</span>. In local development mode, your
                  token is pre-filled automatically.
                </p>
                <input
                  type="text"
                  required
                  value={verifyToken}
                  onChange={(e) => setVerifyToken(e.target.value)}
                  placeholder="Verification token"
                  className="w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 font-mono text-sm"
                />
                <Button type="submit" loading={submitting}>
                  Verify email
                </Button>
              </form>
            )
          ) : (
            <p className="mt-2 flex items-center gap-2 text-sm text-[#2F6B4F]">
              <CheckCircle2 className="h-4 w-4" />
              Verified as {user.email}
            </p>
          )}
        </Card>

        {/* Step 2: Workspace Creation */}
        <Card className="mt-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#173F32]">2. Create workspace</h2>
            <Badge tone={workspaces.length > 0 ? 'success' : 'neutral'}>
              {workspaces.length > 0 ? 'Active' : 'Pending'}
            </Badge>
          </div>
          <form onSubmit={handleCreateWorkspace} className="mt-4 space-y-4">
            <div>
              <label htmlFor="ws-name" className="block text-sm font-medium text-[#173F32]">
                Business / Workspace Name
              </label>
              <input
                id="ws-name"
                type="text"
                required
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder="Cosmic Solar Pvt Ltd"
                className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="use-case" className="block text-sm font-medium text-[#173F32]">
                  Approved Pilot Use Case
                </label>
                <select
                  id="use-case"
                  value={useCase}
                  onChange={(e) => setUseCase(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
                >
                  <option value="consented_lead_followup">Consented Lead Qualification</option>
                  <option value="appointment_confirmation">Appointment Confirmation</option>
                  <option value="customer_service_callback">Customer Service Callback</option>
                </select>
              </div>
              <div>
                <label htmlFor="timezone" className="block text-sm font-medium text-[#173F32]">
                  Calling Window Timezone
                </label>
                <select
                  id="timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {workspaces.length > 0 ? (
                <Button type="button" variant="outline" onClick={() => router.push('/dashboard')}>
                  Go to existing workspace
                </Button>
              ) : (
                <span className="text-xs text-[#61766B]">
                  Initializes prepaid INR wallet & isolation boundary
                </span>
              )}
              <Button type="submit" disabled={!user.email_verified} loading={submitting}>
                Create workspace
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
