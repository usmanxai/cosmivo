'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Pause, Play, XCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusFeedback,
} from '@/components/ui/primitives';
import { ApiClientError, apiFetch, formatPaiseToInr } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { subscribeWorkspaceTableRealtime } from '@/lib/supabase';

interface CampaignDetail {
  id: string;
  name: string;
  status: string;
  agent_version_number: number | null;
  eligible_count: number;
  estimated_max_cost_paise: number;
  state_counts: Record<string, number>;
  retry_policy: { max_retries: number; retry_on: string[]; backoff_minutes: number };
  contacts: Array<{
    id: string;
    contact_id: string;
    name: string;
    phone_e164: string;
    state: string;
    attempts: number;
    last_error: string | null;
  }>;
}

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const { token, activeWorkspace } = useAuth();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [acting, setActing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace || !params.id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<CampaignDetail>(`/campaigns/${params.id}`, {
        token,
        workspaceId: activeWorkspace.id,
      });
      setCampaign(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load campaign');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!activeWorkspace?.id || !params.id) return;
    return subscribeWorkspaceTableRealtime({
      channelName: `campaign-status-${params.id}`,
      table: 'campaigns',
      filter: `id=eq.${params.id}`,
      onChange: () => {
        void load();
      },
    });
  }, [activeWorkspace?.id, params.id, load]);

  async function runAction(action: 'start' | 'pause' | 'resume' | 'cancel') {
    if (!token || !activeWorkspace || !campaign) return;
    setActing(true);
    setFeedback(null);
    try {
      await apiFetch(`/campaigns/${campaign.id}/${action}`, {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
      });
      setCancelConfirm(false);
      setFeedback({ type: 'success', msg: `Campaign transitioned via '${action}'.` });
      await load();
    } catch (err) {
      setCancelConfirm(false);
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Campaign transition failed',
      });
    } finally {
      setActing(false);
    }
  }

  return (
    <AppShell>
      <div className="mb-4">
        <Link href="/campaigns" className="inline-flex items-center gap-1 text-xs font-medium text-[#2F6B4F] hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to campaigns
        </Link>
      </div>

      {loading ? (
        <LoadingState label="Loading campaign details..." />
      ) : error || !campaign ? (
        <ErrorState message={error ?? 'Campaign not found'} onRetry={load} />
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={campaign.name}
            description={`AI Employee v${campaign.agent_version_number ?? '?'} · Retry on ${campaign.retry_policy.retry_on.join(', ')} (max ${campaign.retry_policy.max_retries})`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={campaign.status === 'running' ? 'success' : 'beige'}>
                  {campaign.status}
                </Badge>
                {campaign.status === 'draft' || campaign.status === 'scheduled' ? (
                  <Button size="sm" onClick={() => runAction('start')} loading={acting}>
                    <Play className="h-4 w-4" />
                    Launch Campaign
                  </Button>
                ) : null}
                {campaign.status === 'running' ? (
                  <Button size="sm" variant="secondary" onClick={() => runAction('pause')} loading={acting}>
                    <Pause className="h-4 w-4" />
                    Pause
                  </Button>
                ) : null}
                {campaign.status === 'paused' ? (
                  <Button size="sm" onClick={() => runAction('resume')} loading={acting}>
                    <Play className="h-4 w-4" />
                    Resume
                  </Button>
                ) : null}
                {!['completed', 'canceled', 'failed'].includes(campaign.status) ? (
                  <Button size="sm" variant="danger" onClick={() => setCancelConfirm(true)}>
                    <XCircle className="h-4 w-4" />
                    Cancel Campaign
                  </Button>
                ) : null}
              </div>
            }
          />

          <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />

          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="bg-[#FAF4EA]">
              <div className="text-xs uppercase text-[#61766B]">Eligible Contacts</div>
              <div className="mt-2 text-2xl font-bold text-[#173F32]">{campaign.eligible_count}</div>
            </Card>
            <Card className="bg-[#FAF4EA]">
              <div className="text-xs uppercase text-[#61766B]">Estimated Max Cost</div>
              <div className="mt-2 text-2xl font-bold text-[#173F32]">
                {formatPaiseToInr(campaign.estimated_max_cost_paise)}
              </div>
            </Card>
            <Card>
              <div className="text-xs uppercase text-[#61766B]">Contact States</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Object.entries(campaign.state_counts).map(([state, count]) => (
                  <Badge key={state} tone="neutral">
                    {state}: {count}
                  </Badge>
                ))}
              </div>
            </Card>
          </div>

          <Card>
            <h2 className="text-base font-semibold text-[#173F32]">Campaign Contacts</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#DDD6C8] text-xs uppercase text-[#61766B]">
                  <tr>
                    <th className="py-2 pr-3">Contact</th>
                    <th className="py-2 pr-3">State</th>
                    <th className="py-2 pr-3">Attempts</th>
                    <th className="py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE9DF]">
                  {campaign.contacts.map((ct) => (
                    <tr key={ct.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[#173F32]">{ct.name || 'Contact'}</div>
                        <div className="font-mono text-xs text-[#61766B]">{ct.phone_e164}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          tone={
                            ct.state === 'completed'
                              ? 'success'
                              : ct.state === 'suppressed' || ct.state === 'blocked'
                                ? 'danger'
                                : 'beige'
                          }
                        >
                          {ct.state}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{ct.attempts}</td>
                      <td className="py-2.5 text-xs text-[#61766B]">{ct.last_error ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={cancelConfirm}
        title="Cancel campaign and release reservations?"
        description="Canceling halts pending contact dispatch immediately and releases any queued wallet reservations."
        confirmLabel="Cancel Campaign"
        destructive
        loading={acting}
        onConfirm={() => runAction('cancel')}
        onCancel={() => setCancelConfirm(false)}
      />
    </AppShell>
  );
}
