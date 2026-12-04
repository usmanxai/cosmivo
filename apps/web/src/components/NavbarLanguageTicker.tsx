'use client';

import { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { cn } from '@/lib/cn';

const NAVBAR_LANGUAGES = [
  { native: 'తెలుగు', label: 'Telugu', code: 'te' },
  { native: 'हिन्दी', label: 'Hindi', code: 'hi' },
  { native: 'தமிழ்', label: 'Tamil', code: 'ta' },
  { native: 'ಕನ್ನಡ', label: 'Kannada', code: 'kn' },
  { native: 'മലയാളം', label: 'Malayalam', code: 'ml' },
  { native: 'English', label: 'English', code: 'en' },
] as const;

export function NavbarLanguageTicker() {
  const [step, setStep] = useState<{ current: number; prev: number | null }>({
    current: 0,
    prev: null,
  });
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setStep((s) => ({
        current: (s.current + 1) % NAVBAR_LANGUAGES.length,
        prev: s.current,
      }));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [paused]);

  const active = NAVBAR_LANGUAGES[step.current];

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#173F32]/12 bg-white/55 px-1.5 py-0.5 text-[10.5px] font-medium text-[#173F32] min-[400px]:px-2 sm:gap-1.5 sm:px-2.5 sm:py-1 sm:text-xs"
      title={`Voice AI in ${active.native} (${active.label}) · Hover to pause`}
      aria-label="Supported voice languages rotating vertically: Telugu, Hindi, Tamil, Kannada, Malayalam, English"
    >
      <Globe
        className="h-3 w-3 shrink-0 text-[#2F6B4F] sm:h-3.5 sm:w-3.5"
        aria-hidden="true"
      />
      <div
        className="relative h-5 w-[56px] overflow-hidden min-[400px]:w-[66px] sm:h-6 sm:w-[86px] [mask-image:linear-gradient(to_bottom,transparent,black_14%,black_86%,transparent)]"
        aria-live="off"
      >
        {NAVBAR_LANGUAGES.map((item, idx) => {
          const isCurrent = idx === step.current;
          const isPrev = step.prev !== null && idx === step.prev;
          return (
            <span
              key={item.code}
              lang={item.code}
              aria-hidden={!isCurrent}
              className={cn(
                'absolute inset-0 flex items-center justify-center whitespace-nowrap font-semibold leading-snug text-[#173F32]',
                isCurrent && step.prev === null && 'opacity-100',
                isCurrent && step.prev !== null && 'lang-scroll-enter',
                isPrev && 'lang-scroll-exit',
                !isCurrent && !isPrev && 'pointer-events-none opacity-0',
              )}
            >
              {item.native}
            </span>
          );
        })}
      </div>
    </div>
  );
}
