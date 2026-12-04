'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Agent } from '@cosmivo/types';
import { Send, Webhook } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusFeedback,
} from '@/components/ui/primitives';
import { ApiClientError, API_BASE_URL, apiFetch, getApiBaseUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface InstantLeadJob {
  job_id: string;
  status: string;
  external_event_id: string | null;
  agent_id: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
}

export default function InstantLeadsPage() {
  const { token, activeWorkspace } = useAuth();
  const [jobs, setJobs] = useState<InstantLeadJob[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [eventId, setEventId] = useState(`crm-evt-${Date.now()}`);
  const [phone, setPhone] = useState('+919876543210');
  const [name, setName] = useState('Asha Rao');
  const [agentId, setAgentId] = useState('');
  const [consentRef, setConsentRef] = useState('web_lead_form_consent_v1');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [apiBase, setApiBase] = useState(API_BASE_URL);

  useEffect(() => {
    setApiBase(getApiBaseUrl());
  }, []);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [jobsRes, agRes] = await Promise.all([
        apiFetch<{ items: InstantLeadJob[] }>('/leads/instant', {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<{ items: Agent[] }>('/agents?status=published', {
          token,
          workspaceId: activeWorkspace.id,
        }),
      ]);
      setJobs(jobsRes.items);
      setAgents(agRes.items);
      if (agRes.items[0] && !agentId) setAgentId(agRes.items[0].id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load instant leads');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, agentId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSimulateWebhook(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ job_id: string; status: string; duplicate: boolean }>(
        '/leads/instant',
        {
          method: 'POST',
          token,
          workspaceId: activeWorkspace.id,
          headers: {
            'Idempotency-Key': eventId,
          },
          body: {
            external_event_id: eventId,
            phone_e164: phone,
            agent_id: agentId,
            consent_reference: consentRef,
            name,
            fields: { source: 'dashboard_webhook_tester' },
          },
        },
      );
      setFeedback({
        type: 'success',
        msg: res.duplicate
          ? `Idempotent replay returned existing job ${res.job_id} (${res.status}) — no duplicate call queued.`
          : `Queued instant lead job ${res.job_id}.`,
      });
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Instant lead request failed',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="Instant Leads Webhook"
        description="Idempotent lead ingestion endpoint. Replaying the same external event or Idempotency-Key never creates a duplicate call."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5 bg-[#FAF4EA]">
          <div className="flex items-center gap-2">
            <Webhook className="h-4 w-4 text-[#173F32]" />
            <h2 className="text-base font-semibold text-[#173F32]">Webhook Endpoint & Tester</h2>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] p-3 font-mono text-[11px] text-[#173F32]">
{`POST ${apiBase}/leads/instant
X-Api-Key: csmv_live_...
Idempotency-Key: crm-event-123`}
          </pre>

          <form onSubmit={handleSimulateWebhook} className="mt-4 space-y-3">
            <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />

            <div>
              <label className="block text-xs font-medium text-[#173F32]">
                External Event ID / Idempotency Key
              </label>
              <input
                required
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#173F32]">Published AI Employee</label>
              <select
                required
                value={agentId}
                onChange={(e) => setAgentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-1.5 text-sm"
              >
                {agents.length === 0 ? (
                  <option value="">Publish an AI Employee first</option>
                ) : (
                  agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (v{a.published_version?.version ?? '?'})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#173F32]">Phone (E.164)</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#173F32]">Lead Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-1.5 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#173F32]">Consent Reference</label>
              <input
                required
                value={consentRef}
                onChange={(e) => setConsentRef(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-1.5 text-xs"
              />
            </div>

            <Button type="submit" loading={submitting} disabled={agents.length === 0} className="w-full">
              <Send className="h-4 w-4" />
              Submit Instant Lead Event
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-7">
          <h2 className="text-base font-semibold text-[#173F32]">Ingested Lead Queue</h2>
          {loading ? (
            <LoadingState label="Loading lead queue..." />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : jobs.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="No instant lead events received"
                description="Generate an API key in Settings or submit a test event on the left."
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#DDD6C8] text-xs uppercase text-[#61766B]">
                  <tr>
                    <th className="py-2 pr-3">Event ID</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Attempts</th>
                    <th className="py-2">Last Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE9DF]">
                  {jobs.map((j) => (
                    <tr key={j.job_id}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#173F32]">
                        {j.external_event_id}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={j.status === 'completed' ? 'success' : 'beige'}>{j.status}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{j.attempts}</td>
                      <td className="py-2.5 text-xs text-[#61766B]">{j.last_error ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
