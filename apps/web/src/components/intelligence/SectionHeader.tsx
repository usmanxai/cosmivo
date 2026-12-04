'use client';

import { cn } from '@/lib/cn';

interface SectionHeaderProps {
  isEntered: boolean;
  reducedMotion: boolean;
}

export function SectionHeader({ isEntered, reducedMotion }: SectionHeaderProps) {
  const revealed = reducedMotion || isEntered;

  return (
    <div className="mx-auto max-w-3xl text-center">
      {/* Eyebrow: explicitly no decorative horizontal lines beside label */}
      <div
        className={cn(
          'font-mono text-xs font-semibold uppercase tracking-[0.14em] text-[#173F32] transition-[opacity,transform] duration-500',
          revealed ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0',
        )}
      >
        USE CASES &amp; CALL INTELLIGENCE
      </div>

      <h2
        style={{ transitionDelay: reducedMotion ? '0ms' : '60ms' }}
        className={cn(
          'mx-auto mt-2.5 max-w-2xl font-display text-2xl font-bold leading-tight text-[var(--cosmivo-forest)] transition-[opacity,transform] duration-500 sm:text-3xl lg:text-[2.35rem]',
          revealed ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0',
        )}
      >
        Every phone call ends with clean, actionable CRM data
      </h2>

      <p
        style={{ transitionDelay: reducedMotion ? '0ms' : '120ms' }}
        className={cn(
          'mx-auto mt-3.5 max-w-2xl text-sm leading-relaxed text-[var(--cosmivo-muted)] transition-[opacity,transform] duration-500 sm:text-base',
          revealed ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0',
        )}
      >
        Stop scrubbing through raw audio recordings manually. Cosmivo transcribes every
        conversation, extracts custom fields you define, and enforces compliance guardrails on
        every dial.
      </p>
    </div>
  );
}
