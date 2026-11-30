'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { Agent } from '@cosmivo/types';
import { PhoneOutgoing } from 'lucide-react';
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
import { ApiClientError, apiFetch, formatPaiseToInr } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface CallRow {
  id: string;
  contact_name: string | null;
  contact_phone: string | null;
  agent_name: string | null;
  agent_version_number: number | null;
  direction: string;
  status: string;
  failure_reason: string | null;
  disposition: string;
  review_required: boolean;
  billable_seconds: number;
  charge_paise: number;
  created_at: string;
}

export default function CallsPage() {
  const { token, activeWorkspace } = useAuth();
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [directionFilter, setDirectionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showPlaceCall, setShowPlaceCall] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [phone, setPhone] = useState('+91');
  const [contactName, setContactName] = useState('');
  const [consentRef, setConsentRef] = useState('');
  const [placing, setPlacing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: '50' });
      if (directionFilter) qs.set('direction', directionFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const [callsRes, agRes] = await Promise.all([
        apiFetch<{ items: CallRow[] }>(`/calls?${qs.toString()}`, {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<{ items: Agent[] }>('/agents?status=published', {
          token,
          workspaceId: activeWorkspace.id,
        }),
      ]);
      setCalls(callsRes.items);
      setAgents(agRes.items);
      if (agRes.items[0] && !selectedAgentId) {
        setSelectedAgentId(agRes.items[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load call records.');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, directionFilter, statusFilter, selectedAgentId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handlePlaceCall(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace) return;
    setFeedback(null);
    setPlacing(true);
    try {
      const created = await apiFetch<CallRow>('/calls', {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: {
          agent_id: selectedAgentId,
          phone_e164: phone,
          contact_name: contactName,
          consent_purpose: 'approved_outbound_pilot',
          consent_evidence_ref: consentRef,
        },
      });
      setFeedback({
        type: 'success',
        msg: `Outbound call queued/dispatched (${created.status}).`,
      });
      setShowPlaceCall(false);
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Dispatch gate blocked call.',
      });
    } finally {
      setPlacing(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="Conversations & Call Records"
        description="Inspect browser voice tests and outbound calls, including version snapshots, transcripts, outcomes, and charges."
        actions={
          <Button size="sm" onClick={() => setShowPlaceCall((p) => !p)}>
            <PhoneOutgoing className="h-4 w-4" />
            Approved Outbound Call
          </Button>
        }
      />

      <div className="mb-4">
        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />
      </div>

      {showPlaceCall ? (
        <Card className="mb-6 bg-[#FAF4EA]">
          <h2 className="text-base font-semibold text-[#173F32]">
            Place Approved Outbound Call (Mandatory Dispatch Gate)
          </h2>
          <p className="mt-1 text-xs text-[#4E5E55]">
            Requires published AI Employee, E.164 number, consent evidence, no suppression, active calling window, and available INR wallet balance.
          </p>
          <form onSubmit={handlePlaceCall} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-[#173F32]">Published AI Employee</label>
              <select
                required
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              >
                {agents.length === 0 ? (
                  <option value="">No published AI Employees available</option>
                ) : (
                  agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (v{a.published_version?.version ?? '?'})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-[#173F32]">Contact Phone (E.164)</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#173F32]">Contact Name</label>
              <input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Rohan Verma"
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#173F32]">Consent Evidence Reference</label>
              <input
                required
                value={consentRef}
                onChange={(e) => setConsentRef(e.target.value)}
                placeholder="crm_webform_2026_11_29"
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowPlaceCall(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={placing} disabled={agents.length === 0}>
                Evaluate Gate & Dispatch
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card className="mb-5 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by direction"
          value={directionFilter}
          onChange={(e) => setDirectionFilter(e.target.value)}
          className="h-9 rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 text-sm"
        >
          <option value="">All directions</option>
          <option value="browser_test">Browser Tests</option>
          <option value="outbound">Outbound PSTN</option>
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 text-sm"
        >
          <option value="">All statuses</option>
          <option value="completed">completed</option>
          <option value="dialing">dialing</option>
          <option value="blocked">blocked</option>
          <option value="failed">failed</option>
        </select>
      </Card>

      {loading ? (
        <LoadingState label="Loading conversation records..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : calls.length === 0 ? (
        <EmptyState
          showBrand
          title="No matching calls found"
          description="Test an AI Employee in Browser Studio or queue an approved outbound call."
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#DDD6C8] text-xs uppercase text-[#61766B]">
                <tr>
                  <th className="py-2 pr-3">AI Employee / Version</th>
                  <th className="py-2 pr-3">Contact</th>
                  <th className="py-2 pr-3">Direction</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Outcome</th>
                  <th className="py-2 pr-3">Duration</th>
                  <th className="py-2">Charge</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE9DF]">
                {calls.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAF4EA]/70">
                    <td className="py-3 pr-3">
                      <Link href={`/calls/${c.id}`} className="font-medium text-[#173F32] hover:underline">
                        {c.agent_name ?? 'AI Employee'} v{c.agent_version_number ?? '?'}
                      </Link>
                      <div className="font-mono text-[11px] text-[#61766B]">{c.id.slice(0, 8)}...</div>
                    </td>
                    <td className="py-3 pr-3 text-xs">
                      {c.contact_phone ? (
                        <div>
                          <div className="font-medium text-[#173F32]">{c.contact_name || 'Contact'}</div>
                          <div className="font-mono text-[#61766B]">{c.contact_phone}</div>
                        </div>
                      ) : (
                        <span className="text-[#61766B]">Browser Microphone</span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <Badge tone={c.direction === 'browser_test' ? 'beige' : 'sage'}>
                        {c.direction}
                      </Badge>
                    </td>
                    <td className="py-3 pr-3">
                      <Badge
                        tone={
                          c.status === 'completed'
                            ? 'success'
                            : c.status === 'blocked' || c.status === 'failed'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {c.status}
                      </Badge>
                      {c.failure_reason ? (
                        <div className="mt-0.5 text-[11px] text-[#8C2318]">{c.failure_reason}</div>
                      ) : null}
                    </td>
                    <td className="py-3 pr-3">
                      <span className="capitalize">{c.disposition.replaceAll('_', ' ')}</span>
                      {c.review_required ? (
                        <div className="mt-0.5">
                          <Badge tone="warning">Review</Badge>
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs">{c.billable_seconds}s</td>
                    <td className="py-3 font-mono text-xs">{formatPaiseToInr(c.charge_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </AppShell>
  );
}
