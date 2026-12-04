'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { Bot, MicOff, PhoneCall, PhoneOff, Users, Volume2 } from 'lucide-react';
import { cn } from '@/lib/cn';

type PhonePhase = 'dialing' | 'calling' | 'connected';

const PHONE_WAVE_BARS = [
  { height: 8, bg: 'bg-[#7F9B73]/75', duration: '0.82s', delay: '0ms' },
  { height: 14, bg: 'bg-[#2F6B4F]/85', duration: '0.68s', delay: '90ms' },
  { height: 22, bg: 'bg-[#2F6B4F]', duration: '0.62s', delay: '160ms' },
  { height: 16, bg: 'bg-[#173F32]', duration: '0.74s', delay: '40ms' },
  { height: 32, bg: 'bg-[#173F32]', duration: '0.58s', delay: '120ms' },
  { height: 24, bg: 'bg-[#2F6B4F]', duration: '0.66s', delay: '200ms' },
  { height: 30, bg: 'bg-[#2F6B4F]', duration: '0.60s', delay: '70ms' },
  { height: 18, bg: 'bg-[#7F9B73]', duration: '0.72s', delay: '140ms' },
  { height: 10, bg: 'bg-[#7F9B73]/75', duration: '0.80s', delay: '230ms' },
] as const;

const PHASE_TIMINGS: readonly { phase: PhonePhase; ms: number }[] = [
  { phase: 'dialing', ms: 2100 },
  { phase: 'calling', ms: 2400 },
  { phase: 'connected', ms: 4400 },
] as const;

