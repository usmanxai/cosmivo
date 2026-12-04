'use client';

import {
  Calendar,
  CalendarCheck,
  Check,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileText,
  Flag,
  MapPin,
  MessageSquareText,
} from 'lucide-react';
import {
  type ChipIconKind,
  type ExtractionChipItem,
  type IntelligencePhase,
} from '@/components/intelligence/types';
import { cn } from '@/lib/cn';

function renderChipIcon(kind: ChipIconKind) {
  switch (kind) {
    case 'check':
      return <Check className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.75} />;
    case 'calendar':
      return <Calendar className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.2} />;
    case 'pin':
      return <MapPin className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.3} />;
    case 'calendar-check':
      return <CalendarCheck className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.2} />;
    case 'clock':
      return <Clock className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.3} />;
    case 'clipboard-check':
      return <ClipboardCheck className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.2} />;
    case 'message':
      return <MessageSquareText className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.2} />;
    case 'file-text':
      return <FileText className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.2} />;
    case 'flag':
      return <Flag className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.2} />;
    case 'clipboard-list':
      return <ClipboardList className="h-3 w-3 text-[#FAF6EE]" strokeWidth={2.2} />;
  }
}

interface ExtractionLayerProps {
  chips: [ExtractionChipItem, ExtractionChipItem, ExtractionChipItem];
  chipsVisible: [boolean, boolean, boolean];
  phase: IntelligencePhase;
  hoveredChip: 0 | 1 | 2 | null;
  reducedMotion: boolean;
  onHoverChip: (index: 0 | 1 | 2 | null) => void;
  setChipRef: (index: 0 | 1 | 2, el: HTMLButtonElement | null) => void;
}

export function ExtractionLayer({
  chips,
  chipsVisible,
  phase,
  hoveredChip,
  reducedMotion,
  onHoverChip,
  setChipRef,
}: ExtractionLayerProps) {
  const activeExtractingIndex =
    phase === 'extracting-interest'
      ? 0
      : phase === 'extracting-time'
        ? 1
        : phase === 'extracting-location'
          ? 2
          : null;

  return (
    <div className="relative z-10 flex flex-col items-center justify-center gap-3 sm:gap-3.5">
      {chips.map((chip, idx) => {
        const chipIdx = idx as 0 | 1 | 2;
        const visible = reducedMotion || chipsVisible[chipIdx];
        const isCurrentlyExtracting = !reducedMotion && activeExtractingIndex === chipIdx;
        const isHovered = hoveredChip === chipIdx;

        return (
          <button
            key={`${chip.id}-${chip.label}`}
            ref={(el) => setChipRef(chipIdx, el)}
            type="button"
            onMouseEnter={() => onHoverChip(chipIdx)}
            onMouseLeave={() => onHoverChip(null)}
            onFocus={() => onHoverChip(chipIdx)}
            onBlur={() => onHoverChip(null)}
            aria-label={`Extracted field: ${chip.label}`}
            className={cn(
              'group inline-flex cursor-default items-center gap-2.5 rounded-full border bg-[#FAF6EE] px-4 py-2 text-xs font-semibold text-[#173F32] shadow-[0_6px_16px_rgba(23,63,50,0.06)] transition-[opacity,transform,border-color,box-shadow] duration-300 sm:text-[13px] focus-visible:outline-2 focus-visible:outline-[var(--cosmivo-forest)]',
              visible ? 'translate-x-0 scale-100 opacity-100' : '-translate-x-2 scale-[0.96] opacity-0',
              isHovered || isCurrentlyExtracting
                ? 'border-[#2F6B4F] shadow-[0_8px_20px_rgba(47,107,79,0.12)]'
                : 'border-[rgba(23,63,50,0.14)]',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors duration-200',
                isHovered || isCurrentlyExtracting ? 'bg-[#173F32]' : 'bg-[#3A8E42]',
              )}
            >
              {renderChipIcon(chip.icon)}
            </span>
            <span className="whitespace-nowrap">{chip.label}</span>
          </button>
        );
      })}
    </div>
  );
}
