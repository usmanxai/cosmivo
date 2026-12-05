import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Expose non-secret Supabase browser client config at runtime (never reads service role key). */
export async function GET() {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').trim();
  const supabaseAnonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    ''
  ).trim();
  const configured = Boolean(
    supabaseUrl && supabaseAnonKey && !supabaseAnonKey.startsWith('sb_secret_'),
  );

  return NextResponse.json({
    configured,
    supabaseUrl: configured ? supabaseUrl : '',
    supabaseAnonKey: configured ? supabaseAnonKey : '',
  });
}
