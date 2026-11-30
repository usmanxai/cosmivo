'use client';

import { useEffect, useRef, useState } from 'react';
import type { SupportedLocale } from '@cosmivo/types';
import { Square, Volume2 } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { Badge, Button } from '@/components/ui/primitives';
import { ApiClientError, apiFetch } from '@/lib/api';
import { cn } from '@/lib/cn';

interface PublicVoiceItem {
  provider: string;
  provider_voice_id: string;
  display_name: string;
  locale: SupportedLocale;
  language_label: string;
  style: string;
}

interface PreviewResponse {
  locale: SupportedLocale;
  language_label: string;
  voice: {
    provider_voice_id: string;
    display_name: string;
    style: string;
  };
  scenario: string;
  scenario_label: string;
  script: {
    agent_opening: string;
    caller_sample: string;
    agent_reply: string;
  };
  tts_mode: string;
  fallback_audio_b64: string;
}

const DEFAULT_PUBLIC_VOICES: PublicVoiceItem[] = [
  {
    provider: 'sarvam',
    provider_voice_id: 'sarvam-meera-en',
    display_name: 'Meera (English - India)',
    locale: 'en-IN',
    language_label: 'English (India)',
    style: 'Warm, clear professional',
  },
  {
    provider: 'sarvam',
    provider_voice_id: 'sarvam-arvind-en',
    display_name: 'Arvind (English - India)',
    locale: 'en-IN',
    language_label: 'English (India)',
    style: 'Calm, authoritative',
  },
  {
    provider: 'sarvam',
    provider_voice_id: 'sarvam-ananya-hi',
    display_name: 'Ananya (Hindi)',
    locale: 'hi-IN',
    language_label: 'Hindi',
    style: 'Conversational polite',
  },
  {
    provider: 'sarvam',
    provider_voice_id: 'sarvam-kabir-hi',
    display_name: 'Kabir (Hindi)',
    locale: 'hi-IN',
    language_label: 'Hindi',
    style: 'Steady consultative',
  },
  {
    provider: 'sarvam',
    provider_voice_id: 'sarvam-kavya-te',
    display_name: 'Kavya (Telugu)',
    locale: 'te-IN',
    language_label: 'Telugu',
    style: 'Natural courteous',
  },
  {
    provider: 'sarvam',
    provider_voice_id: 'sarvam-siddharth-te',
    display_name: 'Siddharth (Telugu)',
    locale: 'te-IN',
    language_label: 'Telugu',
    style: 'Clear structured',
  },
];

const LOCALE_LABELS: Array<{ id: SupportedLocale; label: string }> = [
  { id: 'en-IN', label: 'English' },
  { id: 'hi-IN', label: 'Hindi' },
  { id: 'te-IN', label: 'Telugu' },
];

