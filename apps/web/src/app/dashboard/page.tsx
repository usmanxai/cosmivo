'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Bot, Clock, Coins, PhoneCall, ShieldAlert } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from '@/components/ui/primitives';
import { ApiClientError, apiFetch, formatPaiseToInr } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { subscribeWorkspaceTableRealtime } from '@/lib/supabase';

interface OverviewResponse {
  period_days: number;
  total_calls: number;
  pstn_calls: number;
  browser_test_sessions: number;
  connected_seconds: number;
  connected_minutes: number;
  finalized_spend_paise: number;
  status_counts: Record<string, number>;
  outcomes: Record<string, number>;
  review_required_count: number;
  channel_status: {
    telephony_provider: string;
    live_pstn_enabled: boolean;
    stt_provider: string;
    llm_provider: string;
    tts_provider: string;
  };
}

interface WalletResponse {
  available_paise: number;
  reserved_paise: number;
  rate_paise_per_minute: number;
}

interface CallListItem {
  id: string;
  contact_name: string | null;
  contact_phone: string | null;
  agent_name: string | null;
  agent_version_number: number | null;
  direction: string;
  status: string;
  disposition: string;
  billable_seconds: number;
  charge_paise: number;
  created_at: string;
}

export default function DashboardPage() {
  const { token, activeWorkspace } = useAuth();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [wallet, setWallet] = useState<WalletResponse | null>(null);
  const [recentCalls, setRecentCalls] = useState<CallListItem[]>([]);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; denied: boolean } | null>(null);

  const loadData = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [ov, wl, cl] = await Promise.all([
        apiFetch<OverviewResponse>(`/analytics/overview?days=${days}`, {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<WalletResponse>('/wallet', {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<{ items: CallListItem[] }>('/calls?limit=8', {
          token,
          workspaceId: activeWorkspace.id,
        }),
      ]);
      setOverview(ov);
      setWallet(wl);
      setRecentCalls(cl.items);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ message: err.message, denied: err.status === 403 });
      } else {
        setError({ message: 'Failed to load workspace overview.', denied: false });
      }
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, days]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!activeWorkspace?.id) return;
    return subscribeWorkspaceTableRealtime({
      channelName: `ws-calls-${activeWorkspace.id}`,
      table: 'calls',
      filter: `workspace_id=eq.${activeWorkspace.id}`,
      onChange: () => {
        void loadData();
      },
    });
  }, [activeWorkspace?.id, loadData]);

  return (
    <AppShell>
      <PageHeader
        title="Workspace Overview"
        description="Operational metrics strictly reconciled from call records and the finalized INR ledger."
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Reporting window"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="h-9 rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 text-sm text-[#173F32]"
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
            <Link href="/agents">
              <Button size="sm">
                <Bot className="h-4 w-4" />
                Open Studio
              </Button>
            </Link>
          </div>
        }
      />

      {loading ? (
        <LoadingState label="Reconciling call records and ledger..." />
      ) : error ? (
        <ErrorState message={error.message} permissionDenied={error.denied} onRetry={loadData} />
      ) : overview && wallet ? (
        <div className="space-y-6">
          {/* Operational KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-[#61766B]">
                <span>Total Conversations</span>
                <PhoneCall className="h-4 w-4 text-[#2F6B4F]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[#173F32]">{overview.total_calls}</div>
              <p className="mt-1 text-xs text-[#4E5E55]">
                {overview.pstn_calls} outbound · {overview.browser_test_sessions} browser tests
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-[#61766B]">
                <span>Connected Minutes</span>
                <Clock className="h-4 w-4 text-[#2F6B4F]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[#173F32]">
                {overview.connected_minutes.toFixed(2)}m
              </div>
              <p className="mt-1 text-xs text-[#4E5E55]">{overview.connected_seconds}s billed pro-rata</p>
            </Card>

            <Card>
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-[#61766B]">
                <span>Finalized Spend</span>
                <Coins className="h-4 w-4 text-[#2F6B4F]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[#173F32]">
                {formatPaiseToInr(overview.finalized_spend_paise)}
              </div>
              <p className="mt-1 text-xs text-[#4E5E55]">
                Available: {formatPaiseToInr(wallet.available_paise)}
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-[#61766B]">
                <span>Extraction Review</span>
                <ShieldAlert className="h-4 w-4 text-[#7A4B00]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[#173F32]">
                {overview.review_required_count}
              </div>
              <p className="mt-1 text-xs text-[#4E5E55]">Calls flagged for missing/invalid fields</p>
            </Card>
          </div>

          {/* Channel Status & Outcomes */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-5 bg-[#FAF4EA]">
              <h2 className="text-base font-semibold text-[#173F32]">Channel & Provider Status</h2>
              <p className="mt-1 text-xs text-[#4E5E55]">
                Explicit execution state — live PSTN remains locked until Gate G2 KYC approval.
              </p>
              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-[#4E5E55]">Telephony Channel</dt>
                  <dd>
                    <Badge tone={overview.channel_status.live_pstn_enabled ? 'success' : 'beige'}>
                      {overview.channel_status.telephony_provider} (
                      {overview.channel_status.live_pstn_enabled ? 'Live' : 'Sandbox / Pilot'})
                    </Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[#4E5E55]">Speech-to-Text</dt>
                  <dd className="font-mono text-xs text-[#173F32]">{overview.channel_status.stt_provider}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[#4E5E55]">Reasoning LLM</dt>
                  <dd className="font-mono text-xs text-[#173F32]">{overview.channel_status.llm_provider}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[#4E5E55]">Text-to-Speech</dt>
                  <dd className="font-mono text-xs text-[#173F32]">{overview.channel_status.tts_provider}</dd>
                </div>
              </dl>
            </Card>

            <Card className="lg:col-span-7">
              <h2 className="text-base font-semibold text-[#173F32]">Outcome Taxonomy Breakdown</h2>
              {Object.keys(overview.outcomes).length === 0 ? (
                <p className="mt-4 text-sm text-[#4E5E55]">
                  No completed conversation outcomes recorded in this period yet. Run a browser voice test in AI Employees Studio to inspect real extraction output.
                </p>
              ) : (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {Object.entries(overview.outcomes).map(([disp, count]) => (
                    <div
                      key={disp}
                      className="flex items-center justify-between rounded-lg border border-[#DDD6C8] bg-[#F6F5EF] px-3 py-2 text-sm"
                    >
                      <span className="capitalize text-[#173F32]">{disp.replaceAll('_', ' ')}</span>
                      <span className="font-semibold text-[#173F32]">{count}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Recent Calls */}
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#173F32]">Recent Conversations</h2>
              <Link
                href="/calls"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2F6B4F] hover:underline"
              >
                View all calls
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {recentCalls.length === 0 ? (
              <EmptyState
                showBrand
                title="No conversations yet"
                description="Create an AI Employee, publish an immutable version, and run your first browser voice test."
                action={
                  <Link href="/agents">
                    <Button size="sm">Create AI Employee</Button>
                  </Link>
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#DDD6C8] text-xs uppercase text-[#61766B]">
                    <tr>
                      <th className="py-2 pr-3">AI Employee</th>
                      <th className="py-2 pr-3">Direction</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Outcome</th>
                      <th className="py-2 pr-3">Duration</th>
                      <th className="py-2">Charge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE9DF]">
                    {recentCalls.map((c) => (
                      <tr key={c.id} className="hover:bg-[#FAF4EA]/70">
                        <td className="py-2.5 pr-3">
                          <Link href={`/calls/${c.id}`} className="font-medium text-[#173F32] hover:underline">
                            {c.agent_name ?? 'Agent'}{' '}
                            <span className="font-mono text-xs text-[#61766B]">
                              v{c.agent_version_number ?? '?'}
                            </span>
                          </Link>
                          <div className="text-xs text-[#61766B]">
                            {c.contact_phone ?? 'Browser Microphone Test'}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={c.direction === 'browser_test' ? 'beige' : 'sage'}>
                            {c.direction}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3">{c.status}</td>
                        <td className="py-2.5 pr-3 capitalize">{c.disposition.replaceAll('_', ' ')}</td>
                        <td className="py-2.5 pr-3 font-mono text-xs">{c.billable_seconds}s</td>
                        <td className="py-2.5 font-mono text-xs">{formatPaiseToInr(c.charge_paise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
