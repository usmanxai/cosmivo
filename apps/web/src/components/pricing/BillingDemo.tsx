'use client';

import { CallInterface } from '@/components/pricing/CallInterface';
import { LeadTrigger } from '@/components/pricing/LeadTrigger';
import { SettlementResult } from '@/components/pricing/SettlementResult';
import { UsageIndicator } from '@/components/pricing/UsageIndicator';
import { type BillingScenario } from '@/components/pricing/types';
import { type BillingDemoSnapshot } from '@/components/pricing/useBillingDemo';
import { cn } from '@/lib/cn';

interface BillingDemoProps {
  demo: BillingDemoSnapshot;
}

const SCENARIO_PILLS: readonly { id: BillingScenario; label: string }[] = [
  { id: 'connected', label: 'Connected Call' },
  { id: 'unanswered', label: 'Unanswered Call (₹0)' },
  { id: 'browser_test', label: 'Browser Voice Test' },
] as const;

export function BillingDemo({ demo }: BillingDemoProps) {
  const {
    state,
    scenario,
    connectedSeconds,
    speaker,
    isEntered,
    reducedMotion,
    hoveredCard,
    setInteractionPaused,
  } = demo;

  // Under prefers-reduced-motion (when not inspecting a pricing card), show the crisp static breakdown
  if (reducedMotion && hoveredCard === null) {
    return (
      <div className="mt-7">
        <SettlementResult variant="reduced_static" reducedMotion={reducedMotion} />
      </div>
    );
  }

  return (
    <div
      style={{ transitionDelay: reducedMotion ? '0ms' : '160ms' }}
      onMouseEnter={() => setInteractionPaused(true)}
      onMouseLeave={() => setInteractionPaused(false)}
      className={cn(
        'mt-7 rounded-[28px] border border-[rgba(23,63,50,0.12)] bg-[#FFFFFF]/75 p-4 transition-[opacity,transform] duration-500 sm:p-6',
        reducedMotion || isEntered ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
      )}
    >
      {/* Scenario phase pills showing which loop segment is playing */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="status" aria-live="off">
          {SCENARIO_PILLS.map((pill) => {
            const active = scenario === pill.id;
            return (
              <span
                key={pill.id}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wide transition-colors duration-300',
                  active
                    ? 'border-[#2F6B4F]/40 bg-[#2F6B4F] text-[#FAF5EC]'
                    : 'border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] text-[#4E5E55]',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    active ? 'bg-[#F3E6D2]' : 'bg-[#7F9B73]/50',
                  )}
                />
                {pill.label}
              </span>
            );
          })}
        </div>

        <span className="font-mono text-[10px] text-[#61766B]">
          {demo.isPaused ? 'Paused on focus' : 'Live billing simulation'}
        </span>
      </div>

      {/* Desktop & Tablet 3-column interactive billing layout; Mobile shows CallInterface cleanly on top */}
      <div className="grid gap-4 lg:grid-cols-12 lg:items-stretch">
        <div className="hidden lg:col-span-3 lg:flex lg:flex-col lg:justify-center">
          <LeadTrigger state={state} scenario={scenario} reducedMotion={reducedMotion} />
        </div>

        <div className="lg:col-span-5">
          <CallInterface
            state={state}
            scenario={scenario}
            connectedSeconds={connectedSeconds}
            speaker={speaker}
            reducedMotion={reducedMotion}
          />
        </div>

        <div className="lg:col-span-4 lg:flex lg:flex-col lg:justify-center">
          <UsageIndicator
            state={state}
            connectedSeconds={connectedSeconds}
            reducedMotion={reducedMotion}
          />
        </div>
      </div>
    </div>
  );
}
