'use client';

import { Check, PhoneOff } from 'lucide-react';
import { cn } from '@/lib/cn';

interface SettlementResultProps {
  variant: 'complete' | 'no_answer' | 'reduced_static';
  connectedSeconds?: number;
  reducedMotion: boolean;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `00:${s < 10 ? `0${s}` : `${s}`}`;
}

export function SettlementResult({
  variant,
  connectedSeconds = 4,
  reducedMotion,
}: SettlementResultProps) {
  if (variant === 'reduced_static') {
    return (
      <div className="rounded-2xl border border-[rgba(23,63,50,0.14)] bg-[#FAF5EC] p-5">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#2F6B4F]">
          Billing Timing Model
        </div>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-[rgba(23,63,50,0.12)] bg-[#FFFFFF] p-3">
            <div className="font-mono text-xs text-[#61766B]">Dialing</div>
            <div className="mt-1 font-mono text-lg font-bold text-[#173F32]">₹0.00</div>
          </div>
          <div className="rounded-xl border border-[rgba(23,63,50,0.12)] bg-[#FFFFFF] p-3">
            <div className="font-mono text-xs text-[#61766B]">Ringing</div>
            <div className="mt-1 font-mono text-lg font-bold text-[#173F32]">₹0.00</div>
          </div>
          <div className="rounded-xl border border-[#2F6B4F]/35 bg-[#7F9B73]/16 p-3">
            <div className="font-mono text-xs text-[#173F32]">Connected</div>
            <div className="mt-1 font-mono text-sm font-bold text-[#173F32]">Usage starts</div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'no_answer') {
    return (
      <div
        className={cn(
          'w-full rounded-xl border border-[rgba(23,63,50,0.14)] bg-[#FFFFFF] p-4 text-left',
          !reducedMotion && 'cosmivo-lc-fade-in',
        )}
      >
        <div className="flex items-center gap-2 font-mono text-xs font-bold tracking-wider text-[#173F32]">
          <PhoneOff className="h-4 w-4 text-[#61766B]" aria-hidden="true" />
          NO ANSWER
        </div>

        <dl className="mt-3 space-y-2 border-t border-[rgba(23,63,50,0.08)] pt-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#4E5E55]">Connected time</dt>
            <dd className="font-mono font-semibold text-[#173F32]">00:00</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#4E5E55]">Connected-call charge</dt>
            <dd className="font-mono font-bold text-[#173F32]">₹0.00</dd>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 font-medium text-[#2F6B4F]">
            <dt>Reserved credits released</dt>
            <dd>
              <Check className="h-4 w-4" aria-hidden="true" />
            </dd>
          </div>
        </dl>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'w-full rounded-xl border border-[#2F6B4F]/30 bg-[#FFFFFF] p-4 text-left',
        !reducedMotion && 'cosmivo-lc-fade-in',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-wider text-[#2F6B4F]">
          <Check className="h-4 w-4" aria-hidden="true" />
          CALL COMPLETED
        </div>
        <span className="rounded-full bg-[#2F6B4F]/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#2F6B4F]">
          Usage settled ✓
        </span>
      </div>

      <dl className="mt-3 space-y-2 border-t border-[rgba(23,63,50,0.08)] pt-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#4E5E55]">Connected time</dt>
          <dd className="font-mono font-semibold text-[#173F32]">
            {formatSeconds(connectedSeconds)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#4E5E55]">Unanswered ringing</dt>
          <dd className="font-mono font-semibold text-[#173F32]">₹0.00</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#4E5E55]">Billing</dt>
          <dd className="font-semibold text-[#2F6B4F]">Connected seconds only</dd>
        </div>
      </dl>
    </div>
  );
}
