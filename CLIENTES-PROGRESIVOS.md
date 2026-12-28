# Registro flexible y captura progresiva del cliente

## Instalación

Ejecutar completo [panel-clientes-progresivos.sql](panel-clientes-progresivos.sql) después de `panel-clientes-avanzados.sql`. En una instalación actual con módulos comerciales, se aplica al final, después de `panel-modulos-comerciales.sql`. No requiere contratar CRM para guardar o editar clientes. Registrar la migración no publica el frontend: también hay que desplegar el código actualizado en Vercel.

La migración conserva clientes, ventas importadas, pedidos, importes, beneficios y pagos. Reutiliza `public.mvp_clients`, admite los teléfonos nulos existentes y conserva las restricciones de normalización y unicidad. No crea clientes de demostración. Puede repetirse sin reinicializar estados ni consentimientos. Registra la versión `20261220_progressive_clients`.

## Atención en caja

- **Venta ocasional:** ningún dato obligatorio; el pedido y sus líneas llevan una referencia de cliente nula. No se crea una ficha ficticia y se registran servicios, productos, barbero, método de pago e importes como antes.
- **Registro rápido:** un solo nombre es suficiente; no hay apellido obligatorio. Celular, canal de adquisición y consentimiento son opcionales. El canal se elige con botones rápidos.
- **Registro enriquecido:** el mismo formulario incorpora cumpleaños, sector, frecuencia habitual, preferencias y barbero preferido en **Información adicional (opcional)**, cerrada inicialmente. Se conservan los intereses y edades históricas; no se pide edad a un cliente nuevo cuando puede registrarse su cumpleaños.

**Guardar y continuar venta** selecciona la ficha sin vaciar los artículos, las asignaciones de barbero ni el dinero ingresado. **Continuar sin registrar cliente** cierra el formulario sin guardar nada y deja la venta como ocasional. Cerrar una ventana de edición conserva la selección anterior.

Con un cliente seleccionado, **Editar ficha** consulta su versión actual y permite completar datos durante una visita posterior. Solo se envían los cambios; cerrar la sección adicional no borra sus campos. Cambiar o eliminar un dato existente, o reemplazar una negativa registrada, requiere marcar que el cliente autoriza la modificación. El servidor exige esa confirmación y comprueba `updated_at`; un cambio concurrente obliga a consultar la ficha actual. Los reintentos de la misma operación conservan la identidad y no generan otra ficha.

La coincidencia de nombres no identifica a una persona ni inicia una fusión. Un teléfono duplicado devuelve una explicación para buscar la ficha existente. La consolidación manual anterior sigue reservada a administración, con verificación, motivo y auditoría. Ahora conserva también datos enriquecidos y negativas; una autorización comercial no se obtiene por fusionar registros.

## Estados y consentimiento

Cada campo opcional tiene metadatos en `field_states`: `provided` (proporcionado), `not_asked` (no consultado), `declined` (prefiere no proporcionarlo), `pending_update` (pendiente de actualizar). Los valores ausentes permanecen nulos; adquisición mantiene el valor técnico existente `unknown` con su estado explícito. No se guardan textos como «Sin celular» en el teléfono. Un dato pendiente de actualizar puede conservar su valor anterior.

`marketing_consent` distingue `not_asked`, `authorized`, `rejected`, `revoked`. El campo anterior `contact_opt_in` se sincroniza para conservar la compatibilidad: solo `authorized` equivale a verdadero. Tener teléfono no autoriza promociones. Los cambios tienen actor y hora del servidor en `client_consent_history`. La migración clasifica los valores históricos sin inventar una fecha de autorización; una interfaz antigua que envíe un consentimiento vacío no elimina una negativa o revocación.

Una autorización comercial requiere celular válido, de acuerdo con la restricción existente. Si no se dispone del celular, se puede guardar el registro sin esa autorización. No se obliga al cliente a proporcionar ningún dato opcional ni a aceptar promociones.

La **bienvenida manual** forma parte del registro básico. El servidor consulta la ficha actual y solo prepara el mensaje cuando hay teléfono y autorización vigente. La pantalla permite revisarlo y abrir WhatsApp; el operador decide enviarlo. Guardar una ficha, abrir el panel o iniciar una prueba no envía mensajes. No hay llamadas a un proveedor, automatización ni entrega confirmada. Revocar bloquea la preparación y retira la acción disponible de la ficha actualizada.

## Información calculada y CRM

La ficha dispone de **Patrones observados del historial**: visitas por pedido (no por cada servicio), primera/última visita, intervalo real, servicios más adquiridos, barbero más visitado, ticket promedio, consumo acumulado, horas habituales y métodos de pago. Solo se consideran ventas no anuladas. Los importes excluyen propinas y las horas se calculan únicamente con registros que tengan hora conocida; no se atribuyen horarios a importaciones del Excel sin esa información.

