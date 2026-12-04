'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Ban, Clock, ShieldAlert } from 'lucide-react';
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

interface CallDetail {
  id: string;
  contact_id: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  agent_id: string | null;
  agent_name: string | null;
  agent_version_id: string;
  agent_version_number: number | null;
  direction: string;
  status: string;
  failure_reason: string | null;
  started_at: string | null;
  connected_at: string | null;
  ended_at: string | null;
  billable_seconds: number;
  charge_paise: number;
  rate_snapshot: Record<string, unknown>;
  provider_metadata: Record<string, unknown>;
  transcript: Array<{
    id: string;
    seq: number;
    speaker: string;
    text: string;
    is_partial: boolean;
    start_ms: number;
    end_ms: number;
  }>;
  artifact: {
    summary: string;
    disposition: string;
    extraction: Record<string, unknown>;
    extraction_valid: boolean;
    review_required: boolean;
    review_reason: string | null;
    latency_metrics: Record<string, unknown>;
    processing_status: string;
    recording_enabled: boolean;
  };
  usage_ledger: Array<{
    id: string;
    type: string;
    amount_paise: number;
    reference: string;
    created_at: string;
  }>;
}

export default function CallDetailPage() {
  const params = useParams<{ id: string }>();
  const { token, activeWorkspace } = useAuth();
  const [call, setCall] = useState<CallDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [optOutOpen, setOptOutOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace || !params.id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<CallDetail>(`/calls/${params.id}`, {
        token,
        workspaceId: activeWorkspace.id,
      });
      setCall(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load call record.');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!activeWorkspace?.id || !params.id) return;
    const unsubTranscripts = subscribeWorkspaceTableRealtime({
      channelName: `call-transcripts-${params.id}`,
      table: 'call_transcripts',
      filter: `call_id=eq.${params.id}`,
      onChange: () => {
        void load();
      },
    });
    const unsubOutcomes = subscribeWorkspaceTableRealtime({
      channelName: `call-outcomes-${params.id}`,
      table: 'call_outcomes',
      filter: `call_id=eq.${params.id}`,
      onChange: () => {
        void load();
      },
    });
    return () => {
      unsubTranscripts();
      unsubOutcomes();
    };
  }, [activeWorkspace?.id, params.id, load]);

  async function handleOptOut() {
    if (!token || !activeWorkspace || !call) return;
    try {
      const res = await apiFetch<{ cancelled_queued_calls: number }>(`/calls/${call.id}/opt-out`, {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: { reason: 'operator_marked_opt_out_from_call_detail' },
      });
      setOptOutOpen(false);
      setFeedback({
        type: 'success',
        msg: `Contact suppressed centrally; cancelled ${res.cancelled_queued_calls} queued future call(s).`,
      });
    } catch (err) {
      setOptOutOpen(false);
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Opt-out failed',
      });
    }
  }

  return (
    <AppShell>
      <div className="mb-4">
        <Link href="/calls" className="inline-flex items-center gap-1 text-xs font-medium text-[#2F6B4F] hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to calls
        </Link>
      </div>

      {loading ? (
        <LoadingState label="Loading call record..." />
      ) : error || !call ? (
        <ErrorState message={error ?? 'Call record not found'} onRetry={load} />
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={`${call.agent_name ?? 'AI Employee'} · Version v${call.agent_version_number ?? '?'}`}
            description={`Call ID: ${call.id} · Direction: ${call.direction}`}
            actions={
              call.contact_id ? (
                <Button variant="danger" size="sm" onClick={() => setOptOutOpen(true)}>
                  <Ban className="h-4 w-4" />
                  Mark Contact Opt-Out
                </Button>
              ) : null
            }
          />

          <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />

          {/* Summary & Outcome Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <div className="text-xs uppercase text-[#61766B]">Transport Status</div>
              <div className="mt-2">
                <Badge tone={call.status === 'completed' ? 'success' : 'beige'}>{call.status}</Badge>
              </div>
              {call.failure_reason ? (
                <p className="mt-1 text-xs text-[#8C2318]">{call.failure_reason}</p>
              ) : null}
            </Card>
            <Card>
              <div className="text-xs uppercase text-[#61766B]">Outcome Disposition</div>
              <div className="mt-2 text-base font-semibold capitalize text-[#173F32]">
                {call.artifact.disposition.replaceAll('_', ' ')}
              </div>
              <div className="mt-1 text-xs text-[#61766B]">
                Post-processing: {call.artifact.processing_status}
              </div>
            </Card>
            <Card>
              <div className="text-xs uppercase text-[#61766B]">Billable Duration</div>
              <div className="mt-2 flex items-center gap-1.5 text-lg font-semibold text-[#173F32]">
                <Clock className="h-4 w-4 text-[#2F6B4F]" />
                {call.billable_seconds}s
              </div>
              <div className="mt-1 text-xs text-[#61766B]">
                Charge: {formatPaiseToInr(call.charge_paise)}
              </div>
            </Card>
            <Card>
              <div className="text-xs uppercase text-[#61766B]">Recording Status</div>
              <div className="mt-2 text-sm font-medium text-[#173F32]">
                {call.artifact.recording_enabled ? 'Enabled (P1 Playback)' : 'Disabled (Pilot Default)'}
              </div>
            </Card>
          </div>

          {call.artifact.review_required ? (
            <div className="flex items-start gap-3 rounded-xl border border-[#EDD39E] bg-[#FDF3DF] p-4 text-sm text-[#7A4B00]">
              <ShieldAlert className="h-5 w-5 shrink-0" />
              <div>
                <div className="font-semibold">Human Review Required</div>
                <p className="mt-0.5 text-xs">{call.artifact.review_reason}</p>
              </div>
            </div>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Transcript */}
            <Card className="lg:col-span-7">
              <h2 className="text-base font-semibold text-[#173F32]">Conversation Transcript</h2>
              <div className="mt-4 space-y-2.5">
                {call.transcript.length === 0 ? (
                  <p className="text-sm text-[#61766B]">No transcript segments recorded for this call.</p>
                ) : (
                  call.transcript.map((seg) => (
                    <div
                      key={seg.id}
                      className={`rounded-lg border px-3.5 py-2.5 text-sm ${
                        seg.speaker === 'agent'
                          ? 'border-[#C9DBD1] bg-[#E6F2EB]/50 text-[#173F32]'
                          : 'border-[#DFCBB0] bg-[#FAF4EA] text-[#111111]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-[#61766B]">
                        <span>{seg.speaker}</span>
                        <span className="font-mono">
                          {seg.is_partial ? 'partial · ' : ''}
                          {seg.start_ms}ms
                        </span>
                      </div>
                      <p className="mt-1">{seg.text}</p>
                    </div>
                  ))
                )}
              </div>
            </Card>

            {/* Summary, Extraction, Latency & Ledger */}
            <div className="lg:col-span-5 space-y-5">
              <Card>
                <h2 className="text-base font-semibold text-[#173F32]">Post-Call Summary & Outcome</h2>
                <p className="mt-2 text-sm text-[#4E5E55]">{call.artifact.summary || 'Pending summary'}</p>
                <pre className="mt-3 overflow-x-auto rounded-lg bg-[#F6F5EF] p-3 font-mono text-xs text-[#173F32]">
                  {JSON.stringify(call.artifact.extraction, null, 2)}
                </pre>
              </Card>

              <Card>
                <h2 className="text-base font-semibold text-[#173F32]">Pipeline Latency & Metadata</h2>
                <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-[#F6F5EF] p-3 font-mono text-[11px] text-[#3E4B44]">
                  {JSON.stringify(
                    {
                      agent_version_id: call.agent_version_id,
                      rate_snapshot: call.rate_snapshot,
                      latency_metrics: call.artifact.latency_metrics,
                    },
                    null,
                    2,
                  )}
                </pre>
              </Card>

              <Card>
                <h2 className="text-base font-semibold text-[#173F32]">Usage Ledger Events</h2>
                {call.usage_ledger.length === 0 ? (
                  <p className="mt-2 text-xs text-[#61766B]">
                    No wallet entries (browser voice tests do not debit credits).
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2 text-xs">
                    {call.usage_ledger.map((le) => (
                      <li key={le.id} className="flex items-center justify-between border-b border-[#EDE9DF] pb-1.5">
                        <span className="capitalize text-[#173F32]">{le.type}</span>
                        <span className="font-mono">{formatPaiseToInr(le.amount_paise)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={optOutOpen}
        title="Suppress & Opt Out Contact?"
        description="This adds the contact to your workspace suppression list, revokes consent, and cancels any queued campaign calls."
        confirmLabel="Confirm Opt-Out"
        destructive
        onConfirm={handleOptOut}
        onCancel={() => setOptOutOpen(false)}
      />
    </AppShell>
  );
}
