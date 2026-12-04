'use client';

import { ArrowDown, CheckCircle2 } from 'lucide-react';
import { type BillingDemoState } from '@/components/pricing/types';
import { cn } from '@/lib/cn';

interface UsageIndicatorProps {
  state: BillingDemoState;
  connectedSeconds: number;
  reducedMotion: boolean;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `00:${s < 10 ? `0${s}` : `${s}`}`;
}

export function UsageIndicator({
  state,
  connectedSeconds,
  reducedMotion,
}: UsageIndicatorProps) {
  const isConnected = state === 'connected' || state === 'conversation';
  const isSettled = state === 'settling' || state === 'complete';
  const isNoAnswer = state === 'no_answer';
  const isBrowser = state === 'browser_test';
  const isPreConnect =
    state === 'lead' || state === 'reserve' || state === 'dialing' || state === 'ringing';

  return (
    <div className="flex flex-col gap-3">
      {/* Live Usage Panel */}
      <div
        className={cn(
          'rounded-2xl border bg-[#FAF5EC] p-4 transition-[border-color,box-shadow] duration-500',
          isConnected
            ? 'border-[#2F6B4F]/45 shadow-[0_8px_22px_rgba(23,63,50,0.07)]'
            : 'border-[rgba(23,63,50,0.12)]',
        )}
      >
        <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#61766B]">
          {isBrowser ? 'SANDBOX USAGE' : 'CONNECTED TIME'}
        </div>

        <div className="mt-1 flex items-baseline justify-between gap-2">
          <span className="font-mono text-2xl font-bold tabular-nums text-[#173F32]">
            {isBrowser ? 'FREE' : formatSeconds(connectedSeconds)}
          </span>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold',
              isConnected
                ? 'bg-[#2F6B4F]/12 text-[#173F32]'
                : 'bg-[#7F9B73]/18 text-[#4E5E55]',
            )}
          >
            {isBrowser
              ? 'Free in Pilot'
              : isPreConnect || isNoAnswer
                ? '₹0.00'
                : 'Connected usage'}
          </span>
        </div>

        <div className="mt-2.5 border-t border-[rgba(23,63,50,0.08)] pt-2.5">
          <div className="text-[11px] font-medium text-[#61766B]">Rate</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-[#173F32]">
            {isBrowser ? '₹0.00 (Pilot Sandbox)' : '₹3.50 – ₹7.00 / min'}
          </div>
          <div className="mt-0.5 text-xs text-[#4E5E55]">
            {isBrowser
              ? 'Browser mic testing included'
              : isPreConnect || isNoAnswer
                ? 'No connected-minute charge yet'
                : 'Billed by connected seconds'}
          </div>
        </div>
      </div>

      {/* Reserve-and-settle visual */}
      <div className="rounded-2xl border border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] p-4">
        <div className="flex flex-col gap-1.5 text-xs">
          <div
            className={cn(
              'flex items-center justify-between rounded-lg px-2.5 py-1.5 transition-colors duration-300',
              state === 'reserve' || isPreConnect
                ? 'bg-[#7F9B73]/18 font-semibold text-[#173F32]'
                : 'text-[#4E5E55]',
            )}
          >
            <span>Reserved credits</span>
            <span className="font-mono text-[10px] uppercase">Held</span>
          </div>

          <div className="flex justify-center" aria-hidden="true">
            <ArrowDown className="h-3.5 w-3.5 text-[#61766B]" />
          </div>

          <div
            className={cn(
              'flex items-center justify-between rounded-lg px-2.5 py-1.5 transition-colors duration-300',
              isConnected || state === 'ending'
                ? 'bg-[#2F6B4F]/14 font-semibold text-[#173F32]'
                : 'text-[#4E5E55]',
            )}
          >
            <span>Actual connected usage</span>
            <span className="font-mono text-[10px]">
              {isConnected || isSettled || state === 'ending'
                ? `${formatSeconds(connectedSeconds)} billed`
                : '₹0.00'}
            </span>
          </div>

          <div className="flex justify-center" aria-hidden="true">
            <ArrowDown className="h-3.5 w-3.5 text-[#61766B]" />
          </div>

          <div
            className={cn(
              'flex items-center justify-between rounded-lg px-2.5 py-1.5 transition-colors duration-300',
              isSettled || isNoAnswer
                ? 'bg-[#2F6B4F] font-semibold text-[#FAF5EC]'
                : 'text-[#4E5E55]',
            )}
          >
            <span>Unused reservation released</span>
            {isSettled || isNoAnswer ? (
              <CheckCircle2
                className={cn(
                  'h-3.5 w-3.5 shrink-0',
                  !reducedMotion && 'cosmivo-bd-check-pop',
                )}
                aria-hidden="true"
              />
            ) : (
              <span className="font-mono text-[10px]">Auto</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
