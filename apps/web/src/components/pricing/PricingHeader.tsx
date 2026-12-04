'use client';

import { cn } from '@/lib/cn';

interface PricingHeaderProps {
  isEntered: boolean;
  reducedMotion: boolean;
}

export function PricingHeader({ isEntered, reducedMotion }: PricingHeaderProps) {
  return (
    <div className="max-w-2xl">
      <div
        className={cn(
          'font-mono text-xs font-semibold uppercase tracking-[0.14em] text-[#2F6B4F] transition-[opacity,transform] duration-500',
          reducedMotion || isEntered ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0',
        )}
      >
        TRANSPARENT BILLING
      </div>
      <h2
        style={{ transitionDelay: reducedMotion ? '0ms' : '40ms' }}
        className={cn(
          'mt-2 font-display text-2xl font-bold leading-tight text-[#173F32] transition-[opacity,transform] duration-500 sm:text-3xl',
          reducedMotion || isEntered ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
        )}
      >
        Pay only for connected call time
      </h2>
      <p
        style={{ transitionDelay: reducedMotion ? '0ms' : '110ms' }}
        className={cn(
          'mt-3 text-sm leading-relaxed text-[#3E4B44] transition-[opacity,transform] duration-500 sm:text-base',
          reducedMotion || isEntered ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
        )}
      >
        No mandatory monthly software fee during the pilot. Credits are reserved prior to a dial and
        settled down to connected seconds—never paying for unanswered rings.
      </p>
    </div>
  );
}
