'use client';

import { useEffect, useRef } from 'react';
import { USE_CASES, type UseCaseId } from '@/components/intelligence/types';
import { cn } from '@/lib/cn';

interface UseCaseTabsProps {
  activeUseCase: UseCaseId;
  isEntered: boolean;
  reducedMotion: boolean;
  onSelect: (id: UseCaseId) => void;
}

export function UseCaseTabs({
  activeUseCase,
  isEntered,
  reducedMotion,
  onSelect,
}: UseCaseTabsProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Partial<Record<UseCaseId, HTMLButtonElement | null>>>({});

  // Scroll the active tab horizontally within an overflowing mobile strip without affecting page vertical scroll
  useEffect(() => {
    const container = listRef.current;
    const activeButton = buttonRefs.current[activeUseCase];
    if (!container || !activeButton) return;
    if (container.scrollWidth <= container.clientWidth + 2) return;

    const targetLeft =
      activeButton.offsetLeft - container.clientWidth / 2 + activeButton.offsetWidth / 2;

    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [activeUseCase, reducedMotion]);

  const revealed = reducedMotion || isEntered;

  return (
    <div
      style={{ transitionDelay: reducedMotion ? '0ms' : '180ms' }}
      className={cn(
        'mt-7 transition-[opacity,transform] duration-500 sm:mt-8',
        revealed ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0',
      )}
    >
      <div
        ref={listRef}
        role="tablist"
        aria-label="Call intelligence use cases"
        className="-mx-4 flex touch-pan-x snap-x items-center gap-2.5 overflow-x-auto px-4 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0 lg:flex-wrap lg:justify-center lg:overflow-visible lg:pb-0"
      >
        {USE_CASES.map((item) => {
          const isActive = item.id === activeUseCase;
          return (
            <button
              key={item.id}
              ref={(el) => {
                buttonRefs.current[item.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls="cosmivo-intelligence-panel"
              onClick={() => onSelect(item.id)}
              className={cn(
                'touch-manipulation inline-flex min-h-[40px] shrink-0 snap-start cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-xs transition-[background-color,border-color,color,transform,box-shadow] duration-200 sm:text-[13px] focus-visible:outline-2 focus-visible:outline-[var(--cosmivo-forest)]',
                isActive
                  ? 'border-[#2F6B4F] bg-[#DCEAD6] font-semibold text-[#173F32] shadow-[0_2px_10px_rgba(23,63,50,0.08)] ring-1 ring-[#2F6B4F]/20 lg:-translate-y-[1px]'
                  : 'border-[rgba(23,63,50,0.14)] bg-[#FAF4EA] font-medium text-[#4E5E55] hover:border-[#2F6B4F]/45 hover:bg-[#FAF6EE] hover:text-[#173F32]',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex h-3 w-3 shrink-0 items-center justify-center rounded-full transition-colors duration-200',
                  isActive
                    ? 'bg-[#2F6B4F] ring-2 ring-[#2F6B4F]/20'
                    : 'border border-[#61766B]/65 bg-transparent',
                )}
              >
                {isActive && <span className="h-1 w-1 rounded-full bg-[#FAF6EE]" />}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
