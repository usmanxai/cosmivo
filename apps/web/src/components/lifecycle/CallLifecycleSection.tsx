'use client';

import { LifecycleDiagram } from '@/components/lifecycle/LifecycleDiagram';
import { LifecycleHeader } from '@/components/lifecycle/LifecycleHeader';
import { MobileLifecycle } from '@/components/lifecycle/MobileLifecycle';
import { useCallLifecycle } from '@/components/lifecycle/useCallLifecycle';

export function CallLifecycleSection() {
  const lifecycle = useCallLifecycle();

  return (
    <section
      id="call-flow"
      aria-label="Call Lifecycle"
      className="border-t border-[rgba(23,63,50,0.12)] bg-[#F3E6D2] py-16 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <LifecycleHeader />

        <div className="mt-10 sm:mt-12">
          <LifecycleDiagram lifecycle={lifecycle} />
          <MobileLifecycle lifecycle={lifecycle} />
        </div>
      </div>
    </section>
  );
}
