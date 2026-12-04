'use client';

import { cn } from '@/lib/cn';

interface VoiceWaveformProps {
  mode: 'idle' | 'live' | 'flat';
  reducedMotion: boolean;
  compact?: boolean;
}

const WAVE_BARS = [
  { height: 12, duration: '0.70s', delay: '0ms' },
  { height: 22, duration: '0.58s', delay: '90ms' },
  { height: 16, duration: '0.76s', delay: '170ms' },
  { height: 30, duration: '0.54s', delay: '50ms' },
  { height: 18, duration: '0.68s', delay: '220ms' },
  { height: 26, duration: '0.62s', delay: '130ms' },
  { height: 14, duration: '0.74s', delay: '260ms' },
  { height: 21, duration: '0.64s', delay: '80ms' },
  { height: 11, duration: '0.78s', delay: '190ms' },
] as const;

export function VoiceWaveform({ mode, reducedMotion, compact = false }: VoiceWaveformProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex items-center justify-center',
        compact ? 'h-8 gap-[3.5px]' : 'h-10 gap-1.5',
      )}
    >
      {WAVE_BARS.map((bar, idx) => {
        const isLive = mode === 'live';
        const isFlat = mode === 'flat';

        return (
          <span
            key={idx}
            style={{
              height: `${compact ? Math.round(bar.height * 0.85) : bar.height}px`,
              animationDuration: isLive ? bar.duration : undefined,
              animationDelay: isLive ? bar.delay : undefined,
              transform: isFlat ? 'scaleY(0.18)' : isLive ? undefined : 'scaleY(0.32)',
            }}
            className={cn(
              'w-[3.5px] rounded-full transition-[transform,background-color,opacity] duration-300',
              isLive
                ? 'bg-[#2F6B4F] opacity-100'
                : isFlat
                  ? 'bg-[#61766B]/35 opacity-60'
                  : 'bg-[#7F9B73]/55 opacity-70',
              isLive && !reducedMotion && 'cosmivo-bd-wave-bar',
            )}
          />
        );
      })}
    </div>
  );
}
