export type UseCaseId = 'speed-to-lead' | 'appointments' | 'payments' | 'intake';

export type IntelligencePhase =
  | 'guardrails'
  | 'ai-speaking'
  | 'customer-speaking'
  | 'extracting-interest'
  | 'extracting-time'
  | 'extracting-location'
  | 'payload-complete'
  | 'transition';

export type ChipIconKind =
  | 'check'
  | 'calendar'
  | 'pin'
  | 'calendar-check'
  | 'clock'
  | 'clipboard-check'
  | 'message'
  | 'file-text'
  | 'flag'
  | 'clipboard-list';

export interface ExtractionChipItem {
  id: string;
  label: string;
  icon: ChipIconKind;
  jsonKey: string;
  jsonValue: string | boolean;
}

export interface UseCaseConfig {
  id: UseCaseId;
  label: string;
  timer: string;
  dispositionValue: string | null;
  chips: [ExtractionChipItem, ExtractionChipItem, ExtractionChipItem];
}

export const PHASE_BOUNDARIES = {
  guardrailsEnd: 700,
  aiSpeakingEnd: 1600,
  customerSpeakingEnd: 2600,
  extract0End: 3050,
  extract1End: 3500,
  extract2End: 3950,
  payloadCompleteEnd: 5500,
  totalCycleMs: 6000,
} as const;

export const USE_CASES: UseCaseConfig[] = [
  {
    id: 'speed-to-lead',
    label: 'Speed-to-Lead Qualification',
    timer: '01:42',
    dispositionValue: 'qualified_callback',
    chips: [
      {
        id: 'interested',
        label: 'Interested',
        icon: 'check',
        jsonKey: 'interested',
        jsonValue: true,
      },
      {
        id: 'preferred-slot',
        label: 'Tomorrow 11:00 AM IST',
        icon: 'calendar',
        jsonKey: 'preferred_slot',
        jsonValue: 'Tomorrow 11:00 AM IST',
      },
      {
        id: 'city',
        label: 'Hyderabad',
        icon: 'pin',
        jsonKey: 'city',
        jsonValue: 'Hyderabad',
      },
    ],
  },
  {
    id: 'appointments',
    label: 'Appointment Confirmations',
    timer: '00:54',
    dispositionValue: 'appointment_confirmed',
    chips: [
      {
        id: 'confirmed',
        label: 'Confirmed',
        icon: 'check',
        jsonKey: 'confirmation_status',
        jsonValue: 'confirmed',
      },
      {
        id: 'appointment-date',
        label: 'Tomorrow',
        icon: 'calendar-check',
        jsonKey: 'appointment_date',
        jsonValue: 'Tomorrow',
      },
      {
        id: 'appointment-time',
        label: '11:00 AM',
        icon: 'clock',
        jsonKey: 'appointment_time',
        jsonValue: '11:00 AM IST',
      },
    ],
  },
  {
    id: 'payments',
    label: 'Payment & Order Follow-Ups',
    timer: '01:18',
    dispositionValue: null,
    chips: [
      {
        id: 'confirmed',
        label: 'Confirmed',
        icon: 'check',
        jsonKey: 'disposition',
        jsonValue: 'confirmed',
      },
      {
        id: 'follow-up',
        label: 'Follow-up required',
        icon: 'clipboard-check',
        jsonKey: 'follow_up_status',
        jsonValue: 'scheduled',
      },
      {
        id: 'customer-response',
        label: 'Customer response',
        icon: 'message',
        jsonKey: 'response',
        jsonValue: 'customer_confirmed',
      },
    ],
  },
  {
    id: 'intake',
    label: 'Intake & Call Triage',
    timer: '02:06',
    dispositionValue: 'intake_triaged',
    chips: [
      {
        id: 'reason',
        label: 'Reason for call',
        icon: 'file-text',
        jsonKey: 'reason_for_call',
        jsonValue: 'service_inquiry',
      },
      {
        id: 'priority',
        label: 'Priority',
        icon: 'flag',
        jsonKey: 'priority',
        jsonValue: 'high',
      },
      {
        id: 'notes',
        label: 'Notes',
        icon: 'clipboard-list',
        jsonKey: 'structured_notes',
        jsonValue: 'callback_requested',
      },
    ],
  },
];

export const COMPLIANCE_ITEMS = [
  { id: 'consent', label: 'Consent Verified' },
  { id: 'opt-out', label: 'Opt-Out List Clear' },
  { id: 'trai-window', label: 'TRAI Window 09:00–21:00 IST' },
] as const;
