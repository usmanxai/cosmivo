'use client';

import { Check, Mic, PhoneCall, User } from 'lucide-react';
import { type CapabilityVisualKind } from '@/components/capabilities/types';
import { cn } from '@/lib/cn';

interface CapabilityVisualProps {
  kind: CapabilityVisualKind;
  isActive: boolean;
  reducedMotion: boolean;
}

const STUDIO_BAR_HEIGHTS = [8, 14, 22, 16, 28, 20, 26, 13, 8] as const;

function CallMedallion({
  isActive,
  reducedMotion,
}: {
  isActive: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div className="relative flex items-center justify-center">
      {/* Signal emission arcs */}
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className={cn(
          'absolute -right-2.5 -top-2.5 h-5 w-5 text-[var(--cosmivo-green)] transition-opacity duration-300',
          isActive ? 'opacity-100' : 'opacity-45',
          isActive && !reducedMotion && 'cosmivo-cap-wave-ping',
        )}
        fill="none"
      >
        <path
          d="M7 13a6 6 0 0 1 6-6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M4 13a9 9 0 0 1 9-9"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      <div
        className={cn(
          'flex h-12 w-12 items-center justify-center rounded-full shadow-[0_8px_18px_rgba(47,107,79,0.22)] transition-colors duration-300',
          isActive
            ? 'bg-[var(--cosmivo-green)] text-[#FAF5EC]'
            : 'bg-[#3C7B5B] text-[#FAF5EC]',
        )}
      >
        <PhoneCall
          className={cn('h-5 w-5', isActive && !reducedMotion && 'cosmivo-bd-ring-tilt')}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

function FlowDashes({
  isActive,
  reducedMotion,
}: {
  isActive: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div aria-hidden="true" className="relative flex w-8 items-center justify-center">
      <div className="h-[2px] w-full rounded-full bg-[var(--cosmivo-sage-soft)]/35" />
      {isActive && !reducedMotion ? (
        <span className="cosmivo-cap-flow-dot absolute left-0 h-2 w-2 rounded-full bg-[var(--cosmivo-green)]" />
      ) : null}
    </div>
  );
}

function CallbacksVisual({
  isActive,
  reducedMotion,
}: {
  isActive: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div aria-hidden="true" className="flex w-full items-center justify-center gap-3 px-2 py-2">
      {/* Mini web inquiry form */}
      <div className="relative w-[104px] rounded-xl border border-[rgba(23,63,50,0.14)] bg-[#FFFFFF] p-2.5 shadow-[0_4px_12px_rgba(23,63,50,0.04)]">
        <div className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--cosmivo-forest)]/45" />
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--cosmivo-sage-soft)]/70" />
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--cosmivo-border)]" />
        </div>

        <div className="mt-2 space-y-1.5">
          <div className="h-2 w-full rounded bg-[#EFE7D8]" />
          <div className="h-2 w-4/5 rounded bg-[#EFE7D8]" />
        </div>

        <div className="mt-2.5 flex justify-center">
          <span
            className={cn(
              'rounded-full px-2.5 py-0.5 font-mono text-[9px] font-semibold text-[#FAF5EC] transition-transform duration-300',
              isActive
                ? 'bg-[var(--cosmivo-green)]'
                : 'bg-[var(--cosmivo-sage-soft)]',
              isActive && !reducedMotion && 'cosmivo-cap-submit-press',
            )}
          >
            Submit
          </span>
        </div>

        {/* Crisp cursor arrow */}
        <svg
          viewBox="0 0 20 20"
          className={cn(
            'absolute -bottom-2 -right-2 h-5 w-5 text-[var(--cosmivo-forest)] drop-shadow-sm',
            isActive && !reducedMotion && 'cosmivo-cap-cursor-tap',
          )}
          fill="#FFFFFF"
        >
          <path
            d="M4 3l12 6-5.2 1.8L9 16 4 3z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      <FlowDashes isActive={isActive} reducedMotion={reducedMotion} />

      <CallMedallion isActive={isActive} reducedMotion={reducedMotion} />
    </div>
  );
}

