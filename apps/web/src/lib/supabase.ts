import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type { CosmivoRealtimeTable } from '@cosmivo/database';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

let browserClient: SupabaseClient | null = null;

export function isSupabaseClientConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

/** Browser-only Supabase client (strictly uses public anon key, never service role key). */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseClientConfigured()) {
    return null;
  }
  if (!browserClient) {
    browserClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return browserClient;
}

export function subscribeWorkspaceTableRealtime(options: {
  channelName: string;
  table: CosmivoRealtimeTable;
  filter: string;
  onChange: () => void;
}): () => void {
  const client = getSupabaseClient();
  if (!client) {
    return () => {};
  }

  const channel: RealtimeChannel = client
    .channel(options.channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: options.table,
        filter: options.filter,
      },
      () => {
        options.onChange();
      },
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
