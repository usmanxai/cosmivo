'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { KnowledgeSource } from '@cosmivo/types';
import { BookOpen, Edit3, Plus, Search, Trash2 } from 'lucide-react';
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

interface SearchResult {
  chunk_id: string;
  source_id: string;
  source_title: string;
  content: string;
  score: number;
}

export default function KnowledgePage() {
  const { token, activeWorkspace } = useAuth();
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: KnowledgeSource[] }>('/knowledge-sources', {
        token,
        workspaceId: activeWorkspace.id,
      });
      setSources(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load knowledge base.');
    } finally {
      setLoading(false);
    }
  }, [token, activeWorkspace]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (editingId) {
        await apiFetch(`/knowledge-sources/${editingId}`, {
          method: 'PATCH',
          token,
          workspaceId: activeWorkspace.id,
          body: { title, content },
        });
        setFeedback({ type: 'success', msg: 'Knowledge source updated and re-indexed.' });
      } else {
        await apiFetch('/knowledge-sources', {
          method: 'POST',
          token,
          workspaceId: activeWorkspace.id,
          body: { title, content },
        });
        setFeedback({ type: 'success', msg: 'Knowledge source added and chunked for retrieval.' });
      }
      setEditingId(null);
      setTitle('');
      setContent('');
      await load();
    } catch (err) {
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Failed to save knowledge source.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!token || !activeWorkspace || !deleteId) return;
    try {
      await apiFetch(`/knowledge-sources/${deleteId}`, {
        method: 'DELETE',
        token,
        workspaceId: activeWorkspace.id,
      });
      setDeleteId(null);
      setFeedback({ type: 'success', msg: 'Knowledge source and indexed chunks deleted.' });
      await load();
    } catch (err) {
      setDeleteId(null);
      setFeedback({
        type: 'error',
        msg: err instanceof ApiClientError ? err.message : 'Delete failed',
      });
    }
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeWorkspace || !query.trim()) return;
    setSearching(true);
    try {
      const res = await apiFetch<{ items: SearchResult[] }>('/knowledge-sources/search', {
        method: 'POST',
        token,
        workspaceId: activeWorkspace.id,
        body: { query: query.trim(), top_k: 4 },
      });
      setResults(res.items);
    } finally {
      setSearching(false);
    }
  }

  return (
    <AppShell>
      <PageHeader
        title="Workspace Knowledge Base"
        description="Workspace-isolated text knowledge attached to AI Employees. P0 supports verified text sources; document/URL ingestion arrives in P1."
      />

      <div className="mb-4">
        <StatusFeedback type={feedback?.type ?? 'info'} message={feedback?.msg ?? null} />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Form + Search */}
        <div className="lg:col-span-5 space-y-6">
          <Card>
            <h2 className="text-base font-semibold text-[#173F32]">
              {editingId ? 'Edit Knowledge Source' : 'Add Text Knowledge Source'}
            </h2>
            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="block text-sm font-medium text-[#173F32]">Title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Solar Installation Pricing & Warranty"
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#173F32]">Verified Content</label>
                <textarea
                  required
                  rows={6}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Enter factual pricing, warranty, eligibility, and business hours..."
                  className="mt-1 w-full rounded-lg border border-[#DDD6C8] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                {editingId ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setEditingId(null);
                      setTitle('');
                      setContent('');
                    }}
                  >
                    Cancel edit
                  </Button>
                ) : null}
                <Button type="submit" loading={saving}>
                  <Plus className="h-4 w-4" />
                  {editingId ? 'Save Changes' : 'Create Knowledge Source'}
                </Button>
              </div>
            </form>
          </Card>

          <Card className="bg-[#FAF4EA]">
            <h2 className="text-base font-semibold text-[#173F32]">Test Workspace Retrieval</h2>
            <form onSubmit={handleSearch} className="mt-3 flex gap-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask a question..."
                className="flex-1 rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
              />
              <Button type="submit" variant="secondary" loading={searching}>
                <Search className="h-4 w-4" />
                Retrieve
              </Button>
            </form>
            <div className="mt-3 space-y-2">
              {results.map((r) => (
                <div key={r.chunk_id} className="rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-[#173F32]">
                    <span>{r.source_title}</span>
                    <Badge tone="sage">score {r.score}</Badge>
                  </div>
                  <p className="mt-1 text-[#4E5E55]">{r.content}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* List */}
        <div className="lg:col-span-7">
          {loading ? (
            <LoadingState label="Loading knowledge sources..." />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : sources.length === 0 ? (
            <EmptyState
              showBrand
              title="No knowledge sources yet"
              description="Add verified product, pricing, and policy text so your AI Employees answer accurately without hallucinating."
            />
          ) : (
            <div className="space-y-3">
              {sources.map((src) => (
                <Card key={src.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-[#2F6B4F]" />
                      <h3 className="font-semibold text-[#173F32]">{src.title}</h3>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge tone="beige">{src.chunk_count} chunks</Badge>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Edit source"
                        onClick={() => {
                          setEditingId(src.id);
                          setTitle(src.title);
                          setContent(src.content);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Delete source"
                        onClick={() => setDeleteId(src.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#8C2318]" />
                      </Button>
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-[#4E5E55]">{src.content}</p>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteId !== null}
        title="Delete knowledge source?"
        description="Deleting removes all indexed chunks from this workspace immediately."
        confirmLabel="Delete Source"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />
    </AppShell>
  );
}
