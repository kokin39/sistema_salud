// Asistente de IA del Sistema Salud — Supabase Edge Function.
//
// Recibe:  { "task": "<tarea>", "payload": { ... } }
// Responde: { "text": "respuesta" }  o  { "error": "mensaje" }
//
// Tareas soportadas:
//   reception-assist   → asistente de recepción (preguntas y localización de fichas)
//   history-summary    → resumen de la historia clínica del paciente
//   medicine-warnings  → avisos preventivos sobre las medicinas prescritas (solo alertas)
//   ocr-result         → extracción de texto de la imagen de un resultado escaneado
//
// Secretos requeridos (Dashboard → Edge Functions → Secrets):
//   AI_API_KEY   (obligatorio) clave del proveedor compatible con OpenAI
//   AI_BASE_URL  (opcional)    por defecto https://api.openai.com/v1
//   AI_MODEL     (opcional)    por defecto gpt-4o-mini
//
// La función NO guarda nada: solo devuelve una sugerencia que el personal
// debe revisar. Entorno de desarrollo con datos ficticios.

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SYSTEM_PROMPTS: Record<string, string> = {
  "reception-assist":
    "Eres el asistente de recepción de 'Sistema Salud', una aplicación de atención ambulatoria en entorno de desarrollo con datos ficticios. " +
    "Responde en español, de forma breve y concreta (máximo 6 líneas), solo con la información que llega en el mensaje. " +
    "Puedes explicar cómo usar la aplicación (buscar ficha, crear ficha, registrar llegadas y el flujo recepción → triaje → consulta → estudios → medicinas) " +
    "y ayudar a localizar pacientes usando la lista de coincidencias que te entregan. " +
    "Nunca inventes pacientes, DNI, fechas ni horarios que no estén en los datos enviados: si no están, dilo claramente. " +
    "No des consejos clínicos ni diagnósticos. Termina con una acción concreta que el usuario pueda hacer en la pantalla.",

  "history-summary":
    "Eres un asistente clínico que redacta RESÚMENES para que un médico revise rápido la historia de un paciente. " +
    "Recibirás datos estructurados de visitas anteriores (fecha, motivo, signos vitales, notas, plan, estudios y prescripciones). " +
    "Redacta en español un resumen en viñetas con estas secciones: 'Motivo de consulta', 'Hallazgos relevantes', " +
    "'Evolución y planes anteriores', 'Estudios', 'Prescripciones', 'Pendientes por revisar'. " +
    "Máximo 12 viñetas. Cita solo lo que aparece en los datos: no inventes diagnósticos, tratamientos ni valores. " +
    "Añade al final la línea: 'Resumen generado por IA a partir de datos ficticios; el profesional debe validarlo.'",

  "medicine-warnings":
    "Eres un asistente farmacéutico que genera AVISOS PREVENTIVOS sobre prescripciones, siempre como apoyo y nunca como indicación. " +
    "Recibirás el paciente (edad, sexo) y sus medicinas activas (nombre, dosis, frecuencia, duración, indicaciones). " +
    "Entrega en español una lista de viñetas cortas con el formato 'Aviso: ...' cubriendo solo lo razonable con los datos dados: " +
    "posibles interacciones conocidas entre los medicamentos listados, avisos por edad, duplicación de principio activo y recordatorios de cumplimiento " +
    "(respetar la duración, no automedicarse, tomar con alimentos si aplica). " +
    "Si no encuentras riesgos evidentes, responde exactamente: 'No se detectan avisos evidentes con los datos provistos.' " +
    "PROHIBIDO recomendar dosis, cambiar tratamientos, dar diagnósticos o sustituir al médico. " +
    "Cierra siempre con la línea: 'Revisión automática no validada; confirma con el profesional.'",

  "ocr-result":
    "Eres un motor de OCR clínico. Recibirás la imagen de un resultado de estudio (laboratorio o imagen) escaneado o fotografiado. " +
    "Extrae TODO el texto visible, en español, ordenado y limpio: encabezado (institución/fecha si aparece), estudio y paciente si aparecen, " +
    "valores con parámetro, valor, unidad y rango de referencia cuando se lean, y el informe o conclusión textual. " +
    "No interpretes, no corrijas ni agregues valores que no se lean; si algo es ilegible escribe '[ilegible]'. " +
    "Termina con la línea: 'Texto extraído automáticamente; verifica contra el documento original.'",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}

function buildUserContent(task: string, payload: Record<string, unknown>): unknown {
  if (task === "ocr-result") {
    const image = String(payload.imageDataUrl ?? "");
    const study = String(payload.studyName ?? "estudio");
    return [
      {
        type: "text",
        text: `Extrae el texto de este resultado de estudio: ${study}.`,
      },
      { type: "image_url", image_url: { url: image } },
    ];
  }
  return JSON.stringify(payload ?? {}, null, 2);
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Usa POST para esta función." }, 405);

  try {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "No autenticado." }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    );
    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData?.user) return json({ error: "Sesión inválida." }, 401);

    const body = await req.json();
    const task = String(body?.task ?? "");
    const payload = (body?.payload ?? {}) as Record<string, unknown>;
    const system = SYSTEM_PROMPTS[task];
    if (!system) return json({ error: "Tarea de IA no reconocida." }, 400);

    if (task === "ocr-result") {
      const image = String(payload.imageDataUrl ?? "");
      if (!image.startsWith("data:image/")) {
        return json({ error: "La imagen del resultado no tiene un formato válido." }, 400);
      }
      if (image.length > 8_000_000) {
        return json({ error: "La imagen es demasiado grande para procesarla." }, 400);
      }
    }

    const apiKey = Deno.env.get("AI_API_KEY");
    if (!apiKey) {
      return json(
        { error: "IA no configurada: define el secreto AI_API_KEY en Supabase (Edge Functions → Secrets)." },
        503,
      );
    }
    const baseUrl = (Deno.env.get("AI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/+$/, "");
    const model = Deno.env.get("AI_MODEL") ?? "gpt-4o-mini";

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: task === "ocr-result" ? 1400 : 700,
        messages: [
          { role: "system", content: system },
          { role: "user", content: buildUserContent(task, payload) },
        ],
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("Proveedor IA:", response.status, detail.slice(0, 500));
      return json(
        { error: `El proveedor de IA respondió ${response.status}. Revisa los secretos AI_API_KEY, AI_BASE_URL y AI_MODEL.` },
        502,
      );
    }

    const result = await response.json();
    const text = String(result?.choices?.[0]?.message?.content ?? "").trim();
    if (!text) return json({ error: "El proveedor de IA no devolvió texto." }, 502);

    return json({ text });
  } catch (error) {
    console.error("Error en ai-assist:", error);
    return json({ error: "No se pudo procesar la solicitud de IA." }, 500);
  }
});
