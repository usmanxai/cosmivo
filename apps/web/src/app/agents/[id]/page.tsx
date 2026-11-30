'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type {
  Agent,
  AgentConfigContract,
  AgentVersion,
  ExtractionFieldDefinition,
  ExtractionFieldType,
  KnowledgeSource,
  SupportedLocale,
  VoicePreset,
} from '@cosmivo/types';
import { Archive, CheckCircle2, History, Plus, RotateCcw, Save, Trash2, UploadCloud } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { BrowserVoiceTestPanel } from '@/components/BrowserVoiceTestPanel';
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
import { cn } from '@/lib/cn';

type StudioTab =
  | 'identity'
  | 'voice'
  | 'instructions'
  | 'knowledge'
  | 'behaviour'
  | 'outcomes'
  | 'advanced';

const TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'identity', label: 'Identity' },
  { id: 'voice', label: 'Voice & Language' },
  { id: 'instructions', label: 'Instructions' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'behaviour', label: 'Conversation Behaviour' },
  { id: 'outcomes', label: 'Outcome Extraction' },
  { id: 'advanced', label: 'Versions & Advanced' },
];

export default function AgentStudioPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { token, activeWorkspace } = useAuth();
  const agentId = params.id;

  const [agent, setAgent] = useState<Agent | null>(null);
  const [draft, setDraft] = useState<AgentConfigContract | null>(null);
  const [versions, setVersions] = useState<AgentVersion[]>([]);
  const [voices, setVoices] = useState<VoicePreset[]>([]);
  const [knowledgeSources, setKnowledgeSources] = useState<KnowledgeSource[]>([]);
  const [activeTab, setActiveTab] = useState<StudioTab>('identity');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const loadAll = useCallback(async () => {
    if (!token || !activeWorkspace || !agentId) return;
    setLoading(true);
    setError(null);
    try {
      const [ag, ver, vc, ks] = await Promise.all([
        apiFetch<Agent>(`/agents/${agentId}`, { token, workspaceId: activeWorkspace.id }),
        apiFetch<{ items: AgentVersion[] }>(`/agents/${agentId}/versions`, {
          token,
          workspaceId: activeWorkspace.id,
        }),
        apiFetch<{ items: VoicePreset[] }>('/voices', { token, workspaceId: activeWorkspace.id }),
        apiFetch<{ items: KnowledgeSource[] }>('/knowledge-sources', {
          token,
          workspaceId: activeWorkspace.id,
        }),
      ]);
      setAgent(ag);
      setDraft(ag.draft_config);
      setVersions(ver.items);
      setVoices(vc.items);
      setKnowledgeSources(ks.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load AI Employee Studio');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace, agentId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSaveDraft() {
    if (!token || !activeWorkspace || !draft) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await apiFetch<Agent>(`/agents/${agentId}`, {
        method: 'PATCH',
        token,
        workspaceId: activeWorkspace.id,
        body: draft,
      });
      setAgent(updated);
      setDraft(updated.draft_config);
      setFeedback({ type: 'success', msg: 'Draft saved. Live published versions remain unchanged.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Failed to save draft',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!token || !activeWorkspace || !draft) return;
    setPublishing(true);
    setFeedback(null);
    try {
      await apiFetch<Agent>(`/agents/${agentId}`, {
        method: 'PATCH',
        token,
        workspaceId: activeWorkspace.id,
        body: draft,
      });
      const ver = await apiFetch<AgentVersion>(`/agents/${agentId}/publish`, {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
      });
      await loadAll();
      setFeedback({
        type: 'success',
        msg: `Published immutable version v${ver.version} (hash ${ver.hash.slice(0, 10)}...).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Failed to publish version',
      });
    } finally {
      setPublishing(false);
    }
  }

  async function handleRollback(versionId: string) {
    if (!token || !activeWorkspace) return;
    setFeedback(null);
    try {
      const ver = await apiFetch<AgentVersion>(`/agents/${agentId}/rollback`, {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: { version_id: versionId },
      });
      await loadAll();
      setFeedback({
        type: 'success',
        msg: `Created new immutable publication v${ver.version} from selected snapshot.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Rollback failed',
      });
    }
  }

  async function handleArchive() {
    if (!token || !activeWorkspace) return;
    try {
      await apiFetch(`/agents/${agentId}/archive`, {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
      });
      setArchiveConfirm(false);
      router.push('/agents');
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Archive failed',
      });
      setArchiveConfirm(false);
    }
  }

  function addSchemaField() {
    if (!draft) return;
    const nextField: ExtractionFieldDefinition = {
      name: `custom_field_${draft.extraction_schema.length + 1}`,
      type: 'string',
      required: false,
      description: '',
    };
    setDraft({ ...draft, extraction_schema: [...draft.extraction_schema, nextField] });
  }

  function updateSchemaField(index: number, patch: Partial<ExtractionFieldDefinition>) {
    if (!draft) return;
    const updated = draft.extraction_schema.map((f, idx) => (idx === index ? { ...f, ...patch } : f));
    setDraft({ ...draft, extraction_schema: updated });
  }

  function removeSchemaField(index: number) {
    if (!draft) return;
    setDraft({
      ...draft,
      extraction_schema: draft.extraction_schema.filter((_, idx) => idx !== index),
    });
  }

  function toggleKnowledgeSource(sourceId: string) {
    if (!draft) return;
    const exists = draft.knowledge_source_ids.includes(sourceId);
    setDraft({
      ...draft,
      knowledge_source_ids: exists
        ? draft.knowledge_source_ids.filter((id) => id !== sourceId)
        : [...draft.knowledge_source_ids, sourceId],
    });
  }

  if (loading) {
    return (
      <AppShell>
        <LoadingState label="Loading AI Employee Studio..." />
      </AppShell>
    );
  }

  if (error || !agent || !draft) {
    return (
      <AppShell>
        <ErrorState message={error ?? 'AI Employee unavailable'} onRetry={loadAll} />
      </AppShell>
    );
  }

  const matchingVoices = voices.filter((v) => v.locale === draft.locale);

  return (
    <AppShell>
      <PageHeader
        title={agent.name}
        description="Configure draft fields safely; publishing creates an immutable snapshot referenced by all calls."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {agent.published_version ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Live v{agent.published_version.version}
              </Badge>
            ) : (
              <Badge tone="beige">Draft Only</Badge>
            )}
            <Button variant="outline" size="sm" onClick={handleSaveDraft} loading={saving}>
              <Save className="h-4 w-4" />
              Save Draft
            </Button>
            <Button size="sm" onClick={handlePublish} loading={publishing}>
              <UploadCloud className="h-4 w-4" />
              Publish Version
            </Button>
            {agent.status !== 'archived' ? (
              <Button variant="ghost" size="sm" onClick={() => setArchiveConfirm(true)}>
                <Archive className="h-4 w-4" />
                Archive
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="mb-4">
        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-4">
          {/* Multi-section Studio Navigation */}
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#DDD6C8] bg-[#FFFFFF] p-2">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  activeTab === tab.id
                    ? 'bg-[#173F32] text-[#FFFFFF]'
                    : 'text-[#4E5E55] hover:bg-[#F3E6D2]/60',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <Card>
            {activeTab === 'identity' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">Name</label>
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">Purpose</label>
                  <input
                    value={draft.purpose}
                    onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">Objective</label>
                  <input
                    value={draft.objective}
                    onChange={(e) => setDraft({ ...draft, objective: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">
                    Mandatory Automated Disclosure (Compliance)
                  </label>
                  <textarea
                    rows={2}
                    value={draft.disclosure}
                    onChange={(e) => setDraft({ ...draft, disclosure: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">Opening Greeting</label>
                  <textarea
                    rows={2}
                    value={draft.greeting}
                    onChange={(e) => setDraft({ ...draft, greeting: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
              </div>
            ) : null}

            {activeTab === 'voice' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">
                    Validated Language (P0 Pilot)
                  </label>
                  <select
                    value={draft.locale}
                    onChange={(e) => {
                      const nextLocale = e.target.value as SupportedLocale;
                      const match = voices.find((v) => v.locale === nextLocale);
                      setDraft({
                        ...draft,
                        locale: nextLocale,
                        voice_id: match?.provider_voice_id ?? draft.voice_id,
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
                  >
                    <option value="en-IN">English (India) — en-IN</option>
                    <option value="hi-IN">Hindi — hi-IN</option>
                    <option value="te-IN">Telugu — te-IN</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">
                    Supported Voice Preset
                  </label>
                  <div className="mt-2 space-y-2">
                    {matchingVoices.map((v) => (
                      <label
                        key={v.id}
                        className={cn(
                          'flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm cursor-pointer',
                          draft.voice_id === v.provider_voice_id
                            ? 'border-[#173F32] bg-[#E6F2EB]/60'
                            : 'border-[#DDD6C8] bg-[#FFFFFF]',
                        )}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="radio"
                            name="voice_preset"
                            checked={draft.voice_id === v.provider_voice_id}
                            onChange={() => setDraft({ ...draft, voice_id: v.provider_voice_id })}
                          />
                          <div>
                            <div className="font-medium text-[#173F32]">{v.display_name}</div>
                            <div className="text-xs text-[#61766B]">
                              {v.provider} · {v.style}
                            </div>
                          </div>
                        </div>
                        <Badge tone="beige">{v.locale}</Badge>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'instructions' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">System Instructions</label>
                  <textarea
                    rows={6}
                    value={draft.system_prompt}
                    onChange={(e) => setDraft({ ...draft, system_prompt: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">
                    Allowed Topics (comma-separated)
                  </label>
                  <input
                    value={draft.allowed_topics.join(', ')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        allowed_topics: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">
                    Forbidden Claims (comma-separated)
                  </label>
                  <input
                    value={draft.forbidden_claims.join(', ')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        forbidden_claims: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
              </div>
            ) : null}

            {activeTab === 'knowledge' ? (
              <div className="space-y-3">
                <p className="text-sm text-[#4E5E55]">
                  Attach workspace-scoped text knowledge sources. When information is unavailable, the AI
                  Employee communicates uncertainty instead of fabricating answers.
                </p>
                {knowledgeSources.length === 0 ? (
                  <p className="text-sm text-[#61766B]">
                    No knowledge sources exist yet. Create them in the Knowledge module.
                  </p>
                ) : (
                  knowledgeSources.map((src) => {
                    const checked = draft.knowledge_source_ids.includes(src.id);
                    return (
                      <label
                        key={src.id}
                        className="flex items-start gap-3 rounded-lg border border-[#DDD6C8] p-3 cursor-pointer hover:bg-[#FAF4EA]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleKnowledgeSource(src.id)}
                          className="mt-1"
                        />
                        <div>
                          <div className="text-sm font-medium text-[#173F32]">{src.title}</div>
                          <div className="text-xs text-[#61766B]">{src.chunk_count} indexed chunks</div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            ) : null}

            {activeTab === 'behaviour' ? (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-sm font-medium text-[#173F32]">
                      Max Duration (seconds)
                    </label>
                    <input
                      type="number"
                      min={30}
                      max={1800}
                      value={draft.max_duration_seconds}
                      onChange={(e) =>
                        setDraft({ ...draft, max_duration_seconds: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[#173F32]">
                      Silence Timeout (seconds)
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={30}
                      value={draft.silence_timeout_seconds}
                      onChange={(e) =>
                        setDraft({ ...draft, silence_timeout_seconds: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#173F32]">Fallback Message</label>
                  <textarea
                    rows={3}
                    value={draft.fallback_message}
                    onChange={(e) => setDraft({ ...draft, fallback_message: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-[#173F32]">
                  <input
                    type="checkbox"
                    checked={draft.recording_enabled}
                    onChange={(e) => setDraft({ ...draft, recording_enabled: e.target.checked })}
                  />
                  Enable call recording when lawful (recommended off in pilot)
                </label>
              </div>
            ) : null}

            {activeTab === 'outcomes' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-[#4E5E55]">
                    Configure structured outcome fields. Missing required fields mark calls for review.
                  </p>
                  <Button size="sm" variant="secondary" onClick={addSchemaField}>
                    <Plus className="h-3.5 w-3.5" />
                    Add Field
                  </Button>
                </div>
                <div className="space-y-3">
                  {draft.extraction_schema.map((field, idx) => (
                    <div
                      key={idx}
                      className="grid gap-2 rounded-lg border border-[#DDD6C8] bg-[#FAF4EA] p-3 sm:grid-cols-12 sm:items-center"
                    >
                      <input
                        aria-label="Field name"
                        value={field.name}
                        onChange={(e) =>
                          updateSchemaField(idx, {
                            name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                          })
                        }
                        placeholder="field_name"
                        className="sm:col-span-4 rounded border border-[#DDD6C8] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs"
                      />
                      <select
                        aria-label="Field type"
                        value={field.type}
                        onChange={(e) =>
                          updateSchemaField(idx, { type: e.target.value as ExtractionFieldType })
                        }
                        className="sm:col-span-3 rounded border border-[#DDD6C8] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                      >
                        <option value="string">string</option>
                        <option value="boolean">boolean</option>
                        <option value="number">number</option>
                        <option value="date">date</option>
                        <option value="enum">enum</option>
                      </select>
                      <label className="sm:col-span-3 flex items-center gap-1.5 text-xs text-[#173F32]">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) => updateSchemaField(idx, { required: e.target.checked })}
                        />
                        Required
                      </label>
                      <div className="sm:col-span-2 flex justify-end">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Remove field"
                          onClick={() => removeSchemaField(idx)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#8C2318]" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {activeTab === 'advanced' ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#173F32]">
                  <History className="h-4 w-4" />
                  <span>Immutable Version History</span>
                </div>
                {versions.length === 0 ? (
                  <p className="text-sm text-[#61766B]">
                    No immutable versions published yet. Click Publish Version above to create v1.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {versions.map((ver) => (
                      <div
                        key={ver.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DDD6C8] p-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#173F32]">v{ver.version}</span>
                            {agent.published_version_id === ver.id ? (
                              <Badge tone="success">Active</Badge>
                            ) : null}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#61766B]">
                            sha256: {ver.hash.slice(0, 20)}...
                          </div>
                        </div>
                        {agent.published_version_id !== ver.id ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleRollback(ver.id)}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Rollback (New Pub)
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </Card>
        </div>

        {/* Right Column: Live Browser Voice Test Panel */}
        <div className="lg:col-span-5">
          <BrowserVoiceTestPanel
            agentId={agent.id}
            publishedVersionId={agent.published_version_id}
            token={token}
            workspaceId={activeWorkspace?.id ?? null}
          />
        </div>
      </div>

      <ConfirmDialog
        open={archiveConfirm}
        title="Archive AI Employee?"
        description="Archiving stops new campaigns and browser test sessions. Historical published versions and call records remain preserved."
        confirmLabel="Archive Employee"
        destructive
        onConfirm={handleArchive}
        onCancel={() => setArchiveConfirm(false)}
      />
    </AppShell>
  );
}
