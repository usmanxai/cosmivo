'use client';

import { Mic, PhoneCall, Wallet } from 'lucide-react';
import { CallStatus } from '@/components/pricing/CallStatus';
import { SettlementResult } from '@/components/pricing/SettlementResult';
import { VoiceWaveform } from '@/components/pricing/VoiceWaveform';
import {
  type BillingDemoState,
  type BillingScenario,
  DEMO_CALLERS,
} from '@/components/pricing/types';
import { cn } from '@/lib/cn';

interface CallInterfaceProps {
  state: BillingDemoState;
  scenario: BillingScenario;
  connectedSeconds: number;
  speaker: 'ai' | 'customer';
  reducedMotion: boolean;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `00:${s < 10 ? `0${s}` : `${s}`}`;
}

export function CallInterface({
  state,
  scenario,
  connectedSeconds,
  speaker,
  reducedMotion,
}: CallInterfaceProps) {
  const caller = DEMO_CALLERS[scenario];
  const isConnected = state === 'connected' || state === 'conversation';
  const isRinging = state === 'ringing';
  const isDialing = state === 'dialing';
  const isPreDial = state === 'lead' || state === 'reserve';
  const isEnding = state === 'ending';
  const isSettling = state === 'settling';
  const isSummary = state === 'complete' || state === 'no_answer';
  const isBrowser = state === 'browser_test';

  return (
    <div
      className={cn(
        'flex min-h-[296px] flex-col justify-between rounded-[26px] border bg-[#FAF5EC] p-4 transition-[border-color,box-shadow,background-color] duration-500 sm:min-h-[324px] sm:p-6',
        isConnected
          ? 'border-[#2F6B4F]/50 shadow-[0_14px_32px_rgba(23,63,50,0.09)]'
          : isBrowser
            ? 'border-[#2F6B4F]/35 shadow-[0_10px_26px_rgba(23,63,50,0.06)]'
            : 'border-[rgba(23,63,50,0.14)] shadow-[0_4px_14px_rgba(23,63,50,0.04)]',
      )}
    >
      {/* Top call header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(23,63,50,0.08)] pb-3">
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#61766B]">
            {isBrowser ? 'Sandbox Mic Session' : 'Calling'}
          </div>
          <div className="mt-0.5 truncate font-display text-base font-bold text-[#173F32]">
            {isBrowser ? 'Browser Voice Test' : caller.name}
          </div>
          <div className="font-mono text-[11px] text-[#4E5E55]">{caller.phone}</div>
        </div>

        <CallStatus state={state} reducedMotion={reducedMotion} />
      </div>

      {/* Center dynamic phone stage */}
      <div className="my-4 flex flex-1 flex-col items-center justify-center text-center">
        {isPreDial ? (
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#7F9B73]/18 text-[#173F32]">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="text-sm font-semibold text-[#173F32]">
              {state === 'lead' ? 'Preparing call' : 'Credits reserved'}
            </div>
            <div className="font-mono text-2xl font-bold text-[#173F32]">₹0.00</div>
            <div className="text-xs text-[#4E5E55]">No connected-minute charge yet</div>
          </div>
        ) : null}

        {isDialing ? (
          <div className="flex flex-col items-center gap-2.5">
            <div aria-hidden="true" className="flex items-center gap-2 py-1">
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  style={{ animationDelay: `${dot * 180}ms` }}
                  className={cn(
                    'h-2.5 w-2.5 rounded-full bg-[#2F6B4F]',
                    !reducedMotion && 'cosmivo-bd-dial-dot',
                  )}
                />
              ))}
            </div>
            <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#61766B]">
              Connected cost
            </div>
            <div className="font-mono text-3xl font-bold text-[#173F32]">₹0.00</div>
          </div>
        ) : null}

        {isRinging ? (
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#7F9B73]/20 text-[#173F32]">
              <PhoneCall
                className={cn('h-5 w-5', !reducedMotion && 'cosmivo-bd-ring-tilt')}
                aria-hidden="true"
              />
            </div>
            <div className="font-mono text-3xl font-bold text-[#173F32]">₹0.00</div>
            <div className="rounded-full bg-[#F3E6D2] px-3 py-1 text-xs font-medium text-[#173F32]">
              No connected-minute charge yet
            </div>
          </div>
        ) : null}

        {isConnected ? (
          <div className="flex w-full flex-col items-center gap-2.5">
            <div className="font-mono text-3xl font-bold tabular-nums text-[#173F32] sm:text-4xl">
              {formatSeconds(connectedSeconds)}
            </div>

            <div className="flex items-center justify-center gap-2.5 sm:gap-3">
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors duration-300',
                  speaker === 'ai'
                    ? 'bg-[#2F6B4F] text-[#FAF5EC]'
                    : 'bg-[#7F9B73]/18 text-[#4E5E55]',
                )}
              >
                AI
              </span>
              <VoiceWaveform mode="live" reducedMotion={reducedMotion} />
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors duration-300',
                  speaker === 'customer'
                    ? 'bg-[#2F6B4F] text-[#FAF5EC]'
                    : 'bg-[#7F9B73]/18 text-[#4E5E55]',
                )}
              >
                Customer
              </span>
            </div>

            <div className="font-mono text-[11px] font-medium text-[#2F6B4F]">
              {state === 'conversation'
                ? speaker === 'customer'
                  ? 'Customer speaking'
                  : 'AI speaking'
                : 'Connected billing active'}
            </div>
          </div>
        ) : null}

        {isEnding ? (
          <div className="flex flex-col items-center gap-2.5">
            <div className="font-mono text-3xl font-bold tabular-nums text-[#173F32]">
              {formatSeconds(connectedSeconds)}
            </div>
            <VoiceWaveform mode="flat" reducedMotion={reducedMotion} />
            <div className="text-xs font-medium text-[#4E5E55]">Call completed</div>
          </div>
        ) : null}

        {isSettling ? (
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#7F9B73]/22 text-[#173F32]">
              <Wallet
                className={cn('h-5 w-5', !reducedMotion && 'cosmivo-bd-check-pop')}
                aria-hidden="true"
              />
            </div>
            <div className="text-sm font-semibold text-[#173F32]">
              Calculating connected usage...
            </div>
            <div className="font-mono text-xs text-[#4E5E55]">Settling reserved credits</div>
          </div>
        ) : null}

        {isSummary ? (
          <SettlementResult
            variant={state === 'no_answer' ? 'no_answer' : 'complete'}
            connectedSeconds={connectedSeconds}
            reducedMotion={reducedMotion}
          />
        ) : null}

        {isBrowser ? (
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2F6B4F]/15 text-[#173F32]">
              <Mic className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="font-mono text-xs font-medium text-[#2F6B4F]">Listening...</div>
            <VoiceWaveform mode="live" reducedMotion={reducedMotion} compact />
            <span className="rounded-full bg-[#2F6B4F] px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-[#FAF5EC]">
              FREE IN PILOT
            </span>
          </div>
        ) : null}
      </div>

      {/* Bottom micro-bar unifying rate context on mobile and desktop */}
      <div className="flex items-center justify-between gap-2 border-t border-[rgba(23,63,50,0.08)] pt-3 text-[11px]">
        <span className="font-medium text-[#4E5E55]">
          {isBrowser
            ? 'Zero PSTN dial · Zero wallet deduction'
            : isConnected || isEnding || isSettling || state === 'complete'
              ? 'Connected billing'
              : 'Ringing ≠ connected usage'}
        </span>
        <span className="font-mono font-semibold text-[#173F32]">
          {isBrowser
            ? 'Free in Pilot'
            : isConnected || isEnding || isSettling || state === 'complete'
              ? '₹3.50 – ₹7.00 / min'
              : '₹0.00'}
        </span>
      </div>
    </div>
  );
}
