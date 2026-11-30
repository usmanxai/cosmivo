'use client';

import { useCallback, useEffect, useState } from 'react';
import { Coins, Lock } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from '@/components/ui/primitives';
import { ApiClientError, apiFetch, formatPaiseToInr } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface WalletInfo {
  id: string;
  currency: string;
  available_paise: number;
  reserved_paise: number;
  rate_paise_per_minute: number;
  billing_mode: string;
}

interface LedgerRow {
  id: string;
  call_id: string | null;
  type: string;
  amount_paise: number;
  idempotency_key: string;
  reference: string;
  created_at: string;
}

export default function UsageLedgerPage() {
  const { token, activeWorkspace } = useAuth();
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [wl, lg] = await Promise.all([
        apiFetch<WalletInfo>('/wallet', { token, workspaceId: activeWorkspace.id }),
        apiFetch<{ items: LedgerRow[] }>('/ledger?limit=50', {
          token,
          workspaceId: activeWorkspace.id,
        }),
      ]);
      setWallet(wl);
      setLedger(lg.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load wallet & ledger');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell>
      <PageHeader
        title="Usage & Prepaid Credits"
        description="Append-only integer paise ledger. Browser testing never consumes credits; outbound calls reserve max cost before dialing and settle connected seconds pro-rata."
      />

      {loading ? (
        <LoadingState label="Loading wallet & append-only ledger..." />
      ) : error || !wallet ? (
        <ErrorState message={error ?? 'Wallet unavailable'} onRetry={load} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="bg-[#173F32] text-[#FFFFFF]">
              <div className="flex items-center justify-between text-xs uppercase tracking-wider text-[#F3E6D2]">
                <span>Available Balance</span>
                <Coins className="h-4 w-4" />
              </div>
              <div className="mt-2 text-3xl font-bold">
                {formatPaiseToInr(wallet.available_paise)}
              </div>
              <div className="mt-1 text-xs text-[#E6EFEA]">
                {wallet.available_paise} paise ({wallet.currency})
              </div>
            </Card>

            <Card className="bg-[#FAF4EA]">
              <div className="text-xs uppercase tracking-wider text-[#61766B]">
                Reserved (Active / Queued)
              </div>
              <div className="mt-2 text-2xl font-bold text-[#173F32]">
                {formatPaiseToInr(wallet.reserved_paise)}
              </div>
              <div className="mt-1 text-xs text-[#4E5E55]">
                Released automatically if calls do not connect
              </div>
            </Card>

            <Card>
              <div className="flex items-center justify-between text-xs uppercase tracking-wider text-[#61766B]">
                <span>Self-Service Top-Up</span>
                <Lock className="h-4 w-4 text-[#61766B]" />
              </div>
              <div className="mt-2 text-sm font-semibold text-[#173F32]">
                Manual Pilot Credits Only (P0)
              </div>
              <p className="mt-1 text-xs text-[#4E5E55]">
                Razorpay self-service orders & GST invoices unlock in P1. Current rate:{' '}
                <span className="font-mono">{formatPaiseToInr(wallet.rate_paise_per_minute)}/min</span>.
              </p>
            </Card>
          </div>

          <Card>
            <h2 className="text-base font-semibold text-[#173F32]">Immutable Ledger History</h2>
            {ledger.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No ledger entries yet"
                  description="Manual credit grants from a platform admin and outbound call reservations/settlements appear here."
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#DDD6C8] text-xs uppercase text-[#61766B]">
                    <tr>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Reference</th>
                      <th className="py-2">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE9DF]">
                    {ledger.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-3">
                          <Badge
                            tone={
                              row.type === 'credit_grant' || row.type === 'release'
                                ? 'success'
                                : row.type === 'reserve'
                                  ? 'beige'
                                  : 'sage'
                            }
                          >
                            {row.type}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-[#173F32]">
                          {formatPaiseToInr(row.amount_paise)}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-[#4E5E55]">{row.reference}</td>
                        <td className="py-2.5 font-mono text-[11px] text-[#61766B]">
                          {new Date(row.created_at).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </AppShell>
  );
}