Los patrones observados se muestran separados de frecuencia, preferencias y barbero **declarados**. No se rellenan preferencias con deducciones ni se pide al recepcionista repetir datos que se pueden calcular. Estos datos individuales del historial pertenecen al registro básico; los reportes de segmentación del conjunto del negocio mantienen sus licencias comerciales.

Las sugerencias de completar una ficha requieren prueba vigente o contratación del módulo existente `advanced_crm`, con `crm_insights` incluido, flag operativo activo e implementación lista. No se crea un segundo módulo `CRM_ADVANCED`: se reutiliza su identidad existente. Recepción puede recibir una sugerencia de un campo, sin obtener acceso a los reportes privados del dueño. Un vencimiento o suspensión elimina las sugerencias y no bloquea registro, búsqueda, edición, bienvenida manual autorizada o ventas.

Se muestra como máximo una sugerencia por atención al cliente seleccionado; completar ese dato no inicia una cadena de preguntas. Se puede descartarla y continuar cobrando. El descarte se conserva por cliente y campo para visitas futuras. No se sugieren campos rechazados y se omiten las sugerencias cuando el cliente ha rechazado o revocado promociones. Las preferencias siguen editables voluntariamente desde la ficha.

Los futuros módulos de fidelización, WhatsApp y automatizaciones pueden reutilizar estos datos mediante sus permisos, licencias y consentimientos. Este cambio no publica esos módulos pendientes, no habilita segmentación sin licencia ni configura envíos automáticos.

## Backend y archivos

La entidad principal añade `birthday`, `sector`, `cut_frequency_days`, `preferences`, `preferred_barber_id`, `field_states`, `marketing_consent` y metadatos de registro del consentimiento. Las tablas auxiliares `client_profile_requests` (reintentos y fotografías de lo guardado), `client_consent_history` y `client_suggestion_dismissals` tienen RLS y acceso directo revocado a los roles de la aplicación. Los registros de solicitudes contienen datos personales de la ficha y no se exponen como un listado público.

RPC nuevos: `save_client_profile`, `get_client_profile`, `get_client_preferred_barbers`, `get_client_observed_patterns`, `get_client_enrichment_suggestion`, `dismiss_client_enrichment_suggestion`, `prepare_client_welcome`. Solo personal autorizado con acceso al registro o historial básico puede usarlos. Anónimos y barberos sin esos permisos no pueden editar fichas ni preparar bienvenidas. El listado para seleccionar barbero preferido solo devuelve identificador y nombre de empleados activos, sin comisiones ni datos privados.

`src/ClientProfile.tsx`, `src/clientProfileApi.ts` y `src/client-profile.css` contienen el formulario y los componentes de seguimiento. `QuickSalePage.tsx`, `QuickSaleDialogs.tsx`, `ServiceDesk.tsx` y `operations.ts` integran edición, captura y consulta sin duplicar la entidad de cliente. Se conservan los permisos de los RPC anteriores y sus campos de compatibilidad.

## Verificación

`npm run test:clients` ejecuta pruebas PostgreSQL PGlite y navegador con una base aislada, sin tocar Supabase remoto. Cubren nombre único como dato mínimo, teléfono rechazado o duplicado, teléfono sin autorización, registro voluntario completo, cliente ocasional, actualización con historial, negativa/revocación, permisos, reintentos, concurrencia, CRM deshabilitado/activo/vencido, descartes persistentes y consolidación manual. Las pruebas del POS se ejecutan con las migraciones administrativas que requiere esta nueva versión, incluido el contrato actual de cobro y el reparto explícito de propinas.

Ejecutar además `npm test`, `npm run test:ui` y `npm run build`. El cambio queda disponible en el dominio cuando se instala el SQL y se publica el frontend; una modificación local no actualiza automáticamente Vercel.

Validación realizada: **727 comprobaciones de lógica/SQL y 375 de navegador**, 1.102 en total. El flujo nuevo aporta 55 comprobaciones PostgreSQL y 30 de navegador; los cambios finales se verificaron con esas suites específicas tras pasar la revisión general. `npm run build` completó TypeScript y la compilación de producción, con quince páginas públicas y `404.html`. No se ejecutó la migración contra Supabase remoto ni se publicó Vercel durante esta implementación.

## Caja rápida — fase 1: identificación sin fricción

El buscador de Caja rápida permite registrar desde una búsqueda sin coincidencias (botón o Enter), sin repetir el nombre o celular escrito. Un celular ecuatoriano completo consultado en el registro muestra las fichas coincidentes antes de crear otra; el operador debe confirmar la identidad. La restricción de servidor sigue siendo definitiva. El formulario compacto de alta oculta los selectores técnicos de estado del celular y del canal: un campo vacío es no consultado y una negativa se registra con una acción explícita. El canal original no se deduce del canal de llegada de la venta. Los datos adicionales y los controles de edición se conservan. La autorización aparece cuando hay contacto o un estado previo; no se concede automáticamente. No se modifica el SQL, las licencias ni el envío manual existente.
