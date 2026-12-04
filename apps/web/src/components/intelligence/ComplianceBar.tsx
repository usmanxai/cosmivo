'use client';

import { COMPLIANCE_ITEMS } from '@/components/intelligence/types';
import { cn } from '@/lib/cn';

interface ComplianceBarProps {
  complianceCount: number;
  isEntered: boolean;
  reducedMotion: boolean;
}

export function ComplianceBar({
  complianceCount,
  isEntered,
  reducedMotion,
}: ComplianceBarProps) {
  const revealed = reducedMotion || isEntered;

  return (
    <div
      style={{ transitionDelay: reducedMotion ? '0ms' : '320ms' }}
      className={cn(
        'mx-auto mt-8 max-w-4xl rounded-2xl border border-[rgba(23,63,50,0.12)] bg-[#FAF6EE] px-4 py-3.5 shadow-[0_6px_18px_rgba(23,63,50,0.04)] transition-[opacity,transform] duration-500 sm:mt-10 sm:px-6',
        revealed ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0',
      )}
    >
      <div className="grid gap-3 md:grid-cols-3 md:gap-0 md:divide-x md:divide-[rgba(23,63,50,0.12)]">
        {COMPLIANCE_ITEMS.map((item, idx) => {
          const verified = reducedMotion || complianceCount > idx;

          return (
            <div
              key={item.id}
              className="flex items-center justify-start gap-2.5 md:justify-center md:px-4"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,transform] duration-300',
                  verified
                    ? 'scale-100 border-[#3A8E42] bg-[#3A8E42] text-[#FAF6EE]'
                    : 'scale-95 border-[#7F9B73]/65 bg-transparent text-transparent',
                )}
              >
                <svg className="h-3 w-3" viewBox="0 0 14 14" fill="none">
                  <path
                    d="M3.2 7.4 5.8 10l5-5.6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={verified && !reducedMotion ? 'cosmivo-lc-check-draw' : undefined}
                  />
                </svg>
              </span>
              <span
                className={cn(
                  'text-xs font-medium transition-colors duration-300 sm:text-[13px]',
                  verified ? 'text-[#173F32]' : 'text-[#61766B]',
                )}
              >
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
