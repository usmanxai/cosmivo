'use client';

import { forwardRef } from 'react';
import { AudioLines, Check } from 'lucide-react';
import { type UseCaseConfig } from '@/components/intelligence/types';
import { cn } from '@/lib/cn';

interface OutcomePayloadProps {
  useCase: UseCaseConfig;
  dispositionVisible: boolean;
  fieldsVisible: [boolean, boolean, boolean];
  recentField: 0 | 1 | 2 | null;
  hoveredChip: 0 | 1 | 2 | null;
  crmReady: boolean;
  isEntered: boolean;
  reducedMotion: boolean;
}

interface PayloadLine {
  key: string;
  valueText: string;
  isString: boolean;
  chipIndex: 0 | 1 | 2 | null;
  visible: boolean;
}

export const OutcomePayload = forwardRef<HTMLDivElement, OutcomePayloadProps>(
  function OutcomePayload(
    {
      useCase,
      dispositionVisible,
      fieldsVisible,
      recentField,
      hoveredChip,
      crmReady,
      isEntered,
      reducedMotion,
    },
    ref,
  ) {
    const revealed = reducedMotion || isEntered;

    const allLines: PayloadLine[] = [];
    if (useCase.dispositionValue !== null) {
      allLines.push({
        key: 'disposition',
        valueText: useCase.dispositionValue,
        isString: true,
        chipIndex: null,
        visible: reducedMotion || dispositionVisible,
      });
    }

    useCase.chips.forEach((chip, idx) => {
      const chipIdx = idx as 0 | 1 | 2;
      const isString = typeof chip.jsonValue === 'string';
      allLines.push({
        key: chip.jsonKey,
        valueText: String(chip.jsonValue),
        isString,
        chipIndex: chipIdx,
        visible: reducedMotion || fieldsVisible[chipIdx],
      });
    });

    // Determine the last currently visible index for valid JSON comma punctuation
    let lastVisibleIndex = -1;
    allLines.forEach((line, i) => {
      if (line.visible) lastVisibleIndex = i;
    });

    return (
      <div
        ref={ref}
        style={{ transitionDelay: reducedMotion ? '0ms' : '280ms' }}
        className={cn(
          'relative z-10 w-full overflow-hidden rounded-[22px] border bg-[#FAF6EE] shadow-[0_14px_34px_rgba(23,63,50,0.06)] transition-[opacity,transform,border-color] duration-500',
          crmReady
            ? 'border-[rgba(47,107,79,0.34)]'
            : 'border-[rgba(23,63,50,0.14)]',
          revealed ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
        )}
      >
        {/* Top sage strip matching visual reference */}
        <div className="flex items-center gap-1.5 border-b border-[rgba(23,63,50,0.08)] bg-[#D9E7D3] px-4 py-2.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#173F32]" />
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#3A8E42]" />
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#7F9B73]" />
        </div>

        <div className="p-4 sm:p-5">
          {/* Panel Title Row */}
          <div className="flex items-center gap-2">
            <AudioLines className="h-4 w-4 text-[#2F6B4F]" aria-hidden="true" />
            <h3 className="font-display text-sm font-semibold text-[#173F32] sm:text-[15px]">
              Extracted Outcome Payload
            </h3>
          </div>

          {/* Selectable Live JSON Container */}
          <pre
            tabIndex={0}
            aria-label="Extracted CRM outcome payload JSON"
            className="mt-3 min-h-[124px] overflow-x-auto rounded-xl border border-[rgba(23,63,50,0.1)] bg-[#EFF3E8] px-3 py-3 font-mono text-[10.5px] leading-[1.68] text-[#173F32] select-text sm:px-3.5 sm:text-[11px] xl:text-[12px]"
          >
            <code className="block">
              <span className="block text-[#4E5E55]">{'{'}</span>
              {allLines.map((line, i) => {
                const isHighlighted =
                  line.chipIndex !== null &&
                  ((!reducedMotion && recentField === line.chipIndex) ||
                    hoveredChip === line.chipIndex);
                const needsComma = line.visible && i < lastVisibleIndex;

                return (
                  <span
                    key={`${useCase.id}-${line.key}`}
                    aria-hidden={!line.visible}
                    className={cn(
                      'block rounded px-1 transition-[opacity,transform,background-color] duration-300',
                      line.visible
                        ? 'translate-y-0 opacity-100'
                        : 'pointer-events-none h-0 overflow-hidden translate-y-[4px] opacity-0',
                      isHighlighted && 'bg-[#CBE1C5]',
                    )}
                  >
                    <span className="text-[#4E5E55]">&nbsp;&nbsp;</span>
                    <span className="text-[#173F32]">&quot;{line.key}&quot;</span>
                    <span className="text-[#4E5E55]">: </span>
                    {line.isString ? (
                      <span className="font-medium text-[#173F32]">
                        &quot;{line.valueText}&quot;
                      </span>
                    ) : (
                      <span className="font-semibold text-[#2F6B4F]">{line.valueText}</span>
                    )}
                    {needsComma && <span className="text-[#4E5E55]">,</span>}
                  </span>
                );
              })}
              <span className="block text-[#4E5E55]">{'}'}</span>
            </code>
          </pre>

          {/* Bottom CRM-ready status bar (without unsubstantiated timing claims) */}
          <div
            className={cn(
              'mt-3.5 flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-[background-color,color,opacity] duration-300',
              reducedMotion || crmReady
                ? 'bg-[#DCEAD6] text-[#173F32] opacity-100'
                : 'bg-[#EDE8DC]/65 text-[#61766B] opacity-75',
            )}
          >
            {reducedMotion || crmReady ? (
              <>
                <span
                  aria-hidden="true"
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#3A8E42] text-[#FAF6EE]"
                >
                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                </span>
                <span>CRM-ready</span>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full border border-[#61766B]/60"
                />
                <span>Extracting structured fields…</span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  },
);
