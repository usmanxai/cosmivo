-- Cosmivo Supabase Row Level Security (RLS) & Immutability Guards (Architecture Section 7)
-- Core authorization path:
--   authenticated user -> auth.uid() -> workspace_members -> workspace_id -> requested resource

-- =============================================================================
-- 1. APPEND-ONLY & IMMUTABILITY GUARDS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.cosmivo_prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are immutable and append-only', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_wallet_ledger_immutable ON public.wallet_ledger;
CREATE TRIGGER trg_wallet_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.wallet_ledger
  FOR EACH ROW EXECUTE FUNCTION public.cosmivo_prevent_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.cosmivo_prevent_mutation();

DROP TRIGGER IF EXISTS trg_agent_versions_immutable ON public.agent_versions;
CREATE TRIGGER trg_agent_versions_immutable
  BEFORE UPDATE OR DELETE ON public.agent_versions
  FOR EACH ROW EXECUTE FUNCTION public.cosmivo_prevent_mutation();

DROP TRIGGER IF EXISTS trg_rate_snapshots_immutable ON public.rate_snapshots;
CREATE TRIGGER trg_rate_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.rate_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.cosmivo_prevent_mutation();

DROP TRIGGER IF EXISTS trg_usage_records_immutable ON public.usage_records;
CREATE TRIGGER trg_usage_records_immutable
  BEFORE UPDATE OR DELETE ON public.usage_records
  FOR EACH ROW EXECUTE FUNCTION public.cosmivo_prevent_mutation();

-- =============================================================================
-- 2. REUSABLE RLS AUTHORIZATION FUNCTIONS (auth.uid() -> workspace_members)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.cosmivo_current_user_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT COALESCE(
    auth.uid(),
    NULLIF(current_setting('request.jwt.claim.sub', true), '')::UUID
  );
$$;

CREATE OR REPLACE FUNCTION public.cosmivo_is_workspace_member(
  target_workspace_id UUID,
  allowed_roles TEXT[] DEFAULT ARRAY['owner', 'admin', 'operator', 'analyst']
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = target_workspace_id
      AND wm.user_id = public.cosmivo_current_user_id()
      AND wm.status = 'active'
      AND wm.role = ANY(allowed_roles)
  );
$$;

REVOKE ALL ON FUNCTION public.cosmivo_is_workspace_member(UUID, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cosmivo_is_workspace_member(UUID, TEXT[]) TO authenticated, service_role;

-- =============================================================================
-- 3. ENABLE RLS ON ALL PUBLIC DOMAIN TABLES
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_knowledge_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppression_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.phone_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_records ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- 4. IDENTITY & WORKSPACE POLICIES
-- =============================================================================

DROP POLICY IF EXISTS profiles_select_self_or_coworker ON public.profiles;
CREATE POLICY profiles_select_self_or_coworker ON public.profiles
  FOR SELECT
  USING (
    id = public.cosmivo_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.workspace_members wm_self
      JOIN public.workspace_members wm_other ON wm_other.workspace_id = wm_self.workspace_id
      WHERE wm_self.user_id = public.cosmivo_current_user_id()
        AND wm_self.status = 'active'
        AND wm_other.user_id = public.profiles.id
        AND wm_other.status = 'active'
    )
  );

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE
  USING (id = public.cosmivo_current_user_id())
  WITH CHECK (id = public.cosmivo_current_user_id());

DROP POLICY IF EXISTS workspaces_select_member ON public.workspaces;
CREATE POLICY workspaces_select_member ON public.workspaces
  FOR SELECT
  USING (public.cosmivo_is_workspace_member(id));

DROP POLICY IF EXISTS workspaces_insert_creator ON public.workspaces;
CREATE POLICY workspaces_insert_creator ON public.workspaces
  FOR INSERT
  WITH CHECK (
    public.cosmivo_current_user_id() IS NOT NULL
    AND (created_by IS NULL OR created_by = public.cosmivo_current_user_id())
  );

