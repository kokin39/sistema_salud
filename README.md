# Sistema Salud

Sistema web en español para recepción, búsqueda y creación de fichas, triaje, historia clínica durante consulta y cierre de atenciones. Funciona como demo local o puede conectarse a Supabase de desarrollo.

## Ejecutar

Requiere Node.js 20.19 o posterior. Desde esta carpeta:

```sh
npm install
npm run dev
```

Abre <http://127.0.0.1:5173>. Sin configuración Supabase, la aplicación continúa en modo demostración con datos en memoria.

## Probar

```sh
npm test
npm run build
```

## Conectar un proyecto Supabase de desarrollo

1. Crea un proyecto Supabase separado para pruebas. **Opción rápida:** en su SQL Editor pega y ejecuta una sola vez `supabase/setup-complete.sql` (archivo generado que concatena las 5 migraciones + seed, y es re-ejecutable: si algo ya existe se omite o se reemplaza sin error). **Opción manual:** ejecuta en este orden `supabase/migrations/20261222133000_initial_clinic_schema.sql`, `supabase/migrations/20261222143000_diagnostic_orders.sql`, `supabase/migrations/20261222190000_result_image.sql`, `supabase/migrations/20261222210000_prescriptions.sql`, `supabase/migrations/20261224120000_direct_consultation.sql` y `supabase/seed.sql`. Las migraciones agregan el esquema/RLS; el seed solo inserta ejemplos ficticios. Copia siempre el contenido completo del archivo: si el script llega corto al editor, Postgres responde «unterminated dollar-quoted string» y no se aplica nada. Después de modificar una migración, regenera el script único con: `cat supabase/migrations/*.sql supabase/seed.sql > supabase/setup-complete.sql` (previo al header).
2. Desactiva los registros públicos en Authentication. Invita cuentas de prueba desde el panel de Supabase; el trigger crea cada perfil con rol `pending`.
3. En SQL Editor, asigna el primer rol administrador a la cuenta de prueba que invitaste:

   ```sql
   update public.staff_profiles
   set app_role = 'admin'
   where user_id = (
     select id from auth.users where email = 'admin-demo@example.test'
   );
   ```

   Cambia `admin-demo@example.test` por el correo de esa cuenta. Luego asigna los roles `reception`, `triage`, `doctor` o `diagnostics` desde `staff_profiles`.
4. Ejecuta `cp .env.example .env.local`, completa la URL del proyecto y su clave pública `publishable` (o la antigua `anon`) en `.env.local`. **Nunca pongas una clave `service_role` o secreta en el navegador.** Reinicia `npm run dev` después de editar el archivo.

Con la configuración presente, la app muestra login y usa Supabase Auth, PostgreSQL, funciones RPC y RLS. Las sesiones de autenticación viven en `sessionStorage`; los registros se leen y escriben en la base según el rol. Recepción registra pacientes y llegadas, triaje captura mediciones, el médico consulta historial y solicita estudios, y el personal `diagnostics` actualiza su estado e ingresa resultados para revisión médica.

## Consulta: cola y búsqueda de pacientes

- La columna izquierda de **Consulta** muestra la cola de pacientes con triaje completado y, debajo, un buscador por nombre o DNI que abarca **todas las fichas registradas**, no solo la cola.
- Con el buscador vacío se listan los pacientes que regresan de estudios con resultados listos para revisión. Al escribir, cada coincidencia indica su estado y ofrece la acción disponible: abrir la consulta en curso, atender sin triaje (si sigue pendiente de triaje, previa confirmación) o ingresar el paciente directamente a consulta.
- El ingreso directo abre una atención en estado de consulta sin mediciones de triaje; sirve para urgencias que el médico decide atender de inmediato y para pacientes que vuelven de estudios sin pasar otra vez por triaje. La pantalla de consulta lo indica con «Ingreso directo · sin triaje» y el resumen de triaje aparece vacío.
- Si el paciente tiene resultados pendientes de revisión, al ingresarlo se abre la pantalla **Resultados de estudios** y se muestra un aviso en la consulta. Allí el médico revisa el informe y usa «Marcar revisado por el médico». La aplicación no interpreta ni valida los resultados.
- En Supabase, estas acciones usan las funciones `open_consultation` y `skip_triage` de la migración `20261224120000_direct_consultation.sql`, disponibles solo para los roles `doctor` y `admin`.

## Estudios de laboratorio e imágenes

- En una consulta activa, el médico puede solicitar hemograma, glucosa, examen completo de orina, urocultivo, radiografía de tórax o radiografía de extremidad, con indicación y prioridad definidas por el personal.
- El rol `diagnostics` puede ver solo las fichas y atenciones vinculadas a estudios, confirmar la recepción/agendamiento, pasar el estudio a proceso e ingresar el resultado. El resultado puede registrarse **escaneando o fotografiando el documento como imagen** (se guarda comprimida en JPEG) o, como alternativa, escribiendo el resumen y el informe en texto. No puede acceder a notas de consulta ni planes.
- Un médico o administrador puede revisar los resultados, incluida la imagen escaneada adjunta. El sistema registra estados y fechas de las transiciones, pero todavía no tiene auditoría inmutable, almacenamiento privado de archivos ni visor DICOM; la imagen se guarda como un dato (data URL) en la propia fila del estudio y puede superar unos cientos de KB.
- En una consulta activa, el médico puede prescribir medicinas (nombre, dosis, frecuencia, duración e indicaciones) y anularlas mientras estén activas; la sección **Medicinas** del menú lateral lista las prescripciones agrupadas por paciente, con la edad y el estado de cada una. La aplicación no sugiere dosis ni tratamientos.
- Los datos de seed son demostrativos y carecen de validez clínica. La app no calcula rangos de referencia, no marca valores anormales y no genera interpretación, diagnóstico ni tratamiento.

