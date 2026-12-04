export const COSMIVO_TABLES = {
  profiles: 'profiles',
  workspaces: 'workspaces',
  workspaceMembers: 'workspace_members',
  agents: 'agents',
  agentVersions: 'agent_versions',
  voices: 'voices',
  knowledgeSources: 'knowledge_sources',
  knowledgeChunks: 'knowledge_chunks',
  agentKnowledgeSources: 'agent_knowledge_sources',
  contacts: 'contacts',
  contactConsents: 'contact_consents',
  suppressionEntries: 'suppression_entries',
  phoneNumbers: 'phone_numbers',
  rateSnapshots: 'rate_snapshots',
  calls: 'calls',
  callEvents: 'call_events',
  callMessages: 'call_messages',
  callTranscripts: 'call_transcripts',
  callOutcomes: 'call_outcomes',
  voiceSessions: 'voice_sessions',
  leadEvents: 'lead_events',
  campaigns: 'campaigns',
  campaignContacts: 'campaign_contacts',
  imports: 'imports',
  wallets: 'wallets',
  walletLedger: 'wallet_ledger',
  creditReservations: 'credit_reservations',
  usageRecords: 'usage_records',
  payments: 'payments',
  jobs: 'jobs',
  outboxEvents: 'outbox_events',
  integrations: 'integrations',
  webhookDeliveries: 'webhook_deliveries',
  apiKeys: 'api_keys',
  auditLogs: 'audit_logs',
  idempotencyRecords: 'idempotency_records',
} as const;

export const COSMIVO_STORAGE_BUCKETS = {
  recordings: 'cosmivo-recordings',
  knowledge: 'cosmivo-knowledge',
  imports: 'cosmivo-imports',
} as const;

export const COSMIVO_REALTIME_TABLES = [
  'calls',
  'call_transcripts',
  'call_outcomes',
  'campaigns',
  'jobs',
] as const;

export type CosmivoRealtimeTable = (typeof COSMIVO_REALTIME_TABLES)[number];

export function workspaceStoragePath(
  workspaceId: string,
  resourceId: string,
  filename: string,
): string {
  const safeName = filename.trim().replaceAll('\\', '/').split('/').pop() || 'asset.bin';
  return `${workspaceId}/${resourceId}/${safeName}`;
}
