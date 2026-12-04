'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Mic, MicOff, PhoneOff, Send, Volume2 } from 'lucide-react';
import { Badge, Button, Card, StatusFeedback } from '@/components/ui/primitives';
import { ApiClientError, apiFetch, getWsBaseUrl } from '@/lib/api';

interface TranscriptItem {
  seq: number;
  speaker: string;
  text: string;
  is_partial: boolean;
}

interface SessionSummary {
  call_id: string;
  disposition: string;
  summary: string;
  extraction: Record<string, unknown>;
  review_required: boolean;
  review_reason: string | null;
}

export function BrowserVoiceTestPanel({
  agentId,
  publishedVersionId,
  token,
  workspaceId,
}: {
  agentId: string;
  publishedVersionId: string | null;
  token: string | null;
  workspaceId: string | null;
}) {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'processing' | 'ended' | 'error'>('idle');
  const [micState, setMicState] = useState<'unknown' | 'granted' | 'denied' | 'unavailable'>('unknown');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([]);
  const [textInput, setTextInput] = useState('');
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [finalOutcome, setFinalOutcome] = useState<SessionSummary | null>(null);
  const [activeCallId, setActiveCallId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      wsRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function requestMicrophone(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicState('unavailable');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setMicState('granted');
      return true;
    } catch (err) {
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        setMicState('denied');
      } else {
        setMicState('unavailable');
      }
      return false;
    }
  }

  async function startTestSession() {
    if (!token || !workspaceId) return;
    setErrorMsg(null);
    setFinalOutcome(null);
    setTranscripts([]);
    setLastLatencyMs(null);
    setStatus('connecting');

    await requestMicrophone();

    try {
      const session = await apiFetch<{
        session_id: string;
        call_id: string;
        media_token: string;
      }>(`/agents/${agentId}/test-sessions`, {
        method: 'POST',
        token,
        workspaceId,
        body: { version_id: publishedVersionId },
      });

      setActiveCallId(session.call_id);
      const ws = new WebSocket(
        `${getWsBaseUrl()}/media/${session.session_id}?token=${encodeURIComponent(session.media_token)}`,
      );
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('connected');
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as Record<string, unknown>;
        if (msg.type === 'transcript') {
          setTranscripts((prev) => [
            ...prev,
            {
              seq: Number(msg.seq ?? prev.length),
              speaker: String(msg.speaker ?? 'agent'),
              text: String(msg.text ?? ''),
              is_partial: Boolean(msg.is_partial),
            },
          ]);
        } else if (msg.type === 'status' && msg.state === 'processing') {
          setStatus('processing');
        } else if (msg.type === 'agent_turn_complete') {
          setStatus('connected');
          const metrics = msg.metrics as Record<string, unknown> | undefined;
          if (metrics && typeof metrics.end_of_turn_to_first_audio_ms === 'number') {
            setLastLatencyMs(metrics.end_of_turn_to_first_audio_ms);
          }
          if (typeof msg.audio_b64 === 'string' && msg.audio_b64) {
            try {
              const audio = new Audio(`data:audio/wav;base64,${msg.audio_b64}`);
              audioRef.current = audio;
              void audio.play().catch(() => {});
            } catch {
              // Ignore browser autoplay block
            }
          }
        } else if (msg.type === 'session_ended') {
          setStatus('ended');
          setFinalOutcome({
            call_id: String(msg.call_id),
            disposition: String(msg.disposition ?? 'unresolved'),
            summary: String(msg.summary ?? ''),
            extraction: (msg.extraction as Record<string, unknown>) ?? {},
            review_required: Boolean(msg.review_required),
            review_reason: (msg.review_reason as string | null) ?? null,
          });
        } else if (msg.type === 'error') {
          setErrorMsg(`Voice pipeline error: ${String(msg.code ?? 'UNKNOWN')}`);
        }
      };

      ws.onerror = () => {
        setStatus('error');
        setErrorMsg('WebSocket media interruption. You can retry starting a new test session.');
      };

      ws.onclose = () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        setStatus((curr) => (curr === 'ended' || curr === 'error' ? curr : 'ended'));
      };
    } catch (err) {
      setStatus('error');
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to initialize browser test session.',
      );
    }
  }

  function sendTextTurn(e: React.FormEvent) {
    e.preventDefault();
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !textInput.trim()) return;
    wsRef.current.send(JSON.stringify({ type: 'caller_text', text: textInput.trim() }));
    setTextInput('');
  }

  function sendAudioTestPulse() {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    // Sends a bounded 320-byte PCM probe frame to test audio pipeline path
    const probe = btoa(String.fromCharCode(...new Array(240).fill(1)));
    wsRef.current.send(JSON.stringify({ type: 'audio_chunk', audio_b64: probe }));
  }

  function triggerBargeIn() {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    audioRef.current?.pause();
    wsRef.current.send(JSON.stringify({ type: 'barge_in' }));
  }

  function endSession() {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'end_session' }));
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }

  return (
    <Card className="bg-[#FAF4EA]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6C8] pb-3">
        <div>
          <h3 className="text-base font-semibold text-[#173F32]">Browser Voice Test</h3>
          <p className="text-xs text-[#4E5E55]">
            Zero-PSTN browser test environment · Cannot initiate telephone calls or deduct credits.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={status === 'connected' || status === 'processing' ? 'success' : 'beige'}>
            {status}
          </Badge>
          {lastLatencyMs !== null ? (
            <Badge tone="sage">{lastLatencyMs} ms turn</Badge>
          ) : null}
        </div>
      </div>

      {!publishedVersionId ? (
        <div className="mt-4 rounded-lg border border-[#EDD39E] bg-[#FDF3DF] p-3 text-sm text-[#7A4B00]">
          Publish an immutable version (v1+) above before launching a browser test session so every
          test conversation links to an exact version snapshot.
        </div>
      ) : null}

      {micState === 'denied' ? (
        <div className="mt-3 rounded-lg border border-[#EDD39E] bg-[#FDF3DF] p-3 text-xs text-[#7A4B00]">
          Microphone permission was denied in your browser. Enable mic permissions in site settings or
          continue testing turns via the text utterance input below.
        </div>
      ) : micState === 'unavailable' ? (
        <div className="mt-3 rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] p-3 text-xs text-[#4E5E55]">
          No physical microphone detected on this device; simulated PCM probe & text utterance testing remain active.
        </div>
      ) : null}

      <div className="mt-4">
        <StatusFeedback type="error" message={errorMsg} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {status === 'idle' || status === 'ended' || status === 'error' ? (
          <Button
            onClick={startTestSession}
            disabled={!publishedVersionId}
          >
            <Mic className="h-4 w-4" />
            Start Browser Test
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={sendAudioTestPulse}>
              <Volume2 className="h-4 w-4" />
              Send Voice Frame
            </Button>
            <Button variant="outline" onClick={triggerBargeIn}>
              <MicOff className="h-4 w-4" />
              Interrupt (Barge-in)
            </Button>
            <Button variant="danger" onClick={endSession}>
              <PhoneOff className="h-4 w-4" />
              End Conversation
            </Button>
          </>
        )}
      </div>

      {(status === 'connected' || status === 'processing') && (
        <div className="mt-4 flex items-center gap-2 text-xs text-[#2F6B4F]">
          <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
            <span className="voice-bar w-1 h-2.5 rounded-full bg-[#2F6B4F]" />
            <span className="voice-bar w-1 h-4 rounded-full bg-[#173F32]" style={{ animationDelay: '0.12s' }} />
            <span className="voice-bar w-1 h-3 rounded-full bg-[#61766B]" style={{ animationDelay: '0.24s' }} />
          </div>
          <span>
            {status === 'processing'
              ? 'Running STT → Knowledge Retrieval → LLM → TTS...'
              : 'Live browser media session connected'}
          </span>
        </div>
      )}

      {/* Streaming Transcript */}
      <div className="mt-4 max-h-64 space-y-2 overflow-y-auto rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] p-3">
        {transcripts.length === 0 ? (
          <p className="text-xs text-[#61766B]">Transcript turns will stream here once the session begins.</p>
        ) : (
          transcripts.map((t, idx) => (
            <div
              key={`${t.seq}-${idx}`}
              className={`rounded-lg px-3 py-2 text-sm ${
                t.speaker === 'agent'
                  ? 'bg-[#E6F2EB]/60 text-[#173F32]'
                  : 'bg-[#F3E6D2]/60 text-[#111111]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#61766B]">
                <span>{t.speaker === 'agent' ? 'AI Employee' : 'Test Caller'}</span>
                {t.is_partial ? <span>partial</span> : null}
              </div>
              <p className="mt-0.5">{t.text}</p>
            </div>
          ))
        )}
      </div>

      {(status === 'connected' || status === 'processing') && (
        <form onSubmit={sendTextTurn} className="mt-3 flex gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Speak into mic or type a test caller utterance (e.g. My name is Priya, interested, budget 50000)..."
            className="flex-1 rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm"
          />
          <Button type="submit" size="md">
            <Send className="h-4 w-4" />
            Send
          </Button>
        </form>
      )}

      {finalOutcome ? (
        <div className="mt-4 rounded-xl border border-[#BDDAC8] bg-[#FFFFFF] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[#173F32]">Final Session Outcome</span>
            <div className="flex items-center gap-2">
              <Badge tone="success">{finalOutcome.disposition}</Badge>
              {finalOutcome.review_required ? (
                <Badge tone="warning">Review Required</Badge>
              ) : null}
            </div>
          </div>
          <p className="mt-2 text-sm text-[#4E5E55]">{finalOutcome.summary}</p>
          {finalOutcome.review_reason ? (
            <p className="mt-1 text-xs text-[#7A4B00]">Review note: {finalOutcome.review_reason}</p>
          ) : null}
          <pre className="mt-3 overflow-x-auto rounded-lg bg-[#F6F5EF] p-3 font-mono text-xs text-[#173F32]">
            {JSON.stringify(finalOutcome.extraction, null, 2)}
          </pre>
          {activeCallId ? (
            <Link
              href={`/calls/${activeCallId}`}
              className="mt-2 inline-block text-xs font-medium text-[#173F32] underline"
            >
              Inspect full call record →
            </Link>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