La alternativa Supabase local por CLI requiere Docker:

```sh
supabase start
supabase db reset
supabase status
```

`supabase db reset` reconstruye y borra la base **local** antes de cargar los registros ficticios; no lo ejecutes sobre datos que debas conservar.

Con la app configurada, recepción no puede leer notas ni planes; triaje y médicos pueden leer triajes; solo médicos y administradores pueden leer notas y planes.

No se ha enlazado ni desplegado un proyecto remoto. No introduzcas datos reales ni publiques esta aplicación.

## Asistente de IA (opcional)

La app puede conectar un modelo de IA a través de la Supabase Edge Function `supabase/functions/ai-assist/index.ts`. La clave del proveedor vive **solo en los secretos de Supabase**: el navegador envía la tarea y el contexto, y recibe una sugerencia que el personal debe revisar.

- **Asistente de recepción** (columna de búsqueda): responde dudas sobre el flujo de la aplicación y ayuda a localizar fichas con la lista de coincidencias activa.
- **Resumen de historia clínica** (pantalla «Historia clínica»): resume las visitas previas del paciente en viñetas.
- **Avisos preventivos de medicinas** (sección de prescripción en Consulta): alertas de apoyo sobre las medicinas activas; nunca recomienda dosis ni cambia tratamientos.
- **OCR del resultado escaneado** (junto a la imagen en Resultados): extrae el texto visible del documento fotografiado.

Activación:

1. Despliega la función: `supabase functions deploy ai-assist` (o pega el archivo en Dashboard → Edge Functions → `ai-assist`).
2. Define el secreto obligatorio `AI_API_KEY` y, si aplica, `AI_BASE_URL` (por defecto `https://api.openai.com/v1`) y `AI_MODEL` (por defecto `gpt-4o-mini`) en Dashboard → Edge Functions → Secrets. Configuración **probada** con Google AI Studio:

   ```sh
   supabase secrets set \
     AI_API_KEY="tu-clave-de-aistudio.google.com/apikey" \
     AI_BASE_URL="https://generativelanguage.googleapis.com/v1beta/openai" \
     AI_MODEL="gemini-3.5-flash-lite" \
     --project-ref hhqqovcnabculqdoqsct
   ```

   Los secretos tardan ~1 minuto en propagarse. Verifica la lista de modelos vigentes en la documentación del proveedor: los modelos obsoletos devuelven `404` (por ejemplo, `gemini-2.5-flash` ya no está disponible para cuentas nuevas).
3. La app muestra los botones de IA solo en modo Supabase; si la función no está desplegada o falta la clave, se muestra un mensaje claro en lugar de fallar en silencio.

Reglas de uso: la IA **propone, no decide** — nada se guarda automáticamente, todo resultado está marcado como «revísalo antes de usar», y los prompts prohíben diagnósticos, dosis y tratamientos. Solo funciona en modo Supabase autenticado; en modo demostración no hay IA. Usa proveedores compatibles con OpenAI y no envíes datos de pacientes reales (este es un entorno de desarrollo con datos ficticios).

## Alcance y seguridad

- Los nombres, documentos, fechas, antecedentes y mediciones precargados son ficticios.
- Las solicitudes e informes de estudios de ejemplo también son ficticios. El flujo no está conectado a laboratorios, equipos de imágenes, HL7/FHIR ni DICOM.
- En modo local, los cambios existen solo en la memoria de la pestaña. En modo Supabase se guardan en la base configurada; limita ese modo a cuentas y datos ficticios.
- No ingreses información de pacientes reales. Esta implementación inicial no ofrece auditoría clínica inmutable, MFA configurado, cifrado de campos, copias de seguridad probadas, consentimiento ni cumplimiento normativo. No es apta para uso clínico real o producción.
- Las validaciones de formulario comprueban presencia y rangos de entrada; no interpretan signos vitales, diagnostican, priorizan urgencias ni recomiendan tratamientos. El personal debe confirmar los datos y seguir el protocolo clínico local.

## Antes de producción

Se requiere revisar y probar las políticas y flujos; configurar MFA, controles de sesión y permisos; cifrado y gestión de llaves; auditoría inmutable; copias de seguridad y recuperación probadas; gestión de incidentes; consentimiento y políticas de retención; y validación normativa peruana aplicable (incluida protección de datos personales e historia clínica). También deben validarse campos, catálogos, unidades, umbrales y flujos con profesionales y responsables legales antes de cualquier uso asistencial.
