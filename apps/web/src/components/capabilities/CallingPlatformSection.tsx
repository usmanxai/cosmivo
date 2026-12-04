'use client';

import { useRef } from 'react';
import { CapabilityCard } from '@/components/capabilities/CapabilityCard';
import { PlatformConnectorArcs } from '@/components/capabilities/PlatformConnectorArcs';
import { capabilities } from '@/components/capabilities/types';
import { useCallingPlatform } from '@/components/capabilities/useCallingPlatform';
import { cn } from '@/lib/cn';

export function CallingPlatformSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const {
    activeIndex,
    isEntered,
    isPaused,
    reducedMotion,
    getSignalProgress,
    setHoveredIndex,
    selectIndex,
    setInteractionPaused,
  } = useCallingPlatform(sectionRef);

  return (
    <section
      ref={sectionRef}
      id="capabilities"
      aria-label="Calling platform capabilities"
      className="border-t border-[rgba(23,63,50,0.12)] bg-[var(--cosmivo-beige)] py-16 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Main heading only — CALLING PLATFORM eyebrow intentionally removed */}
        <h2
          className={cn(
            'mx-auto max-w-2xl text-center font-display text-2xl font-bold leading-tight text-[var(--cosmivo-forest)] transition-[opacity,transform] duration-500 sm:text-3xl lg:text-[2.25rem]',
            reducedMotion || isEntered ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
          )}
        >
          Built for speed-to-lead, outbound campaigns, and voice testing
        </h2>

        <div
          className="mt-8 sm:mt-10"
          onMouseEnter={() => setInteractionPaused(true)}
          onMouseLeave={() => {
            setHoveredIndex(null);
            setInteractionPaused(false);
          }}
        >
          {/* Desktop arched SVG connector paths & traveling signal dot */}
          <PlatformConnectorArcs
            activeIndex={activeIndex}
            reducedMotion={reducedMotion}
            isPaused={isPaused}
            getSignalProgress={getSignalProgress}
          />

          {/* Three always-visible capability cards */}
          <div className="grid gap-5 md:grid-cols-3 md:items-stretch lg:gap-6">
            {capabilities.map((item) => (
              <CapabilityCard
                key={item.title}
                item={item}
                isActive={activeIndex === item.index}
                isEntered={isEntered}
                reducedMotion={reducedMotion}
                onHover={setHoveredIndex}
                onSelect={selectIndex}
              />
            ))}
          </div>

          {/* Synchronized bottom indicator dots */}
          <div className="mt-7 flex items-center justify-center gap-2.5">
            {capabilities.map((item) => {
              const active = activeIndex === item.index;
              return (
                <button
                  key={item.title}
                  type="button"
                  aria-label={`Focus ${item.title}`}
                  aria-pressed={active}
                  onClick={() => selectIndex(item.index)}
                  className={cn(
                    'h-2.5 rounded-full transition-all duration-300 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--cosmivo-forest)]',
                    active
                      ? 'w-6 bg-[var(--cosmivo-forest)]'
                      : 'w-2.5 bg-[var(--cosmivo-sage-soft)]/50 hover:bg-[var(--cosmivo-sage-soft)]',
                  )}
                />
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
