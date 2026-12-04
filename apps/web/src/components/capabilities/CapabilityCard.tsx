'use client';

import { CapabilityVisual } from '@/components/capabilities/CapabilityVisuals';
import { type CapabilityIndex, type CapabilityItem } from '@/components/capabilities/types';
import { cn } from '@/lib/cn';

interface CapabilityCardProps {
  item: CapabilityItem;
  isActive: boolean;
  isEntered: boolean;
  reducedMotion: boolean;
  onHover: (index: CapabilityIndex | null) => void;
  onSelect: (index: CapabilityIndex) => void;
}

export function CapabilityCard({
  item,
  isActive,
  isEntered,
  reducedMotion,
  onHover,
  onSelect,
}: CapabilityCardProps) {
  return (
    <article
      tabIndex={0}
      aria-current={isActive ? 'true' : undefined}
      onMouseEnter={() => onHover(item.index)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(item.index)}
      onBlur={() => onHover(null)}
      onClick={() => onSelect(item.index)}
      style={{
        transitionDelay: reducedMotion ? '0ms' : `${item.index * 70}ms`,
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      className={cn(
        'flex h-full cursor-pointer flex-col justify-between rounded-[28px] border bg-[#FAF5EC] p-6 text-center transition-[transform,border-color,box-shadow,opacity] duration-500 sm:p-7 focus-visible:outline-2 focus-visible:outline-[var(--cosmivo-forest)]',
        reducedMotion || isEntered ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
        isActive
          ? '-translate-y-1 border-[#2F6B4F]/65 shadow-[0_14px_30px_rgba(23,63,50,0.09)] ring-1 ring-[#2F6B4F]/20'
          : 'border-[rgba(23,63,50,0.12)] shadow-[0_2px_10px_rgba(23,63,50,0.03)] hover:border-[rgba(23,63,50,0.28)]',
        reducedMotion && isActive && 'translate-y-0',
      )}
    >
      {/* Title and exact copy — intentionally NO icons beside title */}
      <div>
        <h3 className="mx-auto max-w-[240px] font-display text-lg font-bold leading-snug text-[var(--cosmivo-forest)] sm:text-xl">
          {item.title}
        </h3>
        <p className="mt-3 text-sm leading-relaxed text-[var(--cosmivo-muted)]">
          {item.description}
        </p>
      </div>

      {/* Animated workflow illustration at bottom of card */}
      <div className="mt-6 flex min-h-[104px] items-center justify-center rounded-2xl border border-[rgba(23,63,50,0.08)] bg-[#F3E6D2]/45 px-3 py-3">
        <CapabilityVisual kind={item.visual} isActive={isActive} reducedMotion={reducedMotion} />
      </div>
    </article>
  );
}