export function HeroCallPhone() {
  const [phase, setPhase] = useState<PhonePhase>('calling');
  const [seconds, setSeconds] = useState(1);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      return;
    }

    let stepIdx = 1; // Start gracefully on "Calling..." matching hero composition
    let elapsedInPhase = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(100, now - lastTs);
      lastTs = now;
      elapsedInPhase += dt;

      const current = PHASE_TIMINGS[stepIdx];
      if (elapsedInPhase >= current.ms) {
        elapsedInPhase = 0;
        stepIdx = (stepIdx + 1) % PHASE_TIMINGS.length;
        const nextPhase = PHASE_TIMINGS[stepIdx].phase;
        setPhase(nextPhase);
        if (nextPhase === 'connected') {
          setSeconds(1);
        }
      } else if (current.phase === 'connected') {
        const nextSec = Math.min(4, 1 + Math.floor(elapsedInPhase / 1050));
        setSeconds((prev) => (prev === nextSec ? prev : nextSec));
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const effectivePhase: PhonePhase = reducedMotion ? 'calling' : phase;
  const isConnected = effectivePhase === 'connected';
  const isCalling = effectivePhase === 'calling';

  const centerStatus =
    effectivePhase === 'dialing'
      ? 'Dialing...'
      : effectivePhase === 'calling'
        ? 'Calling...'
        : `Connected · 00:0${seconds}`;

  const chipStatus =
    effectivePhase === 'dialing'
      ? 'Preparing audio...'
      : effectivePhase === 'calling'
        ? 'Connecting...'
        : 'Voice stream live';

  return (
    <div
      className="relative mx-auto flex w-full max-w-[380px] items-center justify-center py-4 sm:py-6"
      aria-label="Live Cosmivo AI phone call preview"
    >
      {/* Concentric soft sage halo rings behind phone */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute h-[320px] w-[320px] rounded-full bg-[#7F9B73]/16 sm:h-[380px] sm:w-[380px]',
          !reducedMotion && 'cosmivo-hero-halo-outer',
        )}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[240px] w-[240px] rounded-full bg-[#7F9B73]/22 sm:h-[290px] sm:w-[290px]"
      />

      {/* Stylized 9:16 phone frame anchored cleanly */}
      <div className="relative z-10 w-[264px] sm:w-[290px]">
        {/* Top-right restrained vector accent lines */}
        <svg
          aria-hidden="true"
          viewBox="0 0 36 36"
          className="pointer-events-none -right-6 -top-5 hidden h-8 w-8 text-[#173F32] sm:absolute sm:block"
          fill="none"
        >
          <path
            d="M8 14L14 6M15 20L26 15M18 28L28 28"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>

        {/* Left floating context chip (moves inside edge on narrow screens) */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute -left-2 top-16 z-20 flex items-center gap-2 rounded-full border border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] px-3 py-1.5 shadow-[0_8px_20px_rgba(23,63,50,0.08)] sm:-left-12 sm:top-20',
            !reducedMotion && 'cosmivo-hero-float-left',
          )}
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#7F9B73]/22 text-[#2F6B4F]">
            <Users className="h-3 w-3" />
          </span>
          <span className="whitespace-nowrap text-xs font-medium text-[#173F32]">
            Lead received
          </span>
        </div>

        {/* Right floating status chip */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute -right-2 bottom-24 z-20 flex items-center gap-2 rounded-full border border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] px-3 py-1.5 shadow-[0_8px_20px_rgba(23,63,50,0.08)] sm:-right-12 sm:bottom-28',
            !reducedMotion && 'cosmivo-hero-float-right',
          )}
        >
          <span
            className={cn(
              'h-2 w-2 rounded-full transition-colors duration-300',
              isConnected ? 'bg-[#2F6B4F]' : 'bg-[#7F9B73]',
              !reducedMotion && 'cosmivo-bd-dial-dot',
            )}
          />
          <span className="whitespace-nowrap text-xs font-medium text-[#173F32]">
            {chipStatus}
          </span>
        </div>

        {/* Phone Body (strict 9:16 portrait aspect ratio) */}
        <div className="flex aspect-[9/16] flex-col justify-between rounded-[40px] border-[8px] border-[#173F32] bg-[#FAF5EC] px-5 pb-6 pt-5 shadow-[0_24px_50px_-14px_rgba(23,63,50,0.22)]">
          <div>
            {/* Official unmodified Cosmivo logo */}
            <div className="flex justify-center pt-1">
              <Image
                src="/brand/cosmivo-logo.png"
                alt="Cosmivo"
                width={1024}
                height={341}
                priority
                className="h-[19px] w-auto select-none object-contain"
              />
            </div>

            {/* AI Employee identity header */}
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-[rgba(23,63,50,0.08)] bg-[#F3E6D2]/65 px-3 py-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E8D9C1] text-[#173F32]">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="truncate font-display text-xs font-bold text-[#173F32] sm:text-sm">
                  Cosmivo AI Employee
                </div>
                <div className="truncate text-[11px] text-[#4E5E55]">Sales &amp; Enquiry Agent</div>
              </div>
            </div>
          </div>

          {/* Central call pulse medallion */}
          <div className="flex flex-1 flex-col items-center justify-center">
            <div className="relative flex h-28 w-28 items-center justify-center">
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-0 rounded-full bg-[#7F9B73]/20 transition-transform duration-700',
                  !reducedMotion && 'cosmivo-hero-ring-slow',
                )}
              />
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-3.5 rounded-full bg-[#7F9B73]/30 transition-transform duration-500',
                  !reducedMotion && 'cosmivo-hero-ring-inner',
                )}
              />
              <div
                className={cn(
                  'relative z-10 flex h-16 w-16 items-center justify-center rounded-full shadow-[0_10px_22px_rgba(47,107,79,0.28)] transition-colors duration-500',
                  isConnected ? 'bg-[#173F32]' : 'bg-[#2F6B4F]',
                )}
              >
                <PhoneCall
                  aria-hidden="true"
                  className={cn(
                    'h-7 w-7 text-[#FAF5EC]',
                    isCalling && !reducedMotion && 'cosmivo-bd-ring-tilt',
                  )}
                />
              </div>
            </div>

            <div className="mt-3 font-display text-lg font-bold tracking-tight text-[#173F32] tabular-nums">
              {centerStatus}
            </div>

            {/* Waveform bars */}
            <div
              aria-hidden="true"
              className="mt-4 flex h-9 items-center justify-center gap-1.5"
            >
              {PHONE_WAVE_BARS.map((bar, idx) => (
                <span
                  key={idx}
                  style={{
                    height: `${bar.height}px`,
                    animationDuration: isConnected ? bar.duration : '1.4s',
                    animationDelay: bar.delay,
                    transform:
                      effectivePhase === 'dialing' && !isConnected ? 'scaleY(0.45)' : undefined,
                  }}
                  className={cn(
                    'w-[3.5px] rounded-full transition-transform duration-300',
                    bar.bg,
                    !reducedMotion &&
                      (isConnected
                        ? 'cosmivo-bd-wave-bar'
                        : isCalling
                          ? 'cosmivo-hero-wave-calm'
                          : undefined),
                  )}
                />
              ))}
            </div>
          </div>

          {/* Minimal decorative call control bar */}
          <div aria-hidden="true" className="mt-2 flex items-center justify-center gap-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EFE3CF] text-[#173F32]">
              <MicOff className="h-4 w-4" />
            </span>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#C83E31] text-[#FFFFFF] shadow-sm">
              <PhoneOff className="h-4 w-4" />
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EFE3CF] text-[#173F32]">
              <Volume2 className="h-4 w-4" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
