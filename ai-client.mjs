import { supabase } from './supabase-client.mjs';

// Cliente del asistente de IA (Supabase Edge Function "ai-assist").
// La clave del proveedor vive en los secretos de Supabase; el navegador solo
// envía la tarea y el contexto, y recibe una sugerencia que debe revisarse.

export function aiEnabled() {
  return Boolean(supabase);
}

export async function aiAssist(task, payload) {
  if (!supabase) throw new Error('La IA solo está disponible en modo Supabase.');

  const { data, error } = await supabase.functions.invoke('ai-assist', {
    body: { task, payload },
  });

  if (error) {
    let detail = '';
    try {
      const body = await error.context?.json?.();
      detail = String(body?.error ?? '');
    } catch {
      // sin cuerpo legible; se usa el mensaje genérico
    }
    if (detail) throw new Error(detail);
    const message = String(error.message ?? '');
    if (/404|not found/i.test(message)) {
      throw new Error('La función de IA (ai-assist) no está desplegada en Supabase.');
    }
    throw new Error(message || 'No se pudo contactar al asistente de IA.');
  }

  if (data?.error) throw new Error(String(data.error));
  const text = String(data?.text ?? '').trim();
  if (!text) throw new Error('La IA no devolvió ninguna respuesta.');
  return text;
}
