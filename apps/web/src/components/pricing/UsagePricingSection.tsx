'use client';

import { useRef } from 'react';
import { BillingDemo } from '@/components/pricing/BillingDemo';
import { PricingCards } from '@/components/pricing/PricingCards';
import { PricingHeader } from '@/components/pricing/PricingHeader';
import { useBillingDemo } from '@/components/pricing/useBillingDemo';

export function UsagePricingSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const demo = useBillingDemo(sectionRef);

  return (
    <section
      ref={sectionRef}
      id="pricing"
      aria-label="Connected-call pricing demonstration"
      className="border-t border-[#DDD6C8] bg-[#FFFFFF] py-16 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="rounded-[28px] border border-[rgba(23,63,50,0.12)] bg-[#F3E6D2]/65 p-5 sm:p-8 lg:p-10">
          <PricingHeader isEntered={demo.isEntered} reducedMotion={demo.reducedMotion} />

          <BillingDemo demo={demo} />

          <PricingCards
            highlightedCard={demo.highlightedCard}
            hoveredCard={demo.hoveredCard}
            isEntered={demo.isEntered}
            reducedMotion={demo.reducedMotion}
            onHoverCard={demo.setHoveredCard}
          />
        </div>
      </div>
    </section>
  );
}
