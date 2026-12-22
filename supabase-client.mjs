import { createClient } from '@supabase/supabase-js';

const env = import.meta.env ?? {};
const url = String(env.VITE_SUPABASE_URL ?? '').trim();
const key = String(
  env.VITE_SUPABASE_PUBLISHABLE_KEY
  || env.VITE_SUPABASE_ANON_KEY
  || '',
).trim();

export let supabaseConfigurationError = Boolean(url) !== Boolean(key)
  ? 'Configura VITE_SUPABASE_URL y una clave pública en .env.local.'
  : '';

export const isSupabaseConfigured = Boolean(url && key);
export let supabase = null;

if (isSupabaseConfigured) {
  try {
    const parsedUrl = new URL(url);
    const localHttp = parsedUrl.protocol === 'http:'
      && ['localhost', '127.0.0.1'].includes(parsedUrl.hostname);
    if (parsedUrl.protocol !== 'https:' && !localHttp) {
      throw new Error('Unsupported Supabase URL protocol');
    }

    supabase = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: window.sessionStorage,
      },
    });
  } catch {
    supabaseConfigurationError = 'La URL pública de Supabase no es válida.';
  }
}
