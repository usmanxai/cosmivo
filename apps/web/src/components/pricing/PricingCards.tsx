'use client';

import { Mic, PhoneCall, PhoneOff } from 'lucide-react';
import { type PricingCardKind } from '@/components/pricing/types';
import { cn } from '@/lib/cn';

interface PricingCardsProps {
  highlightedCard: PricingCardKind | null;
  hoveredCard: PricingCardKind | null;
  isEntered: boolean;
  reducedMotion: boolean;
  onHoverCard: (card: PricingCardKind | null) => void;
}

interface CardSpec {
  kind: PricingCardKind;
  title: string;
  rate: string;
  note: string;
  orderClass: string;
  staggerMs: number;
  isAnchor?: boolean;
  badgeText: string;
}

const CARDS: readonly CardSpec[] = [
  {
    kind: 'unconnected',
    title: 'Unconnected Calls',
    rate: '₹0.00',
    note: 'Busy, no-answer & failed dials auto-refunded',
    orderClass: 'order-2 md:order-1',
    staggerMs: 80,
    badgeText: 'No-answer · Busy · Failed',
  },
  {
    kind: 'connected',
    title: 'Connected Call Rate',
    rate: '₹3.50 – ₹7.00 / min',
    note: 'Billed pro-rata by connected seconds',
    orderClass: 'order-1 md:order-2',
    staggerMs: 0,
    isAnchor: true,
    badgeText: 'Connected seconds only',
  },
  {
    kind: 'browser_test',
    title: 'Browser Call Testing',
    rate: 'Free in Pilot',
    note: 'Test voice agents over browser mic cleanly',
    orderClass: 'order-3 md:order-3',
    staggerMs: 160,
    badgeText: 'Browser mic agent testing',
  },
] as const;

function CardIcon({ kind }: { kind: PricingCardKind }) {
  if (kind === 'unconnected') return <PhoneOff className="h-4 w-4" aria-hidden="true" />;
  if (kind === 'connected') return <PhoneCall className="h-4 w-4" aria-hidden="true" />;
  return <Mic className="h-4 w-4" aria-hidden="true" />;
}

export function PricingCards({
  highlightedCard,
  hoveredCard,
  isEntered,
  reducedMotion,
  onHoverCard,
}: PricingCardsProps) {
  return (
    <div className="mt-6 grid gap-4 md:grid-cols-3 md:items-stretch">
      {CARDS.map((card) => {
        const isActive = highlightedCard === card.kind;
        const isDirectlyHovered = hoveredCard === card.kind;

        return (
          <article
            key={card.kind}
            tabIndex={0}
            aria-current={isActive ? 'true' : undefined}
            onMouseEnter={() => onHoverCard(card.kind)}
            onMouseLeave={() => onHoverCard(null)}
            onFocus={() => onHoverCard(card.kind)}
            onBlur={() => onHoverCard(null)}
            style={{
              transitionDelay: reducedMotion ? '0ms' : `${220 + card.staggerMs}ms`,
            }}
            className={cn(
              card.orderClass,
              'group relative flex flex-col justify-between rounded-[24px] border p-5 transition-[transform,border-color,box-shadow,background-color,opacity] duration-500 focus-visible:outline-2 focus-visible:outline-[#173F32]',
              reducedMotion || isEntered ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
              isActive
                ? '-translate-y-1 border-[#2F6B4F]/55 bg-[#FFFFFF] shadow-[0_12px_28px_rgba(23,63,50,0.09)]'
                : card.isAnchor
                  ? 'border-[rgba(23,63,50,0.22)] bg-[#FFFFFF] shadow-[0_4px_14px_rgba(23,63,50,0.04)] hover:border-[#2F6B4F]/45'
                  : 'border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] hover:border-[rgba(23,63,50,0.28)]',
              reducedMotion && isActive && 'translate-y-0',
            )}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#61766B]">
                  <span
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-lg transition-colors duration-300',
                      isActive
                        ? 'bg-[#2F6B4F] text-[#FAF5EC]'
                        : 'bg-[#7F9B73]/18 text-[#173F32]',
                    )}
                  >
                    <CardIcon kind={card.kind} />
                  </span>
                  <span>{card.title}</span>
                </div>

                {isActive ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#2F6B4F]/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#2F6B4F]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#2F6B4F]" aria-hidden="true" />
                    {isDirectlyHovered ? 'Inspecting' : 'Live'}
                  </span>
                ) : null}
              </div>

              <div className="mt-3 font-mono text-xl font-bold text-[#173F32] sm:text-2xl">
                {card.rate}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#4E5E55]">{card.note}</p>
            </div>

            <div className="mt-4 border-t border-[rgba(23,63,50,0.08)] pt-2.5 font-mono text-[11px] font-medium text-[#61766B]">
              {card.badgeText}
            </div>
          </article>
        );
      })}
    </div>
  );
}
