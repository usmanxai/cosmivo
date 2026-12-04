'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';

const NORMAL_HOLD_MS = 1560;
const NORMAL_EXIT_MS = 440;
const REDUCED_HOLD_MS = 420;
const REDUCED_EXIT_MS = 240;
const MAX_INIT_WAIT_MS = 6000;

export function CosmivoSplash() {
  const { loading: authLoading } = useAuth();
  const [minDelayElapsed, setMinDelayElapsed] = useState(false);
  const [maxWaitElapsed, setMaxWaitElapsed] = useState(false);
  const [unmounted, setUnmounted] = useState(false);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    reducedMotionRef.current = prefersReduced;

    const holdTimer = window.setTimeout(
      () => setMinDelayElapsed(true),
      prefersReduced ? REDUCED_HOLD_MS : NORMAL_HOLD_MS,
    );

    const safetyTimer = window.setTimeout(() => setMaxWaitElapsed(true), MAX_INIT_WAIT_MS);

    return () => {
      window.clearTimeout(holdTimer);
      window.clearTimeout(safetyTimer);
    };
  }, []);

  const isExiting = minDelayElapsed && (!authLoading || maxWaitElapsed);

  useEffect(() => {
    if (!isExiting || unmounted) {
      return;
    }

    const unmountTimer = window.setTimeout(
      () => setUnmounted(true),
      reducedMotionRef.current ? REDUCED_EXIT_MS : NORMAL_EXIT_MS,
    );

    return () => window.clearTimeout(unmountTimer);
  }, [isExiting, unmounted]);

  if (unmounted) {
    return null;
  }

  return (
    <div
      role="status"
      aria-label="Cosmivo loading"
      aria-hidden={isExiting}
      style={{ width: '100vw', height: '100dvh' }}
      className={cn(
        'cosmivo-splash fixed inset-0 z-[100] grid grid-rows-[1fr_auto_1fr] items-center justify-items-center overflow-hidden bg-[#F3E6D2] px-6 py-[max(1.75rem,env(safe-area-inset-bottom))] select-none',
        isExiting ? 'pointer-events-none opacity-0' : 'opacity-100',
      )}
    >
      <div aria-hidden="true" />

      <div className="flex flex-col items-center text-center">
        <div
          className="cosmivo-splash-logo"
          style={{
            width: 'clamp(180px, 28vw, 340px)',
            aspectRatio: '1024 / 341',
          }}
        >
          {/* Official unmodified Cosmivo logo asset */}
          <Image
            src="/brand/cosmivo-logo.png"
            alt="Cosmivo"
            width={1024}
            height={341}
            priority
            className="h-auto w-full select-none object-contain"
          />
        </div>

        <p className="cosmivo-splash-tagline font-display mt-5 text-[clamp(0.875rem,1.4vw,1.0625rem)] font-medium tracking-[0.06em] text-[#173F32] sm:mt-6">
          Beyond human hours.
        </p>
      </div>

      <p className="cosmivo-splash-credit self-end text-xs font-medium tracking-[0.04em] text-[#526752]">
        by Cosmic Digitalz
      </p>
    </div>
  );
}
