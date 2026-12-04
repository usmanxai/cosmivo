'use client';

import { ArrowRight, ShieldCheck, Wallet, Webhook } from 'lucide-react';
import {
  type BillingDemoState,
  type BillingScenario,
  DEMO_CALLERS,
} from '@/components/pricing/types';
import { cn } from '@/lib/cn';

interface LeadTriggerProps {
  state: BillingDemoState;
  scenario: BillingScenario;
  reducedMotion: boolean;
}

export function LeadTrigger({ state, scenario, reducedMotion }: LeadTriggerProps) {
  const caller = DEMO_CALLERS[scenario];
  const isBrowserTest = state === 'browser_test';
  const isReserved =
    state === 'reserve' ||
    state === 'dialing' ||
    state === 'ringing' ||
    state === 'connected' ||
    state === 'conversation' ||
    state === 'ending';
  const isReleased = state === 'settling' || state === 'complete' || state === 'no_answer';

  return (
    <div className="flex flex-col gap-3">
      {/* Incoming Lead Card */}
      <div
        className={cn(
          'rounded-2xl border bg-[#FAF5EC] p-4 transition-[opacity,transform,border-color] duration-500',
          state === 'lead'
            ? 'border-[#2F6B4F]/45 shadow-[0_8px_20px_rgba(23,63,50,0.06)]'
            : 'border-[rgba(23,63,50,0.12)]',
          state === 'lead' && !reducedMotion && 'cosmivo-bd-lead-in',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#2F6B4F]">
            <Webhook className="h-3.5 w-3.5" aria-hidden="true" />
            {isBrowserTest ? 'Studio Mic' : 'New Lead'}
          </span>
          <span className="rounded-full bg-[#7F9B73]/18 px-2 py-0.5 font-mono text-[10px] font-medium text-[#173F32]">
            {caller.source}
          </span>
        </div>

        <div className="mt-2.5 text-sm font-semibold text-[#173F32]">{caller.name}</div>
        <div className="mt-0.5 font-mono text-xs text-[#4E5E55]">{caller.phone}</div>

        {/* Signal moving toward Cosmivo */}
        <div className="mt-3 flex items-center gap-2 border-t border-[rgba(23,63,50,0.08)] pt-2.5">
          <span className="font-mono text-[10px] font-medium text-[#4E5E55]">
            {isBrowserTest
              ? 'Sandbox active'
              : state === 'lead'
                ? 'Preparing call'
                : 'Routed to Cosmivo'}
          </span>
          <span
            aria-hidden="true"
            className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-[#7F9B73]/25"
          >
            {state === 'lead' && !reducedMotion ? (
              <span className="cosmivo-bd-lead-signal absolute top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#2F6B4F]" />
            ) : null}
          </span>
          <ArrowRight className="h-3.5 w-3.5 text-[#2F6B4F]" aria-hidden="true" />
        </div>
      </div>

      {/* Phase 2 — Credit Reservation indicator */}
      <div
        className={cn(
          'rounded-2xl border bg-[#FAF5EC] p-4 transition-[border-color,background-color,box-shadow] duration-500',
          state === 'reserve'
            ? 'border-[#2F6B4F]/45 shadow-[0_8px_20px_rgba(23,63,50,0.06)]'
            : 'border-[rgba(23,63,50,0.12)]',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#173F32]">
            <Wallet className="h-4 w-4 text-[#2F6B4F]" aria-hidden="true" />
            Credits reserved
          </span>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors duration-300',
              isBrowserTest
                ? 'bg-[#7F9B73]/20 text-[#173F32]'
                : isReleased
                  ? 'bg-[#2F6B4F] text-[#FAF5EC]'
                  : isReserved
                    ? 'bg-[#7F9B73]/25 text-[#173F32]'
                    : 'bg-[#61766B]/14 text-[#4E5E55]',
            )}
          >
            {isBrowserTest
              ? 'Pilot Free'
              : isReleased
                ? state === 'no_answer'
                  ? 'Released'
                  : 'Settled'
                : isReserved
                  ? 'Reserved'
                  : 'Ready'}
          </span>
        </div>

        <p className="mt-1.5 flex items-center gap-1.5 text-xs leading-snug text-[#4E5E55]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2F6B4F]" aria-hidden="true" />
          {isBrowserTest
            ? 'Browser testing never touches wallet credits.'
            : isReleased
              ? state === 'no_answer'
                ? 'Zero connected seconds; hold released.'
                : 'Final hold adjusted to connected seconds.'
              : 'Capacity held before dialing—not charged yet.'}
        </p>
      </div>
    </div>
  );
}
