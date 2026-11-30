'use client';

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Agent } from '@cosmivo/types';
import { ArrowRight, FileSpreadsheet, Plus } from 'lucide-react';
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

interface CampaignRow {
  id: string;
  name: string;
  agent_version_number: number | null;
  status: string;
  eligible_count: number;
  estimated_max_cost_paise: number;
  state_counts: Record<string, number>;
  created_at: string;
}

interface ImportReport {
  added_eligible: number;
  excluded_suppressed: number;
  excluded_no_consent: number;
  duplicate_rows: number;
  invalid_rows: Array<{ row: number; raw_phone: string; error: string }>;
}

const SAMPLE_CSV = `phone,name,consent_ref
+919876543210,Ananya Rao,webform_2026_01
+919811122233,Vikram Nair,webform_2026_02`;

export default function CampaignsPage() {
  const router = useRouter();
  const { token, activeWorkspace } = useAuth();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [name, setName] = useState('');
  const [agentId, setAgentId] = useState('');
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [phoneCol, setPhoneCol] = useState('phone');
  const [nameCol, setNameCol] = useState('name');
  const [consentCol, setConsentCol] = useState('consent_ref');
  const [grantConsent, setGrantConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<{ campaignId: string; report: ImportReport } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [cpRes, agRes] = await Promise.all([
        apiFetch<{ items: CampaignRow[] }>('/campaigns', {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<{ items: Agent[] }>('/agents?status=published', {
          token,
          workspaceId: activeWorkspace.id,
        }),
      ]);
      setCampaigns(cpRes.items);
      setAgents(agRes.items);
      if (agRes.items[0] && !agentId) setAgentId(agRes.items[0].id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load campaigns');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, agentId]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleCsvFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCsvText(reader.result);
    };
    reader.readAsText(file);
  }

  async function handleCreateAndValidate(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace) return;
    setSubmitting(true);
    setFeedback(null);
    setReport(null);
    try {
      const camp = await apiFetch<CampaignRow>('/campaigns', {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: { name, agent_id: agentId },
      });
      const imp = await apiFetch<ImportReport>(`/campaigns/${camp.id}/contacts`, {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: {
          csv_text: csvText,
          column_mapping: { phone: phoneCol, name: nameCol, consent_ref: consentCol },
          grant_consent_from_csv: grantConsent,
        },
      });
      setReport({ campaignId: camp.id, report: imp });
      setFeedback({
        type: 'success',
        msg: `Draft campaign created: ${imp.added_eligible} eligible, ${imp.excluded_suppressed} suppressed, ${imp.invalid_rows.length} invalid rows.`,
      });
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Failed to create campaign',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="CSV Campaigns"
        description="Upload consented contacts, validate E.164 & suppressions, preview max wallet impact, and manage campaign execution."
        actions={
          <Button size="sm" onClick={() => setWizardOpen((p) => !p)}>
            <Plus className="h-4 w-4" />
            New CSV Campaign
          </Button>
        }
      />

      <div className="mb-4">
        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />
      </div>

      {wizardOpen ? (
        <Card className="mb-6 bg-[#FAF4EA]">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#173F32]" />
            <h2 className="text-base font-semibold text-[#173F32]">CSV Campaign Wizard</h2>
          </div>

          <form onSubmit={handleCreateAndValidate} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-[#173F32]">Campaign Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="November Solar Callback Batch"
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#173F32]">Published AI Employee</label>
                <select
                  required
                  value={agentId}
                  onChange={(e) => setAgentId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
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
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[#173F32]">Phone Column</label>
                <input
                  value={phoneCol}
                  onChange={(e) => setPhoneCol(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#173F32]">Name Column</label>
                <input
                  value={nameCol}
                  onChange={(e) => setNameCol(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#173F32]">Consent Ref Column</label>
                <input
                  value={consentCol}
                  onChange={(e) => setConsentCol(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-sm font-medium text-[#173F32]">CSV Contacts</label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileUpload}
                  className="text-xs text-[#4E5E55]"
                />
              </div>
              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] p-3 font-mono text-xs"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#173F32]">
              <input
                type="checkbox"
                checked={grantConsent}
                onChange={(e) => setGrantConsent(e.target.checked)}
              />
              Record consent evidence from mapped consent column for new contacts
            </label>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setWizardOpen(false)}>
                Close
              </Button>
              <Button type="submit" loading={submitting} disabled={agents.length === 0}>
                Validate CSV & Preview Cost
              </Button>
            </div>
          </form>

          {report ? (
            <div className="mt-4 rounded-xl border border-[#BDDAC8] bg-[#FFFFFF] p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#173F32]">Validation Summary</span>
                <Button size="sm" onClick={() => router.push(`/campaigns/${report.campaignId}`)}>
                  Review Cost & Launch →
                </Button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-4 text-xs">
                <div>Eligible: <strong>{report.report.added_eligible}</strong></div>
                <div>Suppressed: <strong>{report.report.excluded_suppressed}</strong></div>
                <div>No Consent: <strong>{report.report.excluded_no_consent}</strong></div>
                <div>Duplicates: <strong>{report.report.duplicate_rows}</strong></div>
              </div>
              {report.report.invalid_rows.length > 0 ? (
                <div className="mt-2 text-xs text-[#8C2318]">
                  Invalid rows: {report.report.invalid_rows.map((r) => `Row ${r.row} (${r.error})`).join('; ')}
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      {loading ? (
        <LoadingState label="Loading campaigns..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : campaigns.length === 0 ? (
        <EmptyState
          showBrand
          title="No campaigns created yet"
          description="Use the CSV Campaign Wizard to import consented leads, verify suppression rules, and review maximum estimated wallet impact before launching."
          action={<Button onClick={() => setWizardOpen(true)}>Create CSV Campaign</Button>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {campaigns.map((c) => (
            <Card key={c.id} className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-[#173F32]">{c.name}</h3>
                  <Badge
                    tone={
                      c.status === 'running'
                        ? 'success'
                        : c.status === 'paused'
                          ? 'warning'
                          : c.status === 'canceled' || c.status === 'failed'
                            ? 'danger'
                            : 'beige'
                    }
                  >
                    {c.status}
                  </Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#4E5E55]">
                  <div>Eligible queued: <strong className="text-[#173F32]">{c.eligible_count}</strong></div>
                  <div>Max est. cost: <strong className="text-[#173F32]">{formatPaiseToInr(c.estimated_max_cost_paise)}</strong></div>
                </div>
              </div>
              <div className="mt-4 border-t border-[#EDE9DF] pt-3">
                <Link
                  href={`/campaigns/${c.id}`}
                  className="inline-flex items-center gap-1 text-sm font-medium text-[#173F32] hover:underline"
                >
                  Inspect & Control Campaign
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}
