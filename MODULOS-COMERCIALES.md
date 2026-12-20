# Módulos comerciales y pruebas gratuitas — 20/12/2026

El panel incorpora **Impulsa tu negocio**, con pruebas voluntarias por establecimiento y módulo, y **Plataforma comercial**, reservada al desarrollador. La operación contratada de $100 conserva caja, clientes, historial, comisiones, propinas, pagos y resumen diario con sus permisos actuales. Una prueba no convierte esas funciones existentes en servicios de pago adicionales.

## Instalación y primera oferta

1. Completar las migraciones de [operación avanzada](MEJORAS-OPERACION-AVANZADA.md) y [combos del POS](REDISENO-POS-COMBOS.md). La última versión previa requerida es `20261219_pos_combos`.
2. Ejecutar **todo** [panel-modulos-comerciales.sql](panel-modulos-comerciales.sql) en SQL Editor de Supabase. Es una transacción independiente; repetirla conserva licencias, pruebas, precios, contratos e historial. Registra `20261220_commercial` en `natgold_schema_versions`.
3. Publicar el frontend actualizado y recargar las sesiones. Ejecutar el SQL por sí solo no actualiza la interfaz publicada.
4. Entrar con el rol existente **superadmin**, abrir **Plataforma comercial** y usar **Probar internamente** para revisar los análisis con datos reales, sin iniciar una prueba del cliente.
5. En **Configurar oferta**, revisar funciones, condiciones, duración, límites, precio de activación y, si corresponde, importe mensual/anual. Autorizar su presentación al dueño. La modificación exige motivo y queda auditada.
6. El rol **admin** del local verá la oferta en **Impulsa tu negocio**. Leer la oferta, abrir una vista previa o cancelar la confirmación no inicia la prueba.

Por defecto, los ocho módulos están **ocultos**, sin precios inventados, contratos ni pruebas activadas. Los tres módulos implementados pueden publicarse después de revisarlos. El rol de negocio `admin` no puede publicar ofertas, cambiar precios, extender fechas ni aprobar su propia contratación. `superadmin` mantiene su pertenencia existente en `campaign_owners`; no se crean usuarios ni se cambian roles en esta migración.

Accesos del frontend: `/?panel=1#impulsa`, `#impulsa/commercial_intelligence`, `#impulsa/advanced_crm`, `#impulsa/advanced_commissions` y `#plataforma`. Una URL no concede permisos; cada RPC consulta el rol vigente.

Los enlaces cortos `#commercial_intelligence`, `#advanced_crm` y `#advanced_commissions` se normalizan a sus rutas de `#impulsa/…`. También se admite el enlace compartido con la errata `#advanced_comissions`; la barra de direcciones se corrige sin iniciar pruebas ni ampliar permisos. En el dominio publicado `https://natgold-barbershop.vercel.app`, estas rutas necesitan el frontend de esta actualización: cambiar roles o ejecutar SQL no incorpora componentes nuevos a una compilación anterior. En la revisión del 20/12/2026, el sitio respondía pero sus recursos JavaScript todavía no contenían `get_commercial_platform`. La compilación local se actualizó; no se efectuó un despliegue remoto.

## Alcance implementado

| Módulo | Estado inicial | Funcionalidad disponible |
| --- | --- | --- |
| Inteligencia comercial | Operativo, oferta oculta | Análisis histórico de ingresos, ventas, servicios, productos y rendimiento por empleado; habilita semana/mes de Ventas cuando están incluidos en la licencia. |
| CRM y fidelización | Operativo, oferta oculta | Clientes recurrentes, sin visitas, inactividad a 30 días, intervalo promedio y beneficios realmente canjeados. |
| Gestión avanzada de comisiones | Operativo, oferta oculta | Comisiones generadas, entregas registradas en el período y saldos acumulados actuales por empleado. Los pagos existentes siguen en el paquete contratado. |
| Cupones y recompensas | En desarrollo, oculto | Registro comercial preparado. No hay nuevo emisor de cupones ni campañas implementado. La fidelidad anterior conserva sus reglas. |
| Marketing por WhatsApp | En desarrollo, oculto | Sin proveedor, envíos ni atribución de ventas. |
| Automatizaciones | En desarrollo, oculto | Sin acciones externas operativas. El procesador disponible ejecuta únicamente demostraciones internas. |
| Inventario | En desarrollo, oculto | Sin movimientos de stock ni reservas implementados. |
| Reservas y agenda | En desarrollo, oculto | Sin agenda interna implementada; se conservan los enlaces públicos existentes. |

