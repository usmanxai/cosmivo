export type WorkspaceStatus = 'active' | 'suspended' | 'pending_verification';

export type WorkspaceRole = 'owner' | 'admin' | 'operator' | 'analyst';

export type SupportedLocale = 'en-IN' | 'hi-IN' | 'te-IN';

export type AgentStatus = 'draft' | 'published' | 'archived';

export type CallDirection = 'outbound' | 'inbound' | 'browser_test';

export type CallStatus =
  | 'queued'
  | 'reserved'
  | 'dialing'
  | 'ringing'
  | 'connected'
  | 'completed'
  | 'canceled'
  | 'blocked'
  | 'busy'
  | 'no_answer'
  | 'failed';

export type PostProcessingStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'review_required'
  | 'failed';

export type OutcomeDisposition =
  | 'qualified'
  | 'not_qualified'
  | 'callback_requested'
  | 'appointment_requested'
  | 'information_delivered'
  | 'opt_out'
  | 'unresolved'
  | 'technical_failure';

export type CampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'running'
  | 'paused'
  | 'completed'
  | 'canceled'
  | 'failed';

export type ExtractionFieldType = 'string' | 'number' | 'boolean' | 'date' | 'enum';

export interface ExtractionFieldDefinition {
  name: string;
  type: ExtractionFieldType;
  required: boolean;
  description?: string;
  enum_values?: string[];
}

export interface AgentConfigContract {
  name: string;
  purpose: string;
  greeting: string;
  disclosure: string;
  objective: string;
  system_prompt: string;
  allowed_topics: string[];
  forbidden_claims: string[];
  locale: SupportedLocale;
  voice_id: string;
  knowledge_source_ids: string[];
  extraction_schema: ExtractionFieldDefinition[];
  max_duration_seconds: number;
  silence_timeout_seconds: number;
  fallback_message: string;
  action_permissions: string[];
  recording_enabled: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  status: WorkspaceStatus;
  timezone: string;
  settings: {
    business_verified: boolean;
    permitted_use_case: string;
    calling_window_start: string;
    calling_window_end: string;
    recording_enabled: boolean;
    retention_transcripts_days: number;
    retention_recordings_days: number;
    daily_spend_limit_paise: number | null;
  };
  role: WorkspaceRole;
  created_at: string;
}

export interface VoicePreset {
  id: string;
  provider: string;
  provider_voice_id: string;
  display_name: string;
  locale: SupportedLocale;
  language_label: string;
  style: string;
  enabled: boolean;
}

export interface AgentVersion {
  id: string;
  workspace_id?: string;
  agent_id: string;
  version: number;
  config: AgentConfigContract;
  hash: string;
  created_at: string;
}

export interface Agent {
  id: string;
  workspace_id: string;
  name: string;
  status: AgentStatus;
  published_version_id: string | null;
  draft_config: AgentConfigContract;
  published_version?: AgentVersion | null;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeSource {
  id: string;
  workspace_id: string;
  agent_id: string | null;
  title: string;
  type: 'text' | 'document' | 'url';
  content: string;
  storage_bucket?: string | null;
  storage_path?: string | null;
  status: 'ready' | 'processing' | 'failed';
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface Wallet {
  id: string;
  workspace_id: string;
  currency: 'INR';
  available_paise: number;
  reserved_paise: number;
  rate_paise_per_minute?: number;
  updated_at: string;
}

export interface LedgerEntry {
  id: string;
  workspace_id?: string;
  wallet_id: string;
  call_id: string | null;
  type: 'credit_grant' | 'reserve' | 'settle' | 'release' | 'adjustment';
  amount_paise: number;
  idempotency_key: string;
  reference: string;
  created_at: string;
}

export interface ApiErrorEnvelope {
  code: string;
  message: string;
  request_id: string;
  field_errors?: Array<{ field: string; message: string }>;
}