function DialerVisual({
  isActive,
  reducedMotion,
}: {
  isActive: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div aria-hidden="true" className="flex w-full items-center justify-center gap-3 px-2 py-2">
      {/* Stacked validated E.164 contact rows */}
      <div className="flex w-[124px] flex-col gap-1.5">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            style={{ animationDelay: `${row * 180}ms` }}
            className={cn(
              'flex items-center justify-between gap-2 rounded-lg border border-[rgba(23,63,50,0.1)] bg-[#FFFFFF] px-2 py-1.5 shadow-[0_2px_6px_rgba(23,63,50,0.03)]',
              isActive && !reducedMotion && 'cosmivo-cap-row-pulse',
            )}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#E6EFEA] text-[var(--cosmivo-green)]">
                <User className="h-2.5 w-2.5" />
              </span>
              <span className="h-1.5 w-full rounded bg-[#EAE1CF]" />
            </div>
            <span
              className={cn(
                'flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[#FAF5EC] transition-colors duration-300',
                isActive ? 'bg-[var(--cosmivo-green)]' : 'bg-[var(--cosmivo-sage-soft)]',
              )}
            >
              <Check className="h-2.5 w-2.5" strokeWidth={2.6} />
            </span>
          </div>
        ))}
      </div>

      <FlowDashes isActive={isActive} reducedMotion={reducedMotion} />

      <CallMedallion isActive={isActive} reducedMotion={reducedMotion} />
    </div>
  );
}

function StudioVisual({
  isActive,
  reducedMotion,
}: {
  isActive: boolean;
  reducedMotion: boolean;
}) {
  return (
    <div aria-hidden="true" className="relative flex w-full items-center justify-center py-2">
      <div className="relative">
        {/* Clean minimal laptop screen */}
        <div className="flex h-[76px] w-[142px] items-center justify-center rounded-t-xl border-[2.5px] border-[var(--cosmivo-forest)] bg-[#FFFFFF] px-3 shadow-[0_6px_16px_rgba(23,63,50,0.05)]">
          <div className="flex h-9 items-center justify-center gap-1">
            {STUDIO_BAR_HEIGHTS.map((height, idx) => (
              <span
                key={idx}
                style={{
                  height: `${height}px`,
                  animationDelay: `${idx * 85}ms`,
                }}
                className={cn(
                  'w-[3px] rounded-full transition-colors duration-300',
                  isActive ? 'bg-[var(--cosmivo-green)]' : 'bg-[var(--cosmivo-sage-soft)]',
                  isActive && !reducedMotion && 'cosmivo-bd-wave-bar',
                )}
              />
            ))}
          </div>
        </div>
        {/* Slim laptop base */}
        <div className="mx-auto h-2 w-[166px] rounded-b-lg bg-[var(--cosmivo-forest)]" />

        {/* Overlapping microphone badge */}
        <div
          className={cn(
            'absolute -bottom-1 -right-3 flex h-10 w-10 items-center justify-center rounded-full border border-[rgba(23,63,50,0.14)] bg-[#FAF5EC] text-[var(--cosmivo-green)] shadow-[0_6px_14px_rgba(23,63,50,0.1)] transition-transform duration-300',
            isActive && !reducedMotion && 'cosmivo-cap-mic-breathe',
          )}
        >
          <Mic className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}

export function CapabilityVisual({ kind, isActive, reducedMotion }: CapabilityVisualProps) {
  if (kind === 'callbacks') {
    return <CallbacksVisual isActive={isActive} reducedMotion={reducedMotion} />;
  }
  if (kind === 'dialer') {
    return <DialerVisual isActive={isActive} reducedMotion={reducedMotion} />;
  }
  return <StudioVisual isActive={isActive} reducedMotion={reducedMotion} />;
}