Los estados de desarrollo `development`, `testing`, `demo_ready`, `production_ready` son independientes de `available`, `trial_active`, `trial_expired`, `purchased`, `suspended`, `disabled`. Una implementación pendiente puede presentarse como vista previa estática si plataforma autoriza `demo_ready`, pero no admite prueba operativa ni contratación. La API impide declararla operativa cambiando un selector; requiere implementación y migración revisadas.

## Licencias, fechas y conservación

- Identidad del establecimiento generada en PostgreSQL. La unicidad `(business_id, module_code)` en `module_trial_history` impide reiniciar pruebas con otro administrador, navegador o sesión.
- La confirmación carga una cotización válida durante diez minutos. Incluye funciones, precio posterior, duración y límites. Una revisión de condiciones invalida las cotizaciones anteriores. Fechas reales fijadas al confirmar, siempre en el servidor; duración inicial 30 días, configurable entre 1 y 365.
- Las fechas mostradas en el cliente se extrapolan desde la hora recibida del servidor con un reloj monotónico. El backend vuelve a comprobar el vencimiento aunque el navegador cambie su reloj o no se ejecute un proceso programado.
- Cada activación, reporte, contratación, extensión y cambio administrativo usa una identidad de operación. Reintentar la misma operación conserva su resultado y no duplica consumo. Reutilizarla con otros datos o actor se rechaza.
- Una extensión exige `superadmin`, días y motivo. Conserva el inicio original y el cupo consumido; no crea una segunda prueba. La auditoría conserva el cambio de fecha.
- La compra es una solicitud y una aprobación manual. Se guardan las condiciones aceptadas, las funciones y los límites. No se fabrica un pago, no se efectúan cobros y no hay renovación automática. Los importes recurrentes describen la contratación; su cobro y eventual suspensión se gestionan manualmente.
- El vencimiento bloquea operaciones avanzadas nuevas y pausa trabajos pendientes. Se conservan reportes, configuraciones, uso, ventas, clientes, pagos y beneficios existentes. Una compra recupera la configuración; los trabajos pausados no se reinician automáticamente.
- Los beneficios del programa anterior se consultan y canjean con sus permisos y condiciones originales, independientemente de las nuevas pruebas. La nueva licencia no concede permisos de emisión o canje que el usuario no tenía.
- Si `extended_sales_analysis` estaba habilitado antes de instalar esta migración, se preserva ese acceso anterior como derecho del paquete. No cuenta como compra ni prueba. Activar después el viejo flag no genera una licencia nueva ni modifica esta fotografía inicial.

## Datos, informes y límites

Los análisis leen ventas no anuladas, clientes sin consolidar en otra ficha, canjes y entregas reales. No insertan ventas de demostración en producción. Los importes de ingresos no representan utilidad neta. El saldo de empleados es el actual e incluye propinas y ajustes; se distingue de lo generado o entregado en el período.

**Resultados de tu prueba** conserva el último análisis guardado, la cantidad de reportes y hasta veinte períodos distintos consultados. Los períodos pueden superponerse: no se suman sus ventas para inventar un impacto acumulado. Después del vencimiento se muestran fotografías ya generadas, sin recalcular nuevos análisis. Un reintento exacto de un reporte guardado recupera esa fotografía sin gastar otro cupo. Las vistas previas privadas del desarrollador no consumen la prueba ni cuentan como resultados del cliente.

CRM identifica recurrencia y posibles clientes inactivos; no afirma que se hayan recuperado clientes sin acciones y atribución verificables. El indicador correspondiente aparece como **No medido**. No hay métricas ficticias de mensajes enviados, respuestas, campañas o ventas atribuidas.

