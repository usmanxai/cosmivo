'use client';

import { PhoneCall, RefreshCw, Shield, Webhook } from 'lucide-react';
import {
  LIFECYCLE_EASING,
  type LifecycleStep,
  type LifecycleStepIndex,
} from '@/components/lifecycle/types';
import { cn } from '@/lib/cn';

interface LifecycleCardProps {
  step: LifecycleStep;
  isActive: boolean;
  reducedMotion: boolean;
  onHoverChange?: (step: LifecycleStepIndex | null) => void;
  className?: string;
}

const CONVERSATION_BAR_HEIGHTS = [7, 13, 9, 16, 11, 14, 7] as const;

function StepIcon({
  step,
  isActive,
  reducedMotion,
}: {
  step: LifecycleStep;
  isActive: boolean;
  reducedMotion: boolean;
}) {
  if (step.microKind === 'trigger') {
    return (
      <Webhook
        aria-hidden="true"
        strokeWidth={1.75}
        className={cn(
          'h-5 w-5 transition-transform duration-500',
          isActive && !reducedMotion && 'cosmivo-lc-icon-pulse',
        )}
      />
    );
  }

  if (step.microKind === 'safety') {
    return (
      <span className="relative inline-flex h-5 w-5 items-center justify-center" aria-hidden="true">
        <Shield strokeWidth={1.75} className="h-5 w-5" />
        <svg
          viewBox="0 0 24 24"
          className="pointer-events-none absolute inset-0 h-5 w-5"
          fill="none"
        >
          <path
            d="M9 12.2l2 2 4-4.2"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={cn(
              isActive && !reducedMotion ? 'cosmivo-lc-check-draw' : undefined,
            )}
          />
        </svg>
      </span>
    );
  }

  if (step.microKind === 'conversation') {
    return (
      <PhoneCall
        aria-hidden="true"
        strokeWidth={1.75}
        className={cn(
          'h-5 w-5 transition-transform duration-500',
          isActive && !reducedMotion && 'scale-[1.04]',
        )}
      />
    );
  }

  return (
    <RefreshCw
      aria-hidden="true"
      strokeWidth={1.75}
      className={cn(
        'h-5 w-5',
        isActive && !reducedMotion && 'cosmivo-lc-sync-turn',
      )}
    />
  );
}

function StepMicroIndicator({
  step,
  isActive,
  reducedMotion,
}: {
  step: LifecycleStep;
  isActive: boolean;
  reducedMotion: boolean;
}) {
  if (step.microKind === 'conversation') {
    return (
      <div
        aria-hidden="true"
        className="flex h-5 items-center gap-[2.5px]"
      >
        {CONVERSATION_BAR_HEIGHTS.map((height, idx) => (
          <span
            key={idx}
            style={{
              height: `${height}px`,
              animationDelay: `${idx * 90}ms`,
            }}
            className={cn(
              'w-[2.5px] rounded-full transition-colors duration-300',
              isActive ? 'bg-[#2F6B4F]' : 'bg-[#7F9B73]/55',
              isActive && !reducedMotion && 'cosmivo-lc-mini-wave',
            )}
          />
        ))}
      </div>
    );
  }

  if (!isActive || reducedMotion) {
    return <span className="h-5" aria-hidden="true" />;
  }

  if (step.microKind === 'trigger') {
    return (
      <div aria-hidden="true" className="flex h-5 items-center gap-1.5">
        <span className="font-mono text-[10px] font-medium tracking-wide text-[#61766B]">
          CRM
        </span>
        <span className="relative h-[2px] w-7 overflow-hidden rounded-full bg-[#7F9B73]/30">
          <span className="cosmivo-lc-data-in absolute top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#2F6B4F]" />
        </span>
      </div>
    );
  }

  if (step.microKind === 'safety') {
    return (
      <span
        aria-hidden="true"
        className="cosmivo-lc-fade-in inline-flex h-5 items-center font-mono text-[10px] font-medium tracking-wide text-[#2F6B4F]"
      >
        Verified
      </span>
    );
  }

  return (
    <div aria-hidden="true" className="flex h-5 items-center gap-1.5">
      <span className="relative h-[2px] w-7 overflow-hidden rounded-full bg-[#7F9B73]/30">
        <span className="cosmivo-lc-data-out absolute top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#2F6B4F]" />
      </span>
      <span className="font-mono text-[10px] font-medium tracking-wide text-[#61766B]">
        CRM
      </span>
    </div>
  );
}

export function LifecycleCard({
  step,
  isActive,
  reducedMotion,
  onHoverChange,
  className,
}: LifecycleCardProps) {
  return (
    <article
      tabIndex={0}
      aria-current={isActive ? 'step' : undefined}
      onMouseEnter={() => onHoverChange?.(step.index)}
      onMouseLeave={() => onHoverChange?.(null)}
      onFocus={() => onHoverChange?.(step.index)}
      onBlur={() => onHoverChange?.(null)}
      style={{
        transitionTimingFunction: LIFECYCLE_EASING,
        transform: isActive && !reducedMotion ? 'translateY(-4px)' : 'translateY(0)',
      }}
      className={cn(
        'group relative rounded-[26px] border bg-[#FAF5EC] p-5 transition-[transform,border-color,box-shadow,opacity] duration-500 sm:p-6 focus-visible:outline-2 focus-visible:outline-[#173F32]',
        isActive
          ? 'border-[#2F6B4F]/45 opacity-100 shadow-[0_14px_32px_rgba(23,63,50,0.08)]'
          : 'border-[rgba(23,63,50,0.12)] opacity-[0.92] shadow-[0_2px_10px_rgba(23,63,50,0.03)] hover:border-[rgba(23,63,50,0.25)] hover:opacity-100',
        className,
      )}
    >
      <div className="flex items-start gap-4">
        <div
          className={cn(
            'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-colors duration-500',
            isActive
              ? 'bg-[#7F9B73]/28 text-[#173F32]'
              : 'bg-[#7F9B73]/14 text-[#173F32]/85',
          )}
        >
          <StepIcon
            key={`${step.number}-${isActive ? 'on' : 'off'}`}
            step={step}
            isActive={isActive}
            reducedMotion={reducedMotion}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wider transition-colors duration-500',
                isActive
                  ? 'bg-[#2F6B4F] text-[#FAF5EC]'
                  : 'bg-[#61766B]/14 text-[#4E5E55]',
              )}
            >
              <span>STEP {step.number}</span>
              {isActive ? (
                <span className="sr-only"> (current active stage)</span>
              ) : null}
            </span>

            <StepMicroIndicator
              key={`micro-${step.number}-${isActive ? 'on' : 'off'}`}
              step={step}
              isActive={isActive}
              reducedMotion={reducedMotion}
            />
          </div>

          <h3 className="mt-2.5 font-display text-base font-bold leading-snug text-[#173F32] sm:text-[1.0625rem]">
            {step.title}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4E5E55]">{step.description}</p>
        </div>
      </div>
    </article>
  );
}
