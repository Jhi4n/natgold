# Panel básico NATGOLD — documentación histórica

**Esta etapa fue reemplazada por el panel administrativo operativo.** La guía actual es [ADMINISTRACION.md](ADMINISTRACION.md). Aplica `panel-administracion.sql` después de las migraciones anteriores para convertir las cuentas de propietario básico en administrador y activar el nuevo Inicio diario. Los pasos siguientes documentan la etapa anterior y sus datos históricos.

Esta etapa usa el mismo proyecto React, Supabase Auth y las tablas comerciales del panel avanzado. No requiere otra base de datos. Aplica [panel-basico.sql](panel-basico.sql) **después de `panel-reportes.sql`** y luego [panel-oro-canales.sql](panel-oro-canales.sql), que habilita participaciones desde cualquier canal en el panel básico.

Para dar de alta empleados desde el panel y habilitar el acceso personal y la recuperación de contraseñas, aplica [panel-equipo.sql](panel-equipo.sql) después de `panel-oro-canales.sql`. Si vuelves a ejecutar las migraciones anteriores, termina con `panel-equipo.sql`. Sigue la [configuración de cuentas del equipo](README.md#cuentas-del-equipo-y-recuperación).

## Instalación y accesos

1. En la instancia Supabase existente, aplica las migraciones anteriores que falten siguiendo el orden del README. Después ejecuta `panel-basico.sql` y `panel-oro-canales.sql`, en ese orden, en SQL Editor. Conservan tablas, ventas, clientes, comisiones y participaciones anteriores; pueden volver a ejecutarse respetando ese orden. Si ya instalaste el panel básico, basta aplicar `panel-oro-canales.sql`.
2. Crea las cuentas del desarrollador, propietario y recepción en **Authentication → Users**, con sus correos reales y sus propias contraseñas. No hay credenciales predeterminadas en el código. Mantén habilitada la confirmación de correo según la configuración de Auth.
3. Autoriza al desarrollador con su UID real desde SQL Editor:

   ```sql
   insert into public.campaign_owners(user_id)
   values ('UID_REAL_DEL_DESARROLLADOR') on conflict do nothing;
   ```

4. Accede a `/?panel=1` con esa cuenta. En **Configuración → Usuarios**, asigna al correo del propietario el rol **Propietario**, y al correo de recepción el rol **Recepción**. Solo el superadministrador puede administrar usuarios o módulos.
5. En **Configuración → Catálogo y pagos**, comprueba que los servicios y los métodos de pago estén activos. El registro básico permite introducir el valor efectivamente pagado y no exige asignar barbero ni calcular comisión.
6. Revisa la campaña existente en **Cliente de Oro** con el desarrollador. Si aún es un borrador, configura la meta **100**, el premio **corte gratuito** y las condiciones reales, y aprueba su publicación. No se inventan participaciones ni se reemplazan las condiciones ya publicadas.
7. Conserva `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en las variables del alojamiento; utiliza únicamente la clave pública. Compila y publica el frontend después de aplicar la migración. Comprueba un acceso real con cada cuenta en el Supabase de destino.

**Cuentas anteriores:** los UID que ya pertenecen a `campaign_owners` conservan su acceso completo como superadministradores. La migración no puede distinguir automáticamente al desarrollador del cliente. Si el propietario ya estaba en esa tabla, reasigna su cuenta desde **Configuración → Usuarios** con la cuenta del desarrollador. Esa operación cambia su membresía a propietario básico. Insertar solo una fila en `panel_members` no reduce un acceso que siga figurando en `campaign_owners`. Los usuarios antiguos de `reception_staff` conservan recepción básica.

Para cuentas nuevas también es posible asignar los roles desde SQL Editor:

```sql
insert into public.panel_members(user_id,role)
values ('UID_REAL_DEL_PROPIETARIO','owner'), ('UID_REAL_DE_RECEPCION','reception')
on conflict(user_id) do update set role=excluded.role;
```

El propietario puede iniciar sesión desde sus dispositivos mediante Supabase Auth. No se ha añadido un registro ni una lista especial de dispositivos; se mantienen las sesiones y políticas de la instancia existente.

## Permisos del paquete inicial

| Usuario | Funcionalidades |
| --- | --- |
| Superadministrador / desarrollador | Panel avanzado completo, registro básico y avanzado, equipo, ventas, comisiones, promociones, estadísticas, configuración, usuarios y módulos. |
| Propietario | Inicio e impacto web, registrar visitas y pagos, clientes e historial, corregir visitas básicas con motivo, consultar Cliente de Oro y confirmar la entrega del premio. |
| Recepción | Registrar visitas y pagos, buscar clientes, consultar visitas e historial y confirmar participaciones válidas. Sin reportes comerciales agregados, correcciones, entrega de premio ni configuración. |
| Público | Contador y condiciones de la campaña publicada, promociones y experiencia del QR. Sin fichas, celulares, ganador identificado ni otros datos personales. |

El propietario ve únicamente **Inicio**, **Registrar visita**, **Clientes y visitas** y **Cliente de Oro**. Recepción ve las tres secciones operativas correspondientes. Los enlaces directos a secciones no autorizadas llevan a una vista permitida; esos componentes no se montan. La API verifica los permisos actuales de la base en cada operación, aunque una sesión ya estuviera abierta. El frontend actualiza sus permisos al recuperar el foco y cada 30 segundos.

En **Configuración → Módulos**, el desarrollador puede cambiar las funcionalidades disponibles. Las cinco funciones básicas empiezan activas; las avanzadas empiezan desactivadas para el propietario. Recepción mantiene un límite de permisos operativos independientemente de estas opciones. Configuración y administración de permisos siguen reservadas al desarrollador. Caja y contabilidad quedan como opciones de una etapa futura y no tienen interfaz operativa nueva.

## Operación diaria

- En **Registrar visita**, selecciona servicio, importe, tipo, canal y pago. Los datos de identidad son opcionales. Para un cliente existente, abre **Identificar cliente** y busca su ficha. El celular se normaliza con el mecanismo existente y evita crear otra ficha con el mismo número.
- En **Clientes y visitas**, busca por nombre o celular, fechas y canal. Selecciona un cliente para ver su historial completo, con paginación. Las visitas básicas y las ventas avanzadas comparten el historial; las ventas con varios servicios cuentan como una visita.
- El propietario puede corregir servicio, importe, canal, tipo y método de pago de una visita básica. Se exige motivo y versión vigente; queda una auditoría antes/después. Las participaciones confirmadas conservan su identidad y elegibilidad. Las ventas avanzadas mantienen su flujo de anulación y liquidación original.
- La participación en Cliente de Oro desde el panel básico exige una visita pagada, identificada y dentro de la vigencia de una campaña publicada y abierta. **Se admite cualquier canal de llegada**, incluido Desconocido. Se confirma al registrar la visita o desde su historial. El canal original se conserva y participar no convierte una visita en una venta atribuida a la web. Un cliente cuenta una vez por campaña. Los reintentos usan el mismo identificador y la misma solicitud; una respuesta perdida no crea otra visita. El ganador es la participación válida número 100 cuando la meta configurada es 100. El propietario confirma la entrega del premio. Revisa que las condiciones publicadas reflejen los canales admitidos. Los rechazos al confirmar desde el historial indican si falta publicar, si la campaña terminó o alcanzó la meta, si la visita es anterior a su publicación o si el cliente ya participa.
- **Inicio** muestra visitas, ingresos cobrados, clientes nuevos, visitas recurrentes y atribución web para hoy, últimos siete días o este mes, en hora de Guayaquil. Los clientes nuevos identificados se cuentan una vez por período; las visitas anónimas declaradas nuevas se cuentan individualmente. Los registros antiguos sin identidad ni clasificación se muestran como sin clasificar. La atribución usa el canal de cada visita, sin inferir ventas adicionales ni ganancias netas. Las vistas de página y los clics digitales se presentan por separado.

## QR de los espejos

Conserva el destino `https://TU_DOMINIO/fidelidad?origen=qr-espejo`. Con el paquete inicial muestra agradecimiento, promociones vigentes, Cliente de Oro, opción de compartir, reseña honesta y voluntaria y datos para futuras visitas. El enlace de reseñas se toma de la configuración existente. El QR no registra visitas físicas ni incrementa participaciones.

Las tarjetas, sellos y canjes anteriores se conservan. Solo vuelven a mostrarse al habilitar **Fidelización avanzada**; sus API públicas también verifican esa habilitación. El desarrollador conserva acceso para gestionar lo existente. No se han añadido puntos, Wallet ni recompensas automáticas nuevas.

## Archivos y seguridad

| Archivos | Cambio |
| --- | --- |
| `panel-basico.sql` | Roles, módulos, protección de las RPC anteriores y políticas directas; visitas en `mvp_orders`/`mvp_sales`, consultas limitadas, impacto, auditoría y confirmación de participaciones. |
| `panel-oro-canales.sql` | Habilita cualquier canal en registro y confirmación básicos; conserva atribución, vigencia, permisos y participantes anteriores; detalla los motivos de rechazo. |
| `src/panelAccess.ts`, `src/ContentPanel.tsx` | Acceso obtenido del servidor, navegación por módulos y vistas autorizadas. |
| `src/basicPanelApi.ts`, `src/BasicPanel.tsx`, `src/basic-panel.css` | Formulario rápido, historial, correcciones, indicadores y campaña básica con estilos existentes. |
| `src/AdminSettings.tsx`, `src/panelSettings.ts` | Roles de equipo y configuración central de módulos para el desarrollador. |
| `src/MirrorVisit.tsx`, `src/Loyalty.tsx`, `src/routes.ts` | Experiencia del QR y conservación de la fidelización avanzada detrás de su módulo. |
| `scripts/test-panel.mjs`, `scripts/test-panel-ui.mjs`, `package.json`, `package-lock.json`, `.gitignore` | Pruebas aisladas y dependencias de desarrollo. |
| `README.md`, `ADMIN-BASICO.md` | Instalación y operación de esta etapa. |

Las tablas internas nuevas tienen RLS y no conceden acceso directo a usuarios públicos o autenticados. Las funciones públicas conceden ejecución explícita y las funciones administrativas validan rol y módulo antes de acceder a datos. El manifiesto de `panel-basico.sql` añade las comprobaciones a las RPC existentes conservando sus firmas y lógica avanzada. Si se añade una RPC administrativa en el futuro, debe usar `require_panel_module` y revocar la ejecución de `PUBLIC`/`anon`; el manifiesto identifica las funciones anteriores que ya están protegidas. Referencia: [seguridad de funciones en Supabase](https://supabase.com/docs/guides/database/functions).

## Validación

Para borrar las pruebas del panel básico, usa [limpiar-pruebas-panel-basico.sql](limpiar-pruebas-panel-basico.sql). **Antes de introducirlas**, ejecuta `select now();` en SQL Editor y guarda el resultado. Al terminar, coloca esa fecha en `fecha_inicio` dentro del archivo y verifica el UID de `usuario`. El script elimina las visitas básicas registradas por esa cuenta desde ese momento, sus participaciones y las fichas nuevas que queden sin referencias. Conserva cuentas, permisos, configuración, ventas avanzadas, datos anteriores e interacciones digitales. Si el premio se entregó a un ganador de prueba, restablece la campaña activa conservando sus condiciones; si las pruebas pertenecen a una campaña archivada o una liquidación, cancela la limpieza para evitar modificar ese historial. El script se ejecuta manualmente, nunca como una migración de instalación.

```sh
npm test
npm run test:ui
npm run build
```

`npm test` instala los esquemas anteriores y esta migración en PostgreSQL aislado con PGlite, simula los roles `anon`/`authenticated` y comprueba autorización real, registros previos, reintentos, correcciones, métricas, 100 participantes, ganador, entrega, archivo, ventas avanzadas, comisiones, liquidación y anulación. No utiliza una base remota.

`npm run test:ui` usa Playwright y respuestas de API de prueba para verificar navegación, URLs restringidas, registro y reintentos, móvil y QR. Utiliza Edge si está instalado en Windows, o Chromium de Playwright. En otros entornos instala el navegador con `npx playwright install chromium`, o indica `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. Guarda capturas en `.test-artifacts/`, excluido de Git. Las pruebas de navegador complementan las de PostgreSQL; no sustituyen una comprobación de integración en la instancia Supabase de destino.
