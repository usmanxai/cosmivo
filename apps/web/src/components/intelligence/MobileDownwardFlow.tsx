'use client';

import { cn } from '@/lib/cn';

interface MobileDownwardFlowProps {
  active: boolean;
  reducedMotion: boolean;
  label: string;
}

export function MobileDownwardFlow({
  active,
  reducedMotion,
  label,
}: MobileDownwardFlowProps) {
  return (
    <div
      aria-hidden="true"
      aria-label={label}
      className="relative flex h-11 w-full items-center justify-center lg:hidden"
    >
      <div className="relative flex h-full w-6 flex-col items-center justify-between py-0.5">
        {/* Vertical stem */}
        <span
          className={cn(
            'w-[2px] flex-1 rounded-full transition-colors duration-300',
            active || reducedMotion ? 'bg-[#4A8B4F]/75' : 'bg-[#7F9B73]/30',
          )}
        />

        {/* Animated downward traveling green signal dot */}
        {active && !reducedMotion && (
          <span className="cosmivo-ci-down-signal pointer-events-none absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-[#2F6B4F] ring-4 ring-[#7F9B73]/30" />
        )}

        {/* Downward Chevron Arrow */}
        <svg
          className={cn(
            'h-3.5 w-3.5 -mt-1 transition-colors duration-300',
            active || reducedMotion ? 'text-[#2F6B4F]' : 'text-[#7F9B73]/60',
          )}
          viewBox="0 0 14 10"
          fill="none"
        >
          <path
            d="M2.5 2.5 7 7.2 11.5 2.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
