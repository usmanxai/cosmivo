'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Ban, Plus, Search, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusFeedback,
} from '@/components/ui/primitives';
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface ContactRow {
  id: string;
  phone_e164: string;
  name: string;
  source: string;
  consent_valid: boolean;
  suppressed: boolean;
  created_at: string;
}

interface SuppressionRow {
  id: string;
  phone_e164: string;
  scope: string;
  reason: string;
  active: boolean;
  created_at: string;
}

export default function ContactsPage() {
  const { token, activeWorkspace } = useAuth();
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [suppressions, setSuppressions] = useState<SuppressionRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [consentRef, setConsentRef] = useState('');
  const [adding, setAdding] = useState(false);

  const [suppressTarget, setSuppressTarget] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const [ctRes, spRes] = await Promise.all([
        apiFetch<{ items: ContactRow[] }>(`/contacts${qs}`, {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<{ items: SuppressionRow[] }>('/suppressions', {
          token,
          workspaceId: activeWorkspace.id,
        }),
      ]);
      setContacts(ctRes.items);
      setSuppressions(spRes.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load contacts');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, query]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAddContact(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace) return;
    setAdding(true);
    setFeedback(null);
    try {
      await apiFetch('/contacts', {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: {
          phone_e164: phone,
          name,
          source: 'manual',
          consent_purpose: consentRef ? 'outbound_followup' : undefined,
          consent_evidence_ref: consentRef || undefined,
        },
      });
      setPhone('');
      setName('');
      setConsentRef('');
      setFeedback({ type: 'success', msg: 'Contact saved with normalized E.164 phone number.' });
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Failed to save contact',
      });
    } finally {
      setAdding(false);
    }
  }

  async function handleSuppressConfirm() {
    if (!token || !activeWorkspace || !suppressTarget) return;
    try {
      const res = await apiFetch<{ cancelled_queued_calls: number }>('/suppressions', {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: {
          phone_e164: suppressTarget,
          scope: 'all_outbound',
          reason: 'Manual operator suppression',
        },
      });
      setSuppressTarget(null);
      setFeedback({
        type: 'success',
        msg: `Suppressed ${suppressTarget}; cancelled ${res.cancelled_queued_calls} queued calls.`,
      });
      await load();
    } catch (err) {
      setSuppressTarget(null);
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Suppression failed',
      });
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="Contacts, Consents & Suppression"
        description="Central E.164 directory with independent consent evidence and workspace-wide opt-out enforcement."
      />

      <div className="mb-4">
        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4 bg-[#FAF4EA]">
          <h2 className="text-base font-semibold text-[#173F32]">Add Contact & Consent</h2>
          <form onSubmit={handleAddContact} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-[#173F32]">Phone (E.164 or 10-digit IN)</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#173F32]">Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Karthik Reddy"
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#173F32]">Consent Evidence Ref (optional)</label>
              <input
                value={consentRef}
                onChange={(e) => setConsentRef(e.target.value)}
                placeholder="crm_optin_2026_11"
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-xs"
              />
            </div>
            <Button type="submit" loading={adding} className="w-full">
              <Plus className="h-4 w-4" />
              Save Contact
            </Button>
          </form>

          <div className="mt-6 border-t border-[#DDD6C8] pt-4">
            <h3 className="text-sm font-semibold text-[#173F32]">Active Suppressions ({suppressions.filter((s) => s.active).length})</h3>
            <ul className="mt-2 space-y-2 text-xs">
              {suppressions
                .filter((s) => s.active)
                .slice(0, 6)
                .map((s) => (
                  <li key={s.id} className="flex items-center justify-between rounded bg-[#FFFFFF] px-2.5 py-1.5 border border-[#DDD6C8]">
                    <span className="font-mono text-[#8C2318]">{s.phone_e164}</span>
                    <span className="text-[#61766B]">{s.scope}</span>
                  </li>
                ))}
            </ul>
          </div>
        </Card>

        <div className="lg:col-span-8 space-y-4">
          <Card className="flex items-center gap-2">
            <Search className="h-4 w-4 text-[#61766B]" />
            <input
              aria-label="Search contacts"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by phone or name..."
              className="flex-1 bg-transparent text-sm outline-none"
            />
          </Card>

          {loading ? (
            <LoadingState label="Loading contacts..." />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : contacts.length === 0 ? (
            <EmptyState
              showBrand
              title="No contacts yet"
              description="Add a contact on the left or import contacts through a CSV Campaign."
            />
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#DDD6C8] text-xs uppercase text-[#61766B]">
                    <tr>
                      <th className="py-2 pr-3">Contact</th>
                      <th className="py-2 pr-3">Source</th>
                      <th className="py-2 pr-3">Consent</th>
                      <th className="py-2 pr-3">Suppression</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE9DF]">
                    {contacts.map((ct) => (
                      <tr key={ct.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#173F32]">{ct.name || 'Unnamed'}</div>
                          <div className="font-mono text-xs text-[#61766B]">{ct.phone_e164}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-[#4E5E55]">{ct.source}</td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={ct.consent_valid ? 'success' : 'warning'}>
                            {ct.consent_valid ? (
                              <>
                                <ShieldCheck className="h-3 w-3" />
                                Granted
                              </>
                            ) : (
                              'Missing'
                            )}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3">
                          {ct.suppressed ? (
                            <Badge tone="danger">Suppressed</Badge>
                          ) : (
                            <Badge tone="neutral">Eligible</Badge>
                          )}
                        </td>
                        <td className="py-2.5">
                          {!ct.suppressed ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSuppressTarget(ct.phone_e164)}
                            >
                              <Ban className="h-3.5 w-3.5 text-[#8C2318]" />
                              Suppress
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={suppressTarget !== null}
        title="Suppress phone number?"
        description={`Adding ${suppressTarget} to central suppression blocks all future outbound calls across campaigns and instant leads.`}
        confirmLabel="Suppress Number"
        destructive
        onConfirm={handleSuppressConfirm}
        onCancel={() => setSuppressTarget(null)}
      />
    </AppShell>
  );
}
