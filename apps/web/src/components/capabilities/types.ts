export type CapabilityIndex = 0 | 1 | 2;

export type CapabilityVisualKind = 'callbacks' | 'dialer' | 'studio';

export interface CapabilityItem {
  index: CapabilityIndex;
  title: string;
  description: string;
  visual: CapabilityVisualKind;
  holdMs: number;
}

export const capabilities: readonly CapabilityItem[] = [
  {
    index: 0,
    title: 'Instant Lead Callbacks',
    description:
      'Trigger outbound qualification calls within seconds when a prospect submits a form or inquiry—before leads go cold.',
    visual: 'callbacks',
    holdMs: 3200,
  },
  {
    index: 1,
    title: 'Consented Campaign Dialer',
    description:
      'Import contact sheets, validate E.164 phone numbers, suppress opted-out contacts automatically, and cap max spend up front.',
    visual: 'dialer',
    holdMs: 3200,
  },
  {
    index: 2,
    title: 'AI Call Studio & Browser Tester',
    description:
      'Author scripts, attach FAQs, pick regional Indian voices, and talk to your AI caller directly through your browser mic before going live.',
    visual: 'studio',
    holdMs: 3400,
  },
] as const;

export const TOTAL_PLATFORM_CYCLE_MS = capabilities.reduce((sum, item) => sum + item.holdMs, 0);
