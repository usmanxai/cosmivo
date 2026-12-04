-- Cosmivo Supabase Storage Private Buckets, Tenant Storage RLS, and Selected Realtime Publications

-- =============================================================================
-- 1. PRIVATE SUPABASE STORAGE BUCKETS (Recordings, Knowledge Assets, CSV Imports)
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit)
    VALUES
      ('cosmivo-recordings', 'cosmivo-recordings', FALSE, 52428800),
      ('cosmivo-knowledge', 'cosmivo-knowledge', FALSE, 26214400),
      ('cosmivo-imports', 'cosmivo-imports', FALSE, 10485760)
    ON CONFLICT (id) DO UPDATE SET public = FALSE;
  END IF;
END $$;

-- Storage path format invariant: <workspace_id>/<resource_id>/<filename>
-- Never grant unauthenticated or cross-workspace access to private assets.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS cosmivo_storage_workspace_read ON storage.objects;
    CREATE POLICY cosmivo_storage_workspace_read ON storage.objects
      FOR SELECT
      USING (
        bucket_id IN ('cosmivo-recordings', 'cosmivo-knowledge', 'cosmivo-imports')
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.cosmivo_is_workspace_member(split_part(name, '/', 1)::UUID)
      );

    DROP POLICY IF EXISTS cosmivo_storage_workspace_insert ON storage.objects;
    CREATE POLICY cosmivo_storage_workspace_insert ON storage.objects
      FOR INSERT
      WITH CHECK (
        bucket_id IN ('cosmivo-knowledge', 'cosmivo-imports')
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.cosmivo_is_workspace_member(split_part(name, '/', 1)::UUID, ARRAY['owner', 'admin', 'operator'])
      );

    DROP POLICY IF EXISTS cosmivo_storage_workspace_delete ON storage.objects;
    CREATE POLICY cosmivo_storage_workspace_delete ON storage.objects
      FOR DELETE
      USING (
        bucket_id IN ('cosmivo-recordings', 'cosmivo-knowledge', 'cosmivo-imports')
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.cosmivo_is_workspace_member(split_part(name, '/', 1)::UUID, ARRAY['owner', 'admin'])
      );
  END IF;
END $$;

-- =============================================================================
-- 2. SUPABASE REALTIME PUBLICATION FOR SELECTED LIVE DASHBOARD TABLES
-- =============================================================================

DO $$
DECLARE
  t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['calls', 'call_transcripts', 'call_outcomes', 'campaigns', 'jobs'] LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;
