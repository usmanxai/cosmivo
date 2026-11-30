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

interface AdminTenant {
  id: string;
  name: string;
  status: string;
  timezone: string;
  available_paise: number;
  reserved_paise: number;
}

interface ProviderHealth {
  stt: { configured: string; has_credentials: boolean };
  llm: { configured: string; has_credentials: boolean };
  tts: { configured: string; has_credentials: boolean };
  telephony: { configured: string; allow_live_pstn: boolean; has_credentials: boolean };
}

interface AuditEntry {
  id: string;
  tenant_id: string;
  action: string;
  resource_type: string;
  created_at: string;
}

export default function PlatformAdminPage() {
  const { token, user } = useAuth();
  const [tenants, setTenants] = useState<AdminTenant[]>([]);
  const [health, setHealth] = useState<ProviderHealth | null>(null);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; denied: boolean } | null>(null);

  const [grantTenantId, setGrantTenantId] = useState('');
  const [grantAmountRupees, setGrantAmountRupees] = useState('500');
  const [grantRef, setGrantRef] = useState('Pilot verified manual grant');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [tn, ph, au] = await Promise.all([
        apiFetch<{ items: AdminTenant[] }>('/admin/tenants', { token }),
        apiFetch<ProviderHealth>('/admin/provider-health', { token }),
        apiFetch<{ items: AuditEntry[] }>('/admin/audit-logs?limit=25', { token }),
      ]);
      setTenants(tn.items);
      setHealth(ph);
      setAudits(au.items);
      if (tn.items[0] && !grantTenantId) setGrantTenantId(tn.items[0].id);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ message: err.message, denied: err.status === 403 });
      } else {
        setError({ message: 'Failed to load platform admin console.', denied: false });
      }
    } finally {
      setLoading(false);
    }
  }, [token, grantTenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreditGrant(e: FormEvent) {
    e.preventDefault();
    if (!token || !grantTenantId) return;
    setFeedback(null);
    const amountPaise = Math.round(Number(grantAmountRupees) * 100);
    try {
      await apiFetch(`/admin/tenants/${grantTenantId}/wallet-adjustments`, {
        method: 'POST',
        token,
        body: { amount_paise: amountPaise, reference: grantRef },
      });
      setFeedback({ type: 'success', msg: `Credited ${formatPaiseToInr(amountPaise)} to tenant.` });
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Credit grant failed',
      });
    }
  }

  async function toggleSuspend(tenant: AdminTenant) {
    if (!token) return;
    const endpoint =
      tenant.status === 'suspended'
        ? `/admin/tenants/${tenant.id}/unsuspend`
        : `/admin/tenants/${tenant.id}/suspend`;
    try {
      await apiFetch(endpoint, {
        method: 'POST',
        token,
        body: tenant.status === 'suspended' ? undefined : { reason: 'Platform admin operational suspension' },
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
        description="Audited operator surface for tenant suspension, verified manual INR credit grants, and provider health."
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
          {/* Provider Health */}
          {health ? (
            <div className="grid gap-4 sm:grid-cols-4">
              {Object.entries(health).map(([k, info]) => (
                <Card key={k} className="bg-[#FAF4EA]">
                  <div className="text-xs font-semibold uppercase text-[#61766B]">{k}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#173F32]">
                    {info.configured}
                  </div>
                  <Badge tone={info.has_credentials ? 'success' : 'beige'} className="mt-2">
                    {info.has_credentials ? 'Credentials present' : 'Dev/Mock mode'}
                  </Badge>
                </Card>
              ))}
            </div>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Manual Credit Grant */}
            <Card className="lg:col-span-4">
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-[#173F32]" />
                <h2 className="text-base font-semibold text-[#173F32]">Grant Pilot Credits</h2>
              </div>
              <form onSubmit={handleCreditGrant} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#173F32]">Tenant Workspace</label>
                  <select
                    value={grantTenantId}
                    onChange={(e) => setGrantTenantId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({formatPaiseToInr(t.available_paise)})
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

            {/* Tenants */}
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
                    {tenants.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#173F32]">{t.name}</div>
                          <div className="font-mono text-[11px] text-[#61766B]">{t.id}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={t.status === 'active' ? 'success' : 'danger'}>{t.status}</Badge>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs">
                          {formatPaiseToInr(t.available_paise)}
                        </td>
                        <td className="py-2.5">
                          <Button
                            size="sm"
                            variant={t.status === 'suspended' ? 'outline' : 'danger'}
                            onClick={() => toggleSuspend(t)}
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {t.status === 'suspended' ? 'Unsuspend' : 'Suspend'}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {/* Audit Logs */}
          <Card>
            <h2 className="text-base font-semibold text-[#173F32]">Recent Privileged & Tenant Audit Logs</h2>
            <div className="mt-3 max-h-64 overflow-y-auto text-xs">
              <table className="w-full text-left">
                <thead className="border-b border-[#DDD6C8] uppercase text-[#61766B]">
                  <tr>
                    <th className="py-1.5 pr-3">Action</th>
                    <th className="py-1.5 pr-3">Resource</th>
                    <th className="py-1.5 pr-3">Tenant</th>
                    <th className="py-1.5">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE9DF]">
                  {audits.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-mono text-[#173F32]">{a.action}</td>
                      <td className="py-2 pr-3">{a.resource_type}</td>
                      <td className="py-2 pr-3 font-mono text-[#61766B]">{a.tenant_id.slice(0, 8)}...</td>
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
