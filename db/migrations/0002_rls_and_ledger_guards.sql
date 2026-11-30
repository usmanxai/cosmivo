-- Cosmivo PRD V2.0 — Row Level Security & Immutability Guards

CREATE OR REPLACE FUNCTION cosmivo_prevent_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are immutable and append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

-- Ledger entries & audit logs are strictly append-only (FR-30, FR-33)
DROP TRIGGER IF EXISTS trg_ledger_immutable ON ledger_entries;
CREATE TRIGGER trg_ledger_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION cosmivo_prevent_mutation();

DROP TRIGGER IF EXISTS trg_audit_immutable ON audit_logs;
CREATE TRIGGER trg_audit_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION cosmivo_prevent_mutation();

-- Published agent versions are strictly immutable (FR-03)
DROP TRIGGER IF EXISTS trg_agent_versions_immutable ON agent_versions;
CREATE TRIGGER trg_agent_versions_immutable
  BEFORE UPDATE OR DELETE ON agent_versions
  FOR EACH ROW EXECUTE FUNCTION cosmivo_prevent_mutation();

-- Helper function reading request tenant context set by FastAPI/PgBouncer transaction
CREATE OR REPLACE FUNCTION cosmivo_current_tenant_id()
RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::UUID;
$$ LANGUAGE SQL STABLE;

-- Enable Row-Level Security on all tenant-owned tables
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE phone_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE transcript_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'memberships','agents','agent_versions','knowledge_sources','knowledge_chunks',
    'contacts','consents','suppressions','phone_numbers','campaigns','campaign_contacts',
    'calls','call_events','transcript_segments','call_artifacts','media_sessions',
    'wallets','ledger_entries','payments','jobs','integrations','webhook_deliveries',
    'api_keys','audit_logs','idempotency_records'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I USING (tenant_id = cosmivo_current_tenant_id()) WITH CHECK (tenant_id = cosmivo_current_tenant_id())',
      t
    );
  END LOOP;
END $$;
