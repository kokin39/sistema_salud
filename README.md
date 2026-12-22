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

1. Crea un proyecto Supabase separado para pruebas. En su SQL Editor ejecuta, en este orden, `supabase/migrations/20261222133000_initial_clinic_schema.sql`, `supabase/migrations/20261222143000_diagnostic_orders.sql` y `supabase/seed.sql`. Las migraciones agregan el esquema/RLS; el seed solo inserta ejemplos ficticios.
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

## Estudios de laboratorio e imágenes

- En una consulta activa, el médico puede solicitar hemograma, glucosa, examen completo de orina, urocultivo, radiografía de tórax o radiografía de extremidad, con indicación y prioridad definidas por el personal.
- El rol `diagnostics` puede ver solo las fichas y atenciones vinculadas a estudios, confirmar la recepción/agendamiento, pasar el estudio a proceso e ingresar un resumen y resultado/informe. No puede acceder a notas de consulta ni planes.
- Un médico o administrador puede revisar los resultados. El sistema registra estados y fechas de las transiciones, pero todavía no tiene auditoría inmutable, carga de archivos, almacenamiento privado de informes ni visor DICOM.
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

## Alcance y seguridad

- Los nombres, documentos, fechas, antecedentes y mediciones precargados son ficticios.
- Las solicitudes e informes de estudios de ejemplo también son ficticios. El flujo no está conectado a laboratorios, equipos de imágenes, HL7/FHIR ni DICOM.
- En modo local, los cambios existen solo en la memoria de la pestaña. En modo Supabase se guardan en la base configurada; limita ese modo a cuentas y datos ficticios.
- No ingreses información de pacientes reales. Esta implementación inicial no ofrece auditoría clínica inmutable, MFA configurado, cifrado de campos, copias de seguridad probadas, consentimiento ni cumplimiento normativo. No es apta para uso clínico real o producción.
- Las validaciones de formulario comprueban presencia y rangos de entrada; no interpretan signos vitales, diagnostican, priorizan urgencias ni recomiendan tratamientos. El personal debe confirmar los datos y seguir el protocolo clínico local.

## Antes de producción

Se requiere revisar y probar las políticas y flujos; configurar MFA, controles de sesión y permisos; cifrado y gestión de llaves; auditoría inmutable; copias de seguridad y recuperación probadas; gestión de incidentes; consentimiento y políticas de retención; y validación normativa peruana aplicable (incluida protección de datos personales e historia clínica). También deben validarse campos, catálogos, unidades, umbrales y flujos con profesionales y responsables legales antes de cualquier uso asistencial.
