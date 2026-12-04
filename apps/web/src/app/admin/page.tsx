'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Coins, ShieldAlert } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusFeedback,
} from '@/components/ui/primitives';
import { ApiClientError, apiFetch, formatPaiseToInr } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface AdminWorkspace {
  id: string;
  name: string;
  status: string;
  timezone: string;
  available_paise: number;
  reserved_paise: number;
}

interface ProviderHealthItem {
  configured?: string;
  mode?: string;
  has_credentials?: boolean;
  supabase_configured?: boolean;
}

interface AuditEntry {
  id: string;
  workspace_id: string;
  action: string;
  resource_type: string;
  created_at: string;
}

export default function PlatformAdminPage() {
  const { token, user } = useAuth();
  const [workspaces, setWorkspaces] = useState<AdminWorkspace[]>([]);
  const [health, setHealth] = useState<Record<string, ProviderHealthItem> | null>(null);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; denied: boolean } | null>(null);

  const [grantWorkspaceId, setGrantWorkspaceId] = useState('');
  const [grantAmountRupees, setGrantAmountRupees] = useState('500');
  const [grantRef, setGrantRef] = useState('Pilot verified manual grant');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [ws, ph, au] = await Promise.all([
        apiFetch<{ items: AdminWorkspace[] }>('/admin/workspaces', { token }),
        apiFetch<Record<string, ProviderHealthItem>>('/admin/provider-health', { token }),
        apiFetch<{ items: AuditEntry[] }>('/admin/audit-logs?limit=25', { token }),
      ]);
      setWorkspaces(ws.items);
      setHealth(ph);
      setAudits(au.items);
      if (ws.items[0] && !grantWorkspaceId) setGrantWorkspaceId(ws.items[0].id);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ message: err.message, denied: err.status === 403 });
      } else {
        setError({ message: 'Failed to load platform admin console.', denied: false });
      }
    } finally {
      setLoading(false);
    }
  }, [token, grantWorkspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreditGrant(e: FormEvent) {
    e.preventDefault();
    if (!token || !grantWorkspaceId) return;
    setFeedback(null);
    const amountPaise = Math.round(Number(grantAmountRupees) * 100);
    try {
      await apiFetch(`/admin/workspaces/${grantWorkspaceId}/wallet-adjustments`, {
        method: 'POST',
        token,
        body: { amount_paise: amountPaise, reference: grantRef },
      });
      setFeedback({ type: 'success', msg: `Credited ${formatPaiseToInr(amountPaise)} to workspace.` });
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Credit grant failed',
      });
    }
  }

  async function toggleSuspend(ws: AdminWorkspace) {
    if (!token) return;
    const endpoint =
      ws.status === 'suspended'
        ? `/admin/workspaces/${ws.id}/unsuspend`
        : `/admin/workspaces/${ws.id}/suspend`;
    try {
      await apiFetch(endpoint, {
        method: 'POST',
        token,
        body: ws.status === 'suspended' ? undefined : { reason: 'Platform admin operational suspension' },
      });
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Status update failed',
      });
    }
  }

  if (user && !user.is_platform_admin) {
    return (
      <AppShell>
        <ErrorState
          permissionDenied
          message="Restricted to Cosmivo Platform Administrators."
        />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageHeader
        title="Platform Admin Console"
        description="Audited operator surface for workspace suspension, verified manual INR credit grants, and provider health."
      />

      <div className="mb-4">
        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />
      </div>

      {loading ? (
        <LoadingState label="Loading platform diagnostics..." />
      ) : error ? (
        <ErrorState message={error.message} permissionDenied={error.denied} onRetry={load} />
      ) : (
        <div className="space-y-6">
          {health ? (
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {Object.entries(health).map(([k, info]) => {
                const ready = Boolean(info.has_credentials ?? info.supabase_configured ?? info.mode === 'supabase');
                return (
                  <Card key={k} className="bg-[#FAF4EA]">
                    <div className="text-xs font-semibold uppercase text-[#61766B]">{k}</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#173F32]">
                      {info.configured ?? info.mode ?? '-'}
                    </div>
                    <Badge tone={ready ? 'success' : 'beige'} className="mt-2">
                      {ready ? 'Configured' : 'Dev/Mock'}
                    </Badge>
                  </Card>
                );
              })}
            </div>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-4">
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-[#173F32]" />
                <h2 className="text-base font-semibold text-[#173F32]">Grant Pilot Credits</h2>
              </div>
              <form onSubmit={handleCreditGrant} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#173F32]">Workspace</label>
                  <select
                    value={grantWorkspaceId}
                    onChange={(e) => setGrantWorkspaceId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name} ({formatPaiseToInr(ws.available_paise)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#173F32]">Amount (INR)</label>
                  <input
                    type="number"
                    min={1}
                    max={50000}
                    value={grantAmountRupees}
                    onChange={(e) => setGrantAmountRupees(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#173F32]">Audit Reference</label>
                  <input
                    required
                    value={grantRef}
                    onChange={(e) => setGrantRef(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <Button type="submit" className="w-full">
                  Grant Verified Credits
                </Button>
              </form>
            </Card>

            <Card className="lg:col-span-8">
              <h2 className="text-base font-semibold text-[#173F32]">Workspaces</h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#DDD6C8] text-xs uppercase text-[#61766B]">
                    <tr>
                      <th className="py-2 pr-3">Workspace</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Available</th>
                      <th className="py-2">Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE9DF]">
                    {workspaces.map((ws) => (
                      <tr key={ws.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#173F32]">{ws.name}</div>
                          <div className="font-mono text-[11px] text-[#61766B]">{ws.id}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={ws.status === 'active' ? 'success' : 'danger'}>{ws.status}</Badge>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs">
                          {formatPaiseToInr(ws.available_paise)}
                        </td>
                        <td className="py-2.5">
                          <Button
                            size="sm"
                            variant={ws.status === 'suspended' ? 'outline' : 'danger'}
                            onClick={() => toggleSuspend(ws)}
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {ws.status === 'suspended' ? 'Unsuspend' : 'Suspend'}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <Card>
            <h2 className="text-base font-semibold text-[#173F32]">Recent Privileged &amp; Workspace Audit Logs</h2>
            <div className="mt-3 max-h-64 overflow-y-auto text-xs">
              <table className="w-full text-left">
                <thead className="border-b border-[#DDD6C8] uppercase text-[#61766B]">
                  <tr>
                    <th className="py-1.5 pr-3">Action</th>
                    <th className="py-1.5 pr-3">Resource</th>
                    <th className="py-1.5 pr-3">Workspace</th>
                    <th className="py-1.5">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE9DF]">
                  {audits.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-mono text-[#173F32]">{a.action}</td>
                      <td className="py-2 pr-3">{a.resource_type}</td>
                      <td className="py-2 pr-3 font-mono text-[#61766B]">{a.workspace_id.slice(0, 8)}...</td>
                      <td className="py-2 text-[#61766B]">{new Date(a.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
