'use client';

import { type LifecycleStepIndex, lifecycleSteps } from '@/components/lifecycle/types';
import { cn } from '@/lib/cn';

interface LifecycleCenterProps {
  activeStep: LifecycleStepIndex | null;
  reducedMotion: boolean;
}

const ENGINE_BARS = [
  { height: 12, delay: '0ms', duration: '0.72s' },
  { height: 24, delay: '110ms', duration: '0.64s' },
  { height: 16, delay: '220ms', duration: '0.78s' },
  { height: 38, delay: '60ms', duration: '0.58s' },
  { height: 18, delay: '170ms', duration: '0.74s' },
  { height: 26, delay: '280ms', duration: '0.66s' },
  { height: 12, delay: '140ms', duration: '0.76s' },
] as const;

export function LifecycleCenter({ activeStep, reducedMotion }: LifecycleCenterProps) {
  const isConversationLive = activeStep === 2;
  const statusText =
    activeStep !== null ? lifecycleSteps[activeStep].engineStatus : 'Cosmivo Voice Engine';

  return (
    <div className="relative flex flex-col items-center justify-center py-2">
      <div className="relative flex h-[216px] w-[216px] items-center justify-center">
        {/* Outer subtle concentric ring */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 rounded-full border border-[rgba(23,63,50,0.08)] bg-[#FAF5EC]/35 transition-transform duration-700',
            isConversationLive && !reducedMotion && 'cosmivo-lc-center-ring',
          )}
        />

        {/* Middle sage concentric ring */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-4 rounded-full border bg-[#FAF5EC]/65 transition-colors duration-500',
            isConversationLive ? 'border-[#2F6B4F]/30' : 'border-[#7F9B73]/25',
          )}
        />

        {/* Core engine disc */}
        <div
          className={cn(
            'relative z-10 flex h-[148px] w-[148px] flex-col items-center justify-center rounded-full border bg-[#FAF5EC] px-3 text-center transition-[border-color,box-shadow] duration-500',
            isConversationLive
              ? 'border-[#2F6B4F]/35 shadow-[0_12px_28px_rgba(23,63,50,0.08)]'
              : 'border-[rgba(23,63,50,0.12)] shadow-[0_6px_18px_rgba(23,63,50,0.05)]',
          )}
        >
          {/* Generic CSS voice waveform bars (intentionally not recreating wordmark) */}
          <div
            aria-hidden="true"
            className="flex h-11 items-center justify-center gap-[5px]"
          >
            {ENGINE_BARS.map((bar, idx) => (
              <span
                key={idx}
                style={{
                  height: `${bar.height}px`,
                  animationDelay: bar.delay,
                  animationDuration: isConversationLive ? bar.duration : '2.6s',
                }}
                className={cn(
                  'w-[4px] rounded-full transition-colors duration-500',
                  isConversationLive ? 'bg-[#2F6B4F]' : 'bg-[#7F9B73]',
                  !reducedMotion &&
                    (isConversationLive ? 'cosmivo-lc-wave-active' : 'cosmivo-lc-wave-idle'),
                )}
              />
            ))}
          </div>

          <span className="mt-2 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-[#61766B]">
            COSMIVO VOICE
          </span>
        </div>
      </div>

      {/* Dynamic operational status pill beneath the waveform core */}
      <div className="mt-2 flex h-7 items-center justify-center">
        <span
          key={statusText}
          aria-live="polite"
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-medium transition-colors duration-300',
            !reducedMotion && 'cosmivo-lc-status-enter',
            isConversationLive
              ? 'border-[#2F6B4F]/30 bg-[#2F6B4F]/10 text-[#173F32]'
              : 'border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] text-[#4E5E55]',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'h-1.5 w-1.5 rounded-full transition-colors duration-300',
              isConversationLive ? 'bg-[#2F6B4F]' : 'bg-[#7F9B73]',
            )}
          />
          {statusText}
        </span>
      </div>
    </div>
  );
}
