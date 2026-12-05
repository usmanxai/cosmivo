import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type { CosmivoRealtimeTable } from '@cosmivo/database';
import { getApiBaseUrl } from '@/lib/api';

const BUILD_SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
const BUILD_SUPABASE_ANON_KEY = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

let runtimeSupabaseUrl = '';
let runtimeSupabaseAnonKey = '';
let runtimeConfigPromise: Promise<SupabaseClient | null> | null = null;
let browserClient: SupabaseClient | null = null;

function isValidPublicConfig(url: string, anonKey: string): boolean {
  return Boolean(url && anonKey && !anonKey.startsWith('sb_secret_'));
}

function getResolvedConfig(): { url: string; anonKey: string } {
  if (isValidPublicConfig(BUILD_SUPABASE_URL, BUILD_SUPABASE_ANON_KEY)) {
    return { url: BUILD_SUPABASE_URL, anonKey: BUILD_SUPABASE_ANON_KEY };
  }
  if (isValidPublicConfig(runtimeSupabaseUrl, runtimeSupabaseAnonKey)) {
    return { url: runtimeSupabaseUrl, anonKey: runtimeSupabaseAnonKey };
  }
  return { url: '', anonKey: '' };
}

export function isSupabaseClientConfigured(): boolean {
  const { url, anonKey } = getResolvedConfig();
  return isValidPublicConfig(url, anonKey);
}

/** Browser-only Supabase client (strictly uses public anon key, never service role key). */
export function getSupabaseClient(): SupabaseClient | null {
  const { url, anonKey } = getResolvedConfig();
  if (!isValidPublicConfig(url, anonKey)) {
    return null;
  }
  if (!browserClient) {
    browserClient = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return browserClient;
}

/**
 * Resolve Supabase client lazily from server/API runtime endpoints when
 * NEXT_PUBLIC_SUPABASE_* was unavailable during `next build` (e.g. Vercel or Docker).
 */
export async function ensureSupabaseClient(): Promise<SupabaseClient | null> {
  const existing = getSupabaseClient();
  if (existing) {
    return existing;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  if (!runtimeConfigPromise) {
    runtimeConfigPromise = (async () => {
      try {
        const webCfgRes = await fetch('/api/auth-config', { cache: 'no-store' });
        if (webCfgRes.ok) {
          const webCfg = (await webCfgRes.json()) as {
            configured?: boolean;
            supabaseUrl?: string;
            supabaseAnonKey?: string;
          };
          if (
            webCfg.configured &&
            webCfg.supabaseUrl &&
            webCfg.supabaseAnonKey &&
            isValidPublicConfig(webCfg.supabaseUrl, webCfg.supabaseAnonKey)
          ) {
            runtimeSupabaseUrl = webCfg.supabaseUrl.trim();
            runtimeSupabaseAnonKey = webCfg.supabaseAnonKey.trim();
            return getSupabaseClient();
          }
        }
      } catch {
        // Ignore and fall back to backend /auth/config
      }

      try {
        const apiCfgRes = await fetch(`${getApiBaseUrl()}/auth/config`, { cache: 'no-store' });
        if (apiCfgRes.ok) {
          const apiCfg = (await apiCfgRes.json()) as {
            supabase_configured?: boolean;
            supabase_url?: string;
            supabase_anon_key?: string;
          };
          if (
            apiCfg.supabase_configured &&
            apiCfg.supabase_url &&
            apiCfg.supabase_anon_key &&
            isValidPublicConfig(apiCfg.supabase_url, apiCfg.supabase_anon_key)
          ) {
            runtimeSupabaseUrl = apiCfg.supabase_url.trim();
            runtimeSupabaseAnonKey = apiCfg.supabase_anon_key.trim();
            return getSupabaseClient();
          }
        }
      } catch {
        // Backend unreachable or unconfigured
      }

      return null;
    })().finally(() => {
      runtimeConfigPromise = null;
    });
  }
  return runtimeConfigPromise;
}

export function getMissingSupabaseMessage(): string {
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return 'Supabase Auth keys (NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured in your deployment environment variables yet.';
  }
  return 'Supabase client keys (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY) are not set yet in apps/web/.env.local.';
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
