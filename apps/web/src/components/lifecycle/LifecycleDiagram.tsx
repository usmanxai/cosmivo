'use client';

import { LifecycleCard } from '@/components/lifecycle/LifecycleCard';
import { LifecycleCenter } from '@/components/lifecycle/LifecycleCenter';
import { LifecycleConnector } from '@/components/lifecycle/LifecycleConnector';
import { type LifecycleTimelineState } from '@/components/lifecycle/useCallLifecycle';
import { lifecycleSteps } from '@/components/lifecycle/types';

interface LifecycleDiagramProps {
  lifecycle: LifecycleTimelineState;
}

export function LifecycleDiagram({ lifecycle }: LifecycleDiagramProps) {
  const {
    activeStep,
    isPaused,
    reducedMotion,
    getCyclePhasePosition,
    setHoveredStep,
    setInteractionPaused,
  } = lifecycle;

  const [step1, step2, step3, step4] = lifecycleSteps;

  return (
    <div
      className="relative mx-auto hidden max-w-[1060px] lg:block"
      onMouseEnter={() => setInteractionPaused(true)}
      onMouseLeave={() => {
        setHoveredStep(null);
        setInteractionPaused(false);
      }}
    >
      {/* Continuous clockwise SVG path, quadrant arrows, active stroke, and signal dot */}
      <LifecycleConnector
        activeStep={activeStep}
        reducedMotion={reducedMotion}
        isPaused={isPaused}
        getCyclePhasePosition={getCyclePhasePosition}
      />

      {/* Concept 3 symmetric 3x3 circular composition */}
      <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_236px_minmax(0,1fr)] items-center gap-x-6 gap-y-7">
        {/* Top (12 o'clock): STEP 01 */}
        <div className="col-span-3 flex justify-center">
          <LifecycleCard
            step={step1}
            isActive={activeStep === 0}
            reducedMotion={reducedMotion}
            onHoverChange={setHoveredStep}
            className="w-full max-w-[360px]"
          />
        </div>

        {/* Middle-left (9 o'clock): STEP 04 */}
        <div className="flex justify-end">
          <LifecycleCard
            step={step4}
            isActive={activeStep === 3}
            reducedMotion={reducedMotion}
            onHoverChange={setHoveredStep}
            className="w-full max-w-[340px]"
          />
        </div>

        {/* Dead center: Cosmivo Engine voice waveform & live state */}
        <div className="flex justify-center">
          <LifecycleCenter activeStep={activeStep} reducedMotion={reducedMotion} />
        </div>

        {/* Middle-right (3 o'clock): STEP 02 */}
        <div className="flex justify-start">
          <LifecycleCard
            step={step2}
            isActive={activeStep === 1}
            reducedMotion={reducedMotion}
            onHoverChange={setHoveredStep}
            className="w-full max-w-[340px]"
          />
        </div>

        {/* Bottom (6 o'clock): STEP 03 */}
        <div className="col-span-3 flex justify-center">
          <LifecycleCard
            step={step3}
            isActive={activeStep === 2}
            reducedMotion={reducedMotion}
            onHoverChange={setHoveredStep}
            className="w-full max-w-[368px]"
          />
        </div>
      </div>
    </div>
  );
}
