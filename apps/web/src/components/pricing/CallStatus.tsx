'use client';

import { type BillingDemoState } from '@/components/pricing/types';
import { cn } from '@/lib/cn';

interface CallStatusProps {
  state: BillingDemoState;
  reducedMotion: boolean;
}

export function CallStatus({ state, reducedMotion }: CallStatusProps) {
  const isConnected = state === 'connected' || state === 'conversation';
  const isRinging = state === 'ringing';
  const isDialing = state === 'dialing';
  const isNoAnswer = state === 'no_answer';
  const isComplete = state === 'ending' || state === 'settling' || state === 'complete';
  const isBrowser = state === 'browser_test';

  let label = 'Preparing call';
  if (isDialing) label = 'DIALING';
  else if (isRinging) label = 'RINGING';
  else if (isConnected) label = 'CONNECTED';
  else if (isComplete) label = 'Call completed';
  else if (isNoAnswer) label = 'NO ANSWER';
  else if (isBrowser) label = 'Browser Voice Test';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[11px] font-semibold tracking-wider transition-colors duration-300',
        isConnected
          ? 'border-[#2F6B4F]/40 bg-[#2F6B4F] text-[#FAF5EC]'
          : isBrowser
            ? 'border-[#2F6B4F]/30 bg-[#7F9B73]/25 text-[#173F32]'
            : isNoAnswer
              ? 'border-[rgba(23,63,50,0.16)] bg-[#F3E6D2] text-[#173F32]'
              : 'border-[rgba(23,63,50,0.14)] bg-[#FFFFFF] text-[#4E5E55]',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-2 w-2 rounded-full transition-colors duration-300',
          isConnected
            ? 'bg-[#F3E6D2]'
            : isRinging || isDialing
              ? 'bg-[#7F9B73]'
              : isBrowser
                ? 'bg-[#2F6B4F]'
                : 'bg-[#61766B]',
          isConnected && !reducedMotion && 'cosmivo-bd-status-dot',
        )}
      />
      <span>{label}</span>
    </span>
  );
}