Recursos configurables: `reports`, `messages`, `campaigns`, `automations`, `api_calls`, `storage_bytes`. Solo se consumen recursos de operaciones implementadas: un reporte consume una unidad, una demostración en cola consume una automatización. Cada operación reserva cuota en PostgreSQL y falla si la excede. Un recurso omitido tiene límite cero.

Los límites se congelan al iniciar la prueba y se muestran junto a su consumo. Durante la prueba cubren toda su duración, incluidas extensiones. Con contrato, el alcance es el contrato para pago único, o el mes/año calendario del servidor según las condiciones aceptadas. Esto no procesa facturación ni pagos recurrentes. Los recursos externos carecen de ejecutor real: aumentar su cupo no habilita proveedores ni genera envíos.

## Supabase, permisos y Feature Flags

La migración agrega las tablas `commercial_businesses`, `commercial_preserved_features`, `commercial_modules`, `commercial_features`, `commercial_business_modules`, `commercial_trial_quotes`, `module_trial_history`, `commercial_audit`, `commercial_purchase_requests`, `commercial_contracts`, `commercial_financial_entries`, `module_usage_events`, `commercial_usage_counters`, `commercial_reports`, `commercial_notifications`, `commercial_notification_reads`, `commercial_notification_preferences` y `commercial_jobs`.

Todas tienen RLS habilitado y acceso directo revocado a los roles públicos de la aplicación. Las funciones internas también están revocadas. La aplicación usa RPC `security definer` con `search_path` fijo, autorización por rol y contexto del establecimiento resuelto por el servidor. Los eventos guardan conteos y períodos, sin copiar correos o teléfonos de clientes.

| Capacidad | admin del local | superadmin | recepción / barbero |
| --- | --- | --- | --- |
| Catálogo, confirmación y solicitud de compra | Sí | Sí | No |
| Reportes operativos nuevos | Con prueba/contrato y función incluida | Con licencia, o vista previa interna explícita | No |
| Resultados guardados tras vencer | Sí | Sí | No |
| Precios, publicación, extensión y aprobación | No | Sí, con motivo y auditoría | No |
| Dashboard comercial privado y finanzas | No | Sí | No |
| Caja, clientes y pagos anteriores | Según permisos existentes | Según permisos existentes | Según permisos existentes |

`panel_can`, `get_panel_access` y `require_commercial_feature` centralizan los permisos. El frontend actualiza el acceso al cambiar una licencia, al recuperar foco, periódicamente y al alcanzar la expiración conocida. La restricción efectiva está en PostgreSQL.

Se reutiliza `panel_modules`: `commercial_trials_enabled` permite detener nuevas pruebas; `module_<código>` controla la disponibilidad operativa de cada módulo. Publicación, estado de implementación y funciones incluidas se validan además del flag. `commercial_center` y `commercial_platform` registran la incorporación de las nuevas áreas; no son licencias. `commercial_reports`, `crm_insights`, `commission_insights` y `extended_sales_analysis` se devuelven como capacidades calculadas para el usuario. Cambiar una casilla no equivale a contratar.

Los flags generales pueden administrarse mediante el RPC existente `save_panel_module` con rol `superadmin`. Por ejemplo, `select public.save_panel_module('commercial_trials_enabled', false);` detiene nuevas activaciones; no revoca contratos ni afecta el POS. Para suspender una licencia usar la acción auditada de **Plataforma comercial**. El formulario anterior de configuración ya no presenta el flag semanal/mensual como sustituto de una contratación.

## Seguimiento y procesos

Se programan avisos internos de activación, día siete, mitad de prueba, siete/tres/un día restantes y finalización. Se evitan duplicados del mismo día y se conserva una lectura por usuario. Las extensiones reprograman avisos futuros. El dueño ve una campana discreta y el historial dentro del centro; recepción no recibe avisos comerciales.

Los avisos vencidos se entregan al consultar el centro o al ejecutar el procesador. No se configura un cron remoto en esta entrega. Si el dueño no abre el panel, no se promete una notificación puntual externa. El bloqueo por expiración funciona sin cron.

