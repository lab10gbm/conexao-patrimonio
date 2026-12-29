import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function isValidSupabaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

const env = import.meta.env as Record<string, string | undefined>;
const rawUrl = (env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const rawPublishableKey = (
  env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  env.VITE_SUPABASE_ANON_KEY ||
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  ''
).trim();

export const isSupabaseConfigured =
  isValidSupabaseUrl(rawUrl) && rawPublishableKey.length > 0;

export const supabaseSqlEditorUrl: string | null = (() => {
  if (!isValidSupabaseUrl(rawUrl)) return null;
  try {
    const host = new URL(rawUrl).hostname;
    const match = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    if (!match) return null;
    return `https://supabase.com/dashboard/project/${match[1]}/sql/new`;
  } catch {
    return null;
  }
})();

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawPublishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;
