'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Agent, SupportedLocale, VoicePreset } from '@cosmivo/types';
import { ArrowRight, Bot, Plus } from 'lucide-react';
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
import { ApiClientError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export default function AgentsListPage() {
  const router = useRouter();
  const { token, activeWorkspace } = useAuth();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [voices, setVoices] = useState<VoicePreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('Consented lead qualification');
  const [locale, setLocale] = useState<SupportedLocale>('en-IN');
  const [voiceId, setVoiceId] = useState('sarvam-meera-en');
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [agRes, vcRes] = await Promise.all([
        apiFetch<{ items: Agent[] }>('/agents', { token, workspaceId: activeWorkspace.id }),
        apiFetch<{ items: VoicePreset[] }>('/voices', { token, workspaceId: activeWorkspace.id }),
      ]);
      setAgents(agRes.items);
      setVoices(vcRes.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load AI Employees.');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace]);

  useEffect(() => {
    void load();
  }, [load]);

  const matchingVoices = voices.filter((v) => v.locale === locale);

  function handleLocaleChange(next: SupportedLocale) {
    setLocale(next);
    const firstMatch = voices.find((v) => v.locale === next);
    if (firstMatch) setVoiceId(firstMatch.provider_voice_id);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace) return;
    setCreateErr(null);
    setCreating(true);
    try {
      const created = await apiFetch<Agent>('/agents', {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: {
          name,
          purpose,
          greeting: 'Hello! Thanks for requesting information. How can I assist you today?',
          disclosure: `Hi, this is ${name || 'an AI assistant'} calling on behalf of ${activeWorkspace.name}.`,
          objective: purpose,
          system_prompt:
            'Be polite, concise, and helpful. Answer strictly from approved workspace knowledge and state uncertainty if a detail is unavailable.',
          allowed_topics: ['pricing', 'features', 'scheduling'],
          forbidden_claims: ['guaranteed returns'],
          locale,
          voice_id: voiceId,
          knowledge_source_ids: [],
          extraction_schema: [
            { name: 'customer_name', type: 'string', required: false, description: 'Caller name' },
            { name: 'interested', type: 'boolean', required: true, description: 'Lead interest' },
            { name: 'budget', type: 'number', required: false, description: 'Estimated budget INR' },
            { name: 'preferred_date', type: 'date', required: false, description: 'Follow-up date' },
          ],
          max_duration_seconds: 300,
          silence_timeout_seconds: 8,
          fallback_message:
            'I want to make sure you receive accurate details. Shall I schedule a callback with a specialist?',
          action_permissions: ['record_opt_out'],
          recording_enabled: false,
        },
      });
      router.push(`/agents/${created.id}`);
    } catch (err) {
      setCreateErr(err instanceof ApiClientError ? err.message : 'Could not create AI Employee');
    } finally {
      setCreating(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="AI Employees"
        description="Configure, version, and test autonomous voice employees in English, Hindi, and Telugu."
        actions={
          <Button onClick={() => setShowCreate((p) => !p)}>
            <Plus className="h-4 w-4" />
            New AI Employee
          </Button>
        }
      />

      {showCreate ? (
        <Card className="mb-6 bg-[#FAF4EA]">
          <h2 className="text-base font-semibold text-[#173F32]">Create AI Employee Draft</h2>
          <form onSubmit={handleCreate} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <StatusFeedback type="error" message={createErr} />
            </div>
            <div>
              <label htmlFor="ag-name" className="block text-sm font-medium text-[#173F32]">
                Employee Name
              </label>
              <input
                id="ag-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Priya — Solar Qualification Specialist"
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ag-purpose" className="block text-sm font-medium text-[#173F32]">
                Purpose / Role
              </label>
              <input
                id="ag-purpose"
                required
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ag-locale" className="block text-sm font-medium text-[#173F32]">
                Validated Pilot Language
              </label>
              <select
                id="ag-locale"
                value={locale}
                onChange={(e) => handleLocaleChange(e.target.value as SupportedLocale)}
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              >
                <option value="en-IN">English (India) — en-IN</option>
                <option value="hi-IN">Hindi — hi-IN</option>
                <option value="te-IN">Telugu — te-IN</option>
              </select>
            </div>
            <div>
              <label htmlFor="ag-voice" className="block text-sm font-medium text-[#173F32]">
                Supported Voice Preset
              </label>
              <select
                id="ag-voice"
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              >
                {matchingVoices.map((v) => (
                  <option key={v.id} value={v.provider_voice_id}>
                    {v.display_name} ({v.style})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={creating}>
                Create draft & open Studio
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {loading ? (
        <LoadingState label="Loading AI Employees..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : agents.length === 0 ? (
        <EmptyState
          showBrand
          title="No AI Employees configured yet"
          description="Create your first AI voice employee, attach grounded business knowledge, publish v1, and test it directly in your browser."
          action={<Button onClick={() => setShowCreate(true)}>Create first AI Employee</Button>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {agents.map((ag) => (
            <Card key={ag.id} className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-[#173F32]" />
                    <h3 className="font-semibold text-[#173F32]">{ag.name}</h3>
                  </div>
                  <Badge
                    tone={
                      ag.status === 'published'
                        ? 'success'
                        : ag.status === 'archived'
                          ? 'neutral'
                          : 'beige'
                    }
                  >
                    {ag.status}
                  </Badge>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-[#4E5E55]">{ag.draft_config.purpose}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge tone="sage">{ag.draft_config.locale}</Badge>
                  <Badge tone="neutral">{ag.draft_config.voice_id}</Badge>
                  {ag.published_version ? (
                    <Badge tone="forest">Live v{ag.published_version.version}</Badge>
                  ) : null}
                </div>
              </div>
              <div className="mt-5 border-t border-[#EDE9DF] pt-3">
                <Link
                  href={`/agents/${ag.id}`}
                  className="inline-flex items-center gap-1 text-sm font-medium text-[#173F32] hover:underline"
                >
                  Open Studio & Browser Test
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