La Edge Function opcional está en `supabase/functions/module-worker/`. Solo acepta POST autenticado de plataforma o `service_role` y un límite entre 1 y 50; no acepta código, destinatarios ni proveedores enviados por el cliente. Antes de cada demostración PostgreSQL revalida licencia, función, establecimiento, actor, período y disponibilidad. Solo completa demostraciones con **cero mensajes externos y cero costos externos**. La aplicación funciona sin desplegar esta función. Si posteriormente se despliega y programa, las credenciales de servicio deben permanecer en el entorno del servidor.

Las preferencias de futuros avisos externos se guardan con consentimiento explícito, pero `external_delivery_ready` permanece en `false`. Integrar WhatsApp o correo requiere proveedor, credenciales, consentimiento aplicable, tarifas, límites efectivos, trazabilidad y atribución verificable antes de habilitar envíos. No se despliega ni programa nada remoto automáticamente.

## Vista privada y alcance por establecimiento

El dashboard cuenta pruebas, vencimientos, solicitudes, contratos y conversiones respaldadas por historial y aprobación. Ingresos y costos proceden solo de movimientos manuales con referencia, fecha y motivo. Activar una licencia no incrementa ingresos cobrados. La pantalla muestra las últimas cien solicitudes y cincuenta cambios/movimientos; el historial anterior permanece en la base.

La base existente maneja **un establecimiento por proyecto Supabase**: sus ventas no tienen aislamiento por tenant. Se utiliza una identidad única para ese establecimiento y todos sus administradores. El directorio privado muestra ese negocio real. No es todavía un servicio compartido para múltiples barberías; no deben importarse negocios de terceros en las tablas actuales. Una consola global entre proyectos y una migración multiestablecimiento requieren otro alcance y políticas de aislamiento explícitas.

## Archivos y validación

- Backend: `panel-modulos-comerciales.sql` y `supabase/functions/module-worker/{handler,index}.ts`.
- Frontend nuevo: `src/commercialApi.ts`, `src/CommercialCenter.tsx`, `src/CommercialPlatform.tsx`, `src/commercial.css`.
- Integración: `src/panelAccess.ts`, `src/ContentPanel.tsx`, `src/AdminSettings.tsx`.
- Pruebas: fixture PostgreSQL local en `scripts/helpers/commercial-fixture.mjs`; `scripts/test-commercial.mjs`, `test-commercial-continuity.mjs`, `test-commercial-worker.mjs`, `test-commercial-ui.mjs`. Se actualizan los accesos esperados de `test-panel-ui.mjs` y los scripts de `package.json`.

Comandos: `npm test`, `npm run test:ui`, `npm run test:commercial`, `npm run build`. Las pruebas comerciales usan PostgreSQL local PGlite y un adaptador Supabase de pruebas en navegador; nunca escriben en producción. Cubren activación explícita, cuotas, vencimiento sin cron, roles, URL directa, reloj local, otro usuario/navegador, reintentos, extensión auditada, aprobación manual, recuperación de condiciones, conservación de ventas/pagos/beneficios y pausa de procesos. Los tres reportes se contrastan con datos realmente registrados en esa base aislada.

Validación de esta entrega: **672 comprobaciones de lógica/SQL/worker y 341 de navegador**, 1.013 en total. La suite anterior pasó completa; después del ajuste de presentación de condiciones se repitieron las pruebas comerciales afectadas. TypeScript del frontend y del handler del worker sin errores. `npm run build -- --outDir .test-artifacts/commercial-build` completó la compilación de producción y generó quince páginas públicas más `404.html`, manteniendo intacto el `dist` versionado. El lanzador npm de NVM necesitó permiso para leer la instalación local fuera del entorno restringido. La Edge Function no se desplegó ni se validó contra un runtime Deno remoto; su handler tiene pruebas aisladas.

No se ejecutó esta migración en Supabase remoto ni se publicó la aplicación durante esta implementación. Para ver los cambios en el dominio hay que completar la instalación indicada al inicio.
