'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2 } from 'lucide-react';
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
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  revoked_at: string | null;
  created_at: string;
}

interface MemberRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  status: string;
}

export default function SettingsPage() {
  const { token, activeWorkspace, refreshMe } = useAuth();
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [windowStart, setWindowStart] = useState('09:00');
  const [windowEnd, setWindowEnd] = useState('21:00');
  const [recordingEnabled, setRecordingEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState(90);

  const [keyName, setKeyName] = useState('');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    setWindowStart(activeWorkspace.settings.calling_window_start ?? '09:00');
    setWindowEnd(activeWorkspace.settings.calling_window_end ?? '21:00');
    setRecordingEnabled(Boolean(activeWorkspace.settings.recording_enabled));
    setRetentionDays(Number(activeWorkspace.settings.retention_transcripts_days ?? 90));
    try {
      const [memRes, keyRes] = await Promise.all([
        apiFetch<{ items: MemberRow[] }>('/workspaces/members', {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<{ items: ApiKeyRow[] }>('/settings/api-keys', {
          token,
          workspaceId: activeWorkspace.id,
        }).catch(() => ({ items: [] })),
      ]);
      setMembers(memRes.items);
      setKeys(keyRes.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load settings');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSaveCompliance(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace) return;
    setFeedback(null);
    try {
      await apiFetch('/workspaces/current', {
        method: 'PATCH',
        token,
        workspaceId: activeWorkspace.id,
        body: {
          calling_window_start: windowStart,
          calling_window_end: windowEnd,
          recording_enabled: recordingEnabled,
          retention_transcripts_days: retentionDays,
        },
      });
      await refreshMe();
      setFeedback({ type: 'success', msg: 'Workspace compliance & calling window settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Failed to save settings',
      });
    }
  }

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace || !keyName.trim()) return;
    setFeedback(null);
    try {
      const res = await apiFetch<{ secret: string }>('/settings/api-keys', {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: { name: keyName.trim(), scopes: ['leads:write'] },
      });
      setRevealedSecret(res.secret);
      setKeyName('');
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Could not create API key',
      });
    }
  }

  async function handleRevokeKey() {
    if (!token || !activeWorkspace || !revokeId) return;
    try {
      await apiFetch(`/settings/api-keys/${revokeId}`, {
        method: 'DELETE',
        token,
        workspaceId: activeWorkspace.id,
      });
      setRevokeId(null);
      setFeedback({ type: 'success', msg: 'API key revoked immediately.' });
      await load();
    } catch (err) {
      setRevokeId(null);
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Failed to revoke key',
      });
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="Workspace Settings & Privacy"
        description="Calling windows, retention defaults, team memberships, and scoped Instant Lead integration keys."
      />

      <div className="mb-4">
        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />
      </div>

      {loading ? (
        <LoadingState label="Loading settings..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Compliance & Calling Window */}
          <Card className="lg:col-span-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#173F32]" />
              <h2 className="text-base font-semibold text-[#173F32]">
                Calling Window & Retention Policy
              </h2>
            </div>
            <form onSubmit={handleSaveCompliance} className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#173F32]">Window Start (24h)</label>
                  <input
                    value={windowStart}
                    onChange={(e) => setWindowStart(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#173F32]">Window End (24h)</label>
                  <input
                    value={windowEnd}
                    onChange={(e) => setWindowEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#173F32]">
                  Transcript Retention (days)
                </label>
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-[#173F32]">
                <input
                  type="checkbox"
                  checked={recordingEnabled}
                  onChange={(e) => setRecordingEnabled(e.target.checked)}
                />
                Enable audio recording when lawful (pilot default off)
              </label>
              <Button type="submit" size="sm">Save Compliance Settings</Button>
            </form>

            <div className="mt-6 border-t border-[#DDD6C8] pt-4">
              <h3 className="text-sm font-semibold text-[#173F32]">Workspace Members</h3>
              <ul className="mt-2 space-y-2 text-sm">
                {members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between rounded-lg border border-[#EDE9DF] px-3 py-2">
                    <div>
                      <div className="font-medium text-[#173F32]">{m.full_name || m.email}</div>
                      <div className="text-xs text-[#61766B]">{m.email}</div>
                    </div>
                    <Badge tone="beige">{m.role}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          {/* Scoped API Keys */}
          <Card className="lg:col-span-6 bg-[#FAF4EA]">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#173F32]" />
              <h2 className="text-base font-semibold text-[#173F32]">
                Integration API Keys (Instant Leads)
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#4E5E55]">
              Secrets are displayed once upon generation and stored solely as SHA-256 hashes.
            </p>

            {revealedSecret ? (
              <div className="mt-3 rounded-lg border border-[#BDDAC8] bg-[#E6F2EB] p-3 text-xs text-[#173F32]">
                <div className="font-semibold">Copy your new API key now (shown once):</div>
                <div className="mt-1 break-all font-mono font-bold">{revealedSecret}</div>
              </div>
            ) : null}

            <form onSubmit={handleCreateKey} className="mt-4 flex gap-2">
              <input
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="CRM Instant Lead Key"
                className="flex-1 rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
              <Button type="submit" size="sm">
                <Plus className="h-4 w-4" />
                Generate Key
              </Button>
            </form>

            <div className="mt-4 space-y-2">
              {keys.map((k) => (
                <div
                  key={k.id}
                  className="flex items-center justify-between rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
                >
                  <div>
                    <div className="font-medium text-[#173F32]">{k.name}</div>
                    <div className="font-mono text-xs text-[#61766B]">
                      {k.prefix}... · {k.scopes.join(', ')}
                    </div>
                  </div>
                  {k.revoked_at ? (
                    <Badge tone="danger">Revoked</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Revoke API key"
                      onClick={() => setRevokeId(k.id)}
                    >
                      <Trash2 className="h-4 w-4 text-[#8C2318]" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={revokeId !== null}
        title="Revoke API key?"
        description="External webhooks using this key will immediately receive 401 Unauthorized."
        confirmLabel="Revoke Key"
        destructive
        onConfirm={handleRevokeKey}
        onCancel={() => setRevokeId(null)}
      />
    </AppShell>
  );
}