DROP POLICY IF EXISTS workspaces_update_admin ON public.workspaces;
CREATE POLICY workspaces_update_admin ON public.workspaces
  FOR UPDATE
  USING (public.cosmivo_is_workspace_member(id, ARRAY['owner', 'admin']))
  WITH CHECK (public.cosmivo_is_workspace_member(id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS workspace_members_select_member ON public.workspace_members;
CREATE POLICY workspace_members_select_member ON public.workspace_members
  FOR SELECT
  USING (
    user_id = public.cosmivo_current_user_id()
    OR public.cosmivo_is_workspace_member(workspace_id)
  );

DROP POLICY IF EXISTS workspace_members_manage_admin ON public.workspace_members;
CREATE POLICY workspace_members_manage_admin ON public.workspace_members
  FOR ALL
  USING (public.cosmivo_is_workspace_member(workspace_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.cosmivo_is_workspace_member(workspace_id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS voices_select_enabled ON public.voices;
CREATE POLICY voices_select_enabled ON public.voices
  FOR SELECT
  USING (enabled = TRUE);

-- =============================================================================
-- 5. WORKSPACE-OWNED TABLE POLICIES (workspace_id via workspace_members)
-- =============================================================================

-- Read + write workspace operational entities (admins/owners/operators by role)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'agents',
    'knowledge_sources',
    'agent_knowledge_sources',
    'knowledge_chunks',
    'contacts',
    'contact_consents',
    'suppression_entries',
    'campaigns',
    'campaign_contacts',
    'imports',
    'phone_numbers',
    'lead_events'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS workspace_select_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY workspace_select_%I ON public.%I FOR SELECT USING (public.cosmivo_is_workspace_member(workspace_id))',
      t, t
    );
    EXECUTE format('DROP POLICY IF EXISTS workspace_write_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY workspace_write_%I ON public.%I FOR INSERT WITH CHECK (public.cosmivo_is_workspace_member(workspace_id, ARRAY[''owner'',''admin'',''operator'']))',
      t, t
    );
    EXECUTE format('DROP POLICY IF EXISTS workspace_update_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY workspace_update_%I ON public.%I FOR UPDATE USING (public.cosmivo_is_workspace_member(workspace_id, ARRAY[''owner'',''admin'',''operator''])) WITH CHECK (public.cosmivo_is_workspace_member(workspace_id, ARRAY[''owner'',''admin'',''operator'']))',
      t, t
    );
    EXECUTE format('DROP POLICY IF EXISTS workspace_delete_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY workspace_delete_%I ON public.%I FOR DELETE USING (public.cosmivo_is_workspace_member(workspace_id, ARRAY[''owner'',''admin'']))',
      t, t
    );
  END LOOP;
END $$;

-- Read-only to workspace members directly; mutations mediated by trusted FastAPI/workers control plane
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'agent_versions',
    'calls',
    'call_events',
    'call_messages',
    'call_transcripts',
    'call_outcomes',
    'voice_sessions',
    'wallets',
    'wallet_ledger',
    'credit_reservations',
    'usage_records',
    'rate_snapshots',
    'payments',
    'jobs',
    'outbox_events',
    'integrations',
    'webhook_deliveries',
    'api_keys',
    'audit_logs',
    'idempotency_records'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS workspace_member_read_%I ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY workspace_member_read_%I ON public.%I FOR SELECT USING (public.cosmivo_is_workspace_member(workspace_id))',
      t, t
    );
  END LOOP;
END $$;

-- Restrict sensitive infra/secret-adjacent tables strictly to owner/admin reads
DROP POLICY IF EXISTS workspace_member_read_integrations ON public.integrations;
CREATE POLICY workspace_member_read_integrations ON public.integrations
  FOR SELECT
  USING (public.cosmivo_is_workspace_member(workspace_id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS workspace_member_read_api_keys ON public.api_keys;
CREATE POLICY workspace_member_read_api_keys ON public.api_keys
  FOR SELECT
  USING (public.cosmivo_is_workspace_member(workspace_id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS workspace_member_read_audit_logs ON public.audit_logs;
CREATE POLICY workspace_member_read_audit_logs ON public.audit_logs
  FOR SELECT
  USING (public.cosmivo_is_workspace_member(workspace_id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS workspace_member_read_voice_sessions ON public.voice_sessions;
CREATE POLICY workspace_member_read_voice_sessions ON public.voice_sessions
  FOR SELECT
  USING (public.cosmivo_is_workspace_member(workspace_id, ARRAY['owner', 'admin', 'operator']));