export function PublicVoicePreview() {
  const [voices, setVoices] = useState<PublicVoiceItem[]>(DEFAULT_PUBLIC_VOICES);
  const [locale, setLocale] = useState<SupportedLocale>('en-IN');
  const [voiceId, setVoiceId] = useState('sarvam-meera-en');
  const [scenario, setScenario] = useState<'lead_qualification' | 'appointment_confirmation'>(
    'lead_qualification',
  );

  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [activeTurn, setActiveTurn] = useState<'idle' | 'agent_opening' | 'caller_sample' | 'agent_reply'>('idle');
  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancelledRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ items: PublicVoiceItem[] }>('/public/voices')
      .then((res) => {
        if (active && res.items.length > 0) {
          setVoices(res.items);
        }
      })
      .catch(() => {
        // Keep static catalog fallback if API is warming up
      });
    return () => {
      active = false;
      cancelledRef.current = true;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      audioRef.current?.pause();
    };
  }, []);

  const filteredVoices = voices.filter((v) => v.locale === locale);

  function handleLocaleSelect(nextLocale: SupportedLocale) {
    stopPlayback();
    setLocale(nextLocale);
    const match = voices.find((v) => v.locale === nextLocale);
    if (match) {
      setVoiceId(match.provider_voice_id);
    }
  }

  function stopPlayback() {
    cancelledRef.current = true;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlaying(false);
    setActiveTurn('idle');
  }

  function speakUtterance(
    text: string,
    lang: string,
    pitch: number,
    rate: number,
  ): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      utter.pitch = pitch;
      utter.rate = rate;

      const availableVoices = window.speechSynthesis.getVoices();
      const exactMatch = availableVoices.find(
        (v) => v.lang.toLowerCase() === lang.toLowerCase(),
      );
      const prefixMatch = availableVoices.find((v) =>
        v.lang.toLowerCase().startsWith(lang.split('-')[0].toLowerCase()),
      );
      if (exactMatch || prefixMatch) {
        utter.voice = exactMatch ?? prefixMatch ?? null;
      }

      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
  }

  async function handlePlayPreview() {
    setError(null);
    stopPlayback();
    cancelledRef.current = false;
    setLoading(true);

    try {
      const data = await apiFetch<PreviewResponse>('/public/voice-preview', {
        method: 'POST',
        body: { locale, voice_id: voiceId, scenario },
      });
      if (cancelledRef.current) return;

      setPreviewData(data);
      setLoading(false);
      setPlaying(true);

      const isMalePreset = voiceId.includes('arvind') || voiceId.includes('kabir') || voiceId.includes('siddharth');
      const agentPitch = isMalePreset ? 0.9 : 1.08;

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        setActiveTurn('agent_opening');
        await speakUtterance(data.script.agent_opening, data.locale, agentPitch, 1.0);
        if (cancelledRef.current) return;

        setActiveTurn('caller_sample');
        await speakUtterance(data.script.caller_sample, data.locale, isMalePreset ? 1.08 : 0.92, 1.03);
        if (cancelledRef.current) return;

        setActiveTurn('agent_reply');
        await speakUtterance(data.script.agent_reply, data.locale, agentPitch, 1.0);
        if (cancelledRef.current) return;
      } else if (data.fallback_audio_b64) {
        setActiveTurn('agent_opening');
        const audio = new Audio(`data:audio/wav;base64,${data.fallback_audio_b64}`);
        audioRef.current = audio;
        await audio.play().catch(() => {});
      }

      if (!cancelledRef.current) {
        setPlaying(false);
        setActiveTurn('idle');
      }
    } catch (err) {
      setLoading(false);
      setPlaying(false);
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load sample voice preview right now.',
      );
    }
  }

  return (
    <div className="rounded-2xl border border-[#DDD6C8] bg-[#FFFFFF] p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6C8] pb-4">
        <BrandLogo href="" size="sm" />
        <Badge tone="beige">
          {previewData?.tts_mode && previewData.tts_mode !== 'mock'
            ? `Live ${previewData.tts_mode} TTS`
            : 'No Login Required · Interactive Preview'}
        </Badge>
      </div>

      <div className="mt-4 space-y-4">
        <div>
          <span className="block text-xs font-medium uppercase tracking-wider text-[#61766B]">
            1. Choose Language
          </span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {LOCALE_LABELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLocaleSelect(item.id)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  locale === item.id
                    ? 'border-[#173F32] bg-[#173F32] text-[#FFFFFF]'
                    : 'border-[#DDD6C8] bg-[#FAF4EA] text-[#173F32] hover:bg-[#F3E6D2]',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="public-voice-select"
              className="block text-xs font-medium uppercase tracking-wider text-[#61766B]"
            >
              2. AI Employee Voice
            </label>
            <select
              id="public-voice-select"
              value={voiceId}
              onChange={(e) => {
                stopPlayback();
                setVoiceId(e.target.value);
              }}
              className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#173F32]"
            >
              {filteredVoices.map((v) => (
                <option key={v.provider_voice_id} value={v.provider_voice_id}>
                  {v.display_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="public-scenario-select"
              className="block text-xs font-medium uppercase tracking-wider text-[#61766B]"
            >
              3. Conversation Scenario
            </label>
            <select
              id="public-scenario-select"
              value={scenario}
              onChange={(e) => {
                stopPlayback();
                setScenario(
                  e.target.value as 'lead_qualification' | 'appointment_confirmation',
                );
              }}
              className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#173F32]"
            >
              <option value="lead_qualification">Solar Lead Qualification</option>
              <option value="appointment_confirmation">Clinic Appointment Confirmation</option>
            </select>
          </div>
        </div>

        {error ? (
          <div className="rounded-lg border border-[#F0BDB7] bg-[#FCEAE8] px-3 py-2 text-xs text-[#8C2318]">
            {error}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDD6C8] bg-[#FAF4EA] px-4 py-3">
          <div className="flex items-center gap-3">
            {playing ? (
              <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
                <span className="voice-bar w-1 h-3 rounded-full bg-[#2F6B4F]" />
                <span
                  className="voice-bar w-1 h-5 rounded-full bg-[#173F32]"
                  style={{ animationDelay: '0.15s' }}
                />
                <span
                  className="voice-bar w-1 h-3.5 rounded-full bg-[#61766B]"
                  style={{ animationDelay: '0.3s' }}
                />
              </div>
            ) : (
              <Volume2 className="h-5 w-5 text-[#2F6B4F]" />
            )}
            <div className="text-xs">
              <div className="font-semibold text-[#173F32]">
                {playing
                  ? activeTurn === 'caller_sample'
                    ? 'Sample Caller Speaking...'
                    : 'AI Employee Speaking...'
                  : 'Hear how a Cosmivo AI Employee sounds'}
              </div>
              <div className="text-[#4E5E55]">
                {previewData?.tts_mode === 'mock'
                  ? 'Browser speech preview (Sarvam TTS connects via API key)'
                  : 'Zero login required · Sample conversation'}
              </div>
            </div>
          </div>

          {playing ? (
            <Button variant="danger" size="sm" onClick={stopPlayback}>
              <Square className="h-3.5 w-3.5" />
              Stop
            </Button>
          ) : (
            <Button size="sm" onClick={handlePlayPreview} loading={loading}>
              <Volume2 className="h-4 w-4" />
              Listen Now
            </Button>
          )}
        </div>

        {previewData ? (
          <div
            className="space-y-2 rounded-xl border border-[#DDD6C8] bg-[#F6F5EF] p-3 text-xs"
            aria-live="polite"
          >
            <div
              className={cn(
                'rounded-lg px-2.5 py-2 transition-colors',
                activeTurn === 'agent_opening'
                  ? 'border border-[#2F6B4F] bg-[#E6F2EB] text-[#173F32]'
                  : 'bg-[#FFFFFF] text-[#3E4B44]',
              )}
            >
              <span className="font-semibold uppercase text-[#173F32]">AI Employee: </span>
              {previewData.script.agent_opening}
            </div>
            <div
              className={cn(
                'rounded-lg px-2.5 py-2 transition-colors',
                activeTurn === 'caller_sample'
                  ? 'border border-[#173F32] bg-[#F3E6D2] text-[#111111]'
                  : 'bg-[#FFFFFF] text-[#4E5E55]',
              )}
            >
              <span className="font-semibold uppercase text-[#61766B]">Caller: </span>
              {previewData.script.caller_sample}
            </div>
            <div
              className={cn(
                'rounded-lg px-2.5 py-2 transition-colors',
                activeTurn === 'agent_reply'
                  ? 'border border-[#2F6B4F] bg-[#E6F2EB] text-[#173F32]'
                  : 'bg-[#FFFFFF] text-[#3E4B44]',
              )}
            >
              <span className="font-semibold uppercase text-[#173F32]">AI Employee: </span>
              {previewData.script.agent_reply}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
