'use client';

import { ArrowDown, RotateCcw } from 'lucide-react';
import { LifecycleCard } from '@/components/lifecycle/LifecycleCard';
import { LifecycleCenter } from '@/components/lifecycle/LifecycleCenter';
import { type LifecycleTimelineState } from '@/components/lifecycle/useCallLifecycle';
import { lifecycleSteps } from '@/components/lifecycle/types';
import { cn } from '@/lib/cn';

interface MobileLifecycleProps {
  lifecycle: LifecycleTimelineState;
}

export function MobileLifecycle({ lifecycle }: MobileLifecycleProps) {
  const { activeStep, reducedMotion, setHoveredStep, setInteractionPaused } = lifecycle;

  return (
    <div
      className="mx-auto max-w-xl lg:hidden"
      onMouseEnter={() => setInteractionPaused(true)}
      onMouseLeave={() => {
        setHoveredStep(null);
        setInteractionPaused(false);
      }}
    >
      {/* Compact Cosmivo Voice status hub at top of mobile/tablet stack */}
      <div className="mb-4 flex justify-center">
        <LifecycleCenter activeStep={activeStep} reducedMotion={reducedMotion} />
      </div>

      {/* Incoming signal anchor into Step 01 */}
      <div aria-hidden="true" className="flex flex-col items-center">
        <span
          className={cn(
            'h-2.5 w-2.5 rounded-full border-2 border-[#F3E6D2] transition-colors duration-300',
            activeStep === 0 ? 'bg-[#2F6B4F]' : 'bg-[#7F9B73]',
          )}
        />
        <span className="h-5 border-l-2 border-dotted border-[rgba(23,63,50,0.22)]" />
      </div>

      <div className="flex flex-col">
        {lifecycleSteps.map((step, idx) => {
          const isStepActive = activeStep === step.index;
          const isConnectorActive = activeStep === step.index;
          const isLast = idx === lifecycleSteps.length - 1;

          return (
            <div key={step.number} className="flex flex-col items-center">
              <LifecycleCard
                step={step}
                isActive={isStepActive}
                reducedMotion={reducedMotion}
                onHoverChange={setHoveredStep}
                className="w-full"
              />

              {!isLast ? (
                <div
                  aria-hidden="true"
                  className="relative flex h-10 w-6 flex-col items-center justify-between py-0.5"
                >
                  <span className="h-full border-l-2 border-dotted border-[rgba(23,63,50,0.22)]" />
                  {isConnectorActive && !reducedMotion ? (
                    <span className="cosmivo-lc-vertical-signal absolute left-1/2 top-1 h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 border-[#F3E6D2] bg-[#2F6B4F]" />
                  ) : null}
                  <ArrowDown
                    strokeWidth={2}
                    className={cn(
                      'absolute -bottom-0.5 h-3.5 w-3.5 bg-[#F3E6D2] transition-colors duration-300',
                      isConnectorActive ? 'text-[#2F6B4F]' : 'text-[#61766B]',
                    )}
                  />
                </div>
              ) : (
                <div
                  aria-hidden="true"
                  className="mt-1 flex flex-col items-center gap-1.5 pt-1 text-[#61766B]"
                >
                  <span className="h-4 border-l-2 border-dotted border-[rgba(23,63,50,0.22)]" />
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] px-3 py-1 font-mono text-[11px] font-medium transition-colors duration-300',
                      activeStep === 3 ? 'border-[#2F6B4F]/35 text-[#173F32]' : 'text-[#61766B]',
                    )}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Repeats for next lead
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
