'use client';

import { forwardRef } from 'react';
import { Phone } from 'lucide-react';
import { type IntelligencePhase } from '@/components/intelligence/types';
import { cn } from '@/lib/cn';

const AI_BAR_HEIGHTS = [10, 16, 24, 14, 30, 22, 16, 28, 18, 13, 9];
const CUSTOMER_BAR_HEIGHTS = [9, 14, 22, 30, 18, 28, 20, 14, 24, 15, 10];

interface LiveCallPanelProps {
  phase: IntelligencePhase;
  timer: string;
  callActive: boolean;
  timerVisible: boolean;
  isEntered: boolean;
  reducedMotion: boolean;
}

export const LiveCallPanel = forwardRef<HTMLDivElement, LiveCallPanelProps>(function LiveCallPanel(
  { phase, timer, callActive, timerVisible, isEntered, reducedMotion },
  ref,
) {
  const aiSpeaking = !reducedMotion && phase === 'ai-speaking';
  const customerSpeaking =
    !reducedMotion &&
    (phase === 'customer-speaking' ||
      phase === 'extracting-interest' ||
      phase === 'extracting-time' ||
      phase === 'extracting-location');

  const revealed = reducedMotion || isEntered;

  return (
    <div
      style={{ transitionDelay: reducedMotion ? '0ms' : '240ms' }}
      className={cn(
        'relative flex items-center transition-[opacity,transform] duration-500 lg:pl-7',
        revealed ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
      )}
    >
      {/* Subtle concentric sage pulse + phone source badge (not a phone device mockup) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-8 top-1/2 hidden h-40 w-40 -translate-y-1/2 items-center justify-center lg:flex"
      >
        <span
          className={cn(
            'absolute h-36 w-36 rounded-full bg-[#7F9B73]/10 transition-opacity duration-500',
            callActive ? 'opacity-100' : 'opacity-45',
            !reducedMotion && callActive && 'cosmivo-ci-halo',
          )}
        />
        <span
          className={cn(
            'absolute h-24 w-24 rounded-full bg-[#7F9B73]/16 transition-opacity duration-500',
            callActive ? 'opacity-100' : 'opacity-50',
          )}
        />
      </div>

      {/* Main Live AI Call Card */}
      <div
        ref={ref}
        className={cn(
          'relative z-10 w-full rounded-[22px] border bg-[#FAF6EE] p-5 shadow-[0_14px_34px_rgba(23,63,50,0.06)] transition-[border-color,box-shadow] duration-500 sm:p-6',
          callActive
            ? 'border-[rgba(47,107,79,0.28)] shadow-[0_16px_38px_rgba(23,63,50,0.08)]'
            : 'border-[rgba(23,63,50,0.12)]',
        )}
      >
        {/* Docked left call indicator orb on desktop matching visual reference */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute -left-5 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[rgba(23,63,50,0.14)] bg-[#FAF6EE] text-[#2F6B4F] shadow-[0_4px_12px_rgba(23,63,50,0.08)] transition-colors duration-300 lg:flex',
            callActive ? 'border-[#2F6B4F]/40 text-[#173F32]' : 'text-[#61766B]',
          )}
        >
          <Phone className="h-4 w-4" strokeWidth={2.1} />
        </div>

        {/* Panel Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={cn(
                'inline-block h-2.5 w-2.5 rounded-full transition-colors duration-300',
                callActive
                  ? 'bg-[#3A8E42] shadow-[0_0_0_4px_rgba(58,142,66,0.18)]'
                  : 'bg-[#7F9B73]/55',
              )}
            />
            <span className="font-display text-sm font-semibold text-[#173F32] sm:text-[15px]">
              Live AI Call
            </span>
          </div>

          {/* Compact mobile-only phone source badge so narrow viewports keep the icon safely inset */}
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[rgba(23,63,50,0.14)] bg-[#F3E6D2]/60 text-[#2F6B4F] lg:hidden"
          >
            <Phone className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
        </div>

        {/* Dual Speaker Waveform Rows */}
        <div className="mt-5 space-y-4">
          {/* AI Speaker Row */}
          <div className="flex items-center gap-3.5">
            <span
              className={cn(
                'inline-flex min-w-[74px] items-center justify-center rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors duration-300',
                aiSpeaking
                  ? 'bg-[#DCEAD6] font-semibold text-[#173F32]'
                  : 'bg-[#EDE8DC] text-[#4E5E55]',
              )}
            >
              AI
            </span>

            <div
              aria-hidden="true"
              className="flex h-8 flex-1 items-center justify-between gap-[3px] px-1"
            >
              {AI_BAR_HEIGHTS.map((height, idx) => (
                <span
                  key={idx}
                  style={{
                    height: `${height}px`,
                    animationDelay: `${idx * 65}ms`,
                  }}
                  className={cn(
                    'w-[3px] rounded-full transition-[background-color,transform,opacity] duration-300',
                    aiSpeaking
                      ? 'cosmivo-ci-wave-active bg-[#2F6B4F]'
                      : reducedMotion
                        ? 'scale-y-[0.72] bg-[#2F6B4F]/80 opacity-85'
                        : 'cosmivo-ci-wave-idle bg-[#7F9B73]/70 opacity-75',
                  )}
                />
              ))}
            </div>
          </div>

          {/* Customer Speaker Row */}
          <div className="flex items-center gap-3.5">
            <span
              className={cn(
                'inline-flex min-w-[74px] items-center justify-center rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors duration-300',
                customerSpeaking
                  ? 'bg-[#DCEAD6] font-semibold text-[#173F32]'
                  : 'bg-[#EDE8DC] text-[#4E5E55]',
              )}
            >
              Customer
            </span>

            <div
              aria-hidden="true"
              className="flex h-8 flex-1 items-center justify-between gap-[3px] px-1"
            >
              {CUSTOMER_BAR_HEIGHTS.map((height, idx) => (
                <span
                  key={idx}
                  style={{
                    height: `${height}px`,
                    animationDelay: `${idx * 55}ms`,
                  }}
                  className={cn(
                    'w-[3px] rounded-full transition-[background-color,transform,opacity] duration-300',
                    customerSpeaking
                      ? phase === 'customer-speaking'
                        ? 'cosmivo-ci-wave-active bg-[#2F6B4F]'
                        : 'cosmivo-ci-wave-listening bg-[#3A8E42]'
                      : reducedMotion
                        ? 'scale-y-[0.82] bg-[#2F6B4F] opacity-90'
                        : 'scale-y-[0.38] bg-[#7F9B73]/55 opacity-60',
                  )}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Call Timer Pill */}
        <div className="mt-5 flex justify-center border-t border-[rgba(23,63,50,0.08)] pt-3.5">
          <span
            className={cn(
              'rounded-full bg-[#DCEAD6] px-3.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#173F32] transition-opacity duration-300',
              timerVisible ? 'opacity-100' : 'opacity-45',
            )}
          >
            {timer}
          </span>
        </div>
      </div>
    </div>
  );
});
