# NATGOLD — The Art of the Cut

El [registro flexible de clientes](CLIENTES-PROGRESIVOS.md) permite venta ocasional, alta con solo nombre, datos opcionales y edición desde caja. Instalar `panel-clientes-progresivos.sql` al final de las migraciones actuales y publicar el frontend para utilizar los estados de información y consentimiento.

El panel incorpora [módulos comerciales y pruebas gratuitas](MODULOS-COMERCIALES.md): centro «Impulsa tu negocio», ofertas autorizadas, pruebas por establecimiento y contratación manual desde una vista privada. Instalar `panel-modulos-comerciales.sql` después de las migraciones del POS y publicar el frontend. Las ofertas comienzan ocultas y el paquete contratado conserva su operación.

El POS incorpora [venta prioritaria de combos](REDISENO-POS-COMBOS.md), selección del corte incluido, mejoras entre paquetes y confirmación con cierre automático. Sobre la operación avanzada, se activa con `panel-pos-combos.sql` y el frontend actualizado.

La actualización administrativa del 19/12/2026 está documentada en [Operación avanzada](MEJORAS-OPERACION-AVANZADA.md): instalación ordenada, reparto de propinas, pagos parciales, consolidación de clientes y recuperación de ventas. Requiere ejecutar las tres migraciones nuevas y publicar el frontend.

NATGOLD BARBERSHOP es la unidad operativa de NATGOLD. El sitio acompaña a una barbería en Guayaquil, Ecuador. Sus objetivos son captar clientes, facilitar visitas y citas, y fortalecer la presencia local en Google y Maps.

## Desarrollo y despliegue

El proyecto usa React, Vite, TypeScript, Tailwind, GSAP y Lucide. Ejecuta `npm install` y `npm run dev` para trabajar en local. `npm run build` genera en `dist/` el HTML y los recursos de cada ruta. Usa `npm run preview` para comprobar el resultado de la compilación en local.

Configura el alojamiento para servir las rutas públicas con reescritura interna. Por ejemplo, `/barberos` debe servir `barberos/index.html` y conservar `/barberos` como URL pública. Sirve `404.html` con estado HTTP 404 cuando se solicite una ruta desconocida.

En Vercel, importa el repositorio y usa su carpeta raíz. `vercel.json` define Vite, instalación con `npm ci`, compilación con `npm run build` y salida `dist`. Los directorios generados contienen el HTML de cada página y `dist/404.html` es la página de error. [Configuración de Vercel](https://vercel.com/docs/project-configuration/vercel-json)

En **Settings → Environment Variables**, carga `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con la URL y la clave pública del Supabase que ya usa NATGOLD. Agrega `VITE_SITE_URL` con el origen HTTPS del dominio de producción para generar el sitemap y las canónicas. Los cambios de variables se aplican en el siguiente despliegue. Comprueba `/servicios/fade`, `/visitanos`, `/?panel=1` y `/sitemap.xml` en el dominio público. [Variables de entorno en Vercel](https://vercel.com/docs/environment-variables)

`src/data.ts` centraliza el catálogo y los datos comerciales. `src/routes.ts` define las rutas y sus metadatos, y `src/Site.tsx` compone las páginas públicas. `src/style.css` contiene los estilos y la duración de la entrada escultórica, configurada con `--hero-intro-duration`.

### Sitio público

| Ruta | Propósito |
| --- | --- |
| `/` | Presentación de NATGOLD y accesos a servicios, visitas y contacto para citas. |
| `/servicios` | Catálogo de servicios de la barbería. |
| `/servicios/[slug]` | Detalle de un servicio, con su técnica, duración estimada y acceso a una consulta. |
| `/barberos` | Equipo de la barbería. |
| `/galeria` | Portafolio para mostrar los cortes, el espacio y el trabajo en la silla. |
| `/promociones` | Ofertas y sorteos de la barbería. |
| `/visitanos` | Información para llegar y campaña de captación presencial. |
| `/nosotros` | Identidad y cultura de NATGOLD BARBERSHOP. |
| `/contacto` | Canales de contacto de la barbería. |
| `/fidelidad` | Activación de la tarjeta y consulta privada desde el QR de los espejos. |

La portada admite enlaces por sección, como `/#inicio`, `/#servicios` y `/#reserva`. Este último lleva a Visítanos. El botón **Asesoramiento previo** abre el asesor de estilos en `/#asesor`. Para solicitar una cita o consultar un servicio se usa el WhatsApp de la barbería cuando está configurado. Visítanos y Contacto ofrecen los datos disponibles. El panel interno se abre con `/?panel=1` y usa Supabase Auth.

### SEO local y datos de publicación

Configura `VITE_SITE_URL` con la URL raíz HTTPS del dominio publicado para generar URLs canónicas, enlaces para compartir y el sitemap con las páginas operativas. Los títulos y descripciones de las páginas de servicios reflejan los cortes ofrecidos y la ubicación real. Usa **Guayaquil, Ecuador** y añade el sector cuando la barbería lo confirme. Completa la dirección real para generar los datos estructurados de la barbería en la portada.

Completa `config` en `src/data.ts` con el sector, la dirección, los horarios, los canales de contacto y los enlaces oficiales a Maps y reseñas. `maps` es el enlace para abrir Google Maps y `mapsEmbed` es la URL `src` del mapa de `/visitanos`. Usa el código de país en ambos números. `phone` lleva `+` y `whatsapp` lleva solo dígitos. Mantén dirección, horarios y contacto alineados con el Perfil de Empresa de Google. Añade los profesionales a `barbers`, las fotos y sus textos alternativos a `gallery` y los precios vigentes a `services`. Para incorporar archivos de fotos, colócalos en `public/` y usa su ruta pública en `src/data.ts`, por ejemplo `/galeria/fade.jpg` para `public/galeria/fade.jpg`. La galería identifica como referencias visuales las imágenes iniciales mientras se agregan trabajos verificados. Usa material propio o autorizado para presentar los cortes y el local. La escultura de portada es una pieza conceptual.

Después del despliegue, comprueba las URLs directas, los metadatos, el sitemap, el acceso desde Google Maps y los botones de contacto en móvil. Revisa también el foco de teclado y la preferencia de movimiento reducido. El esquema inicial de citas está en `supabase.sql`, con exclusión de intervalos por barbero. La reserva real requiere una operación de disponibilidad y confirmación protegida. El flujo de fotos de clientes requiere permisos de acceso y una política de retención antes de almacenar imágenes.

Valida los datos estructurados y envía el sitemap en Search Console tras publicar. [Datos de empresa en Google](https://developers.google.com/search/docs/appearance/establish-business-details) · [Guía de sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

## Panel administrativo

La etapa actual se configura con [ADMINISTRACION.md](ADMINISTRACION.md): un panel operativo para el **Administrador** del local y el **Superadministrador** desarrollador. Incluye Inicio diario sin gráficos, clientes, [Caja rápida](CAJA-RAPIDA.md) con catálogo, combos, productos y cambio, análisis de ventas del día, propinas, equipo, comisiones automáticas y registro de pagos. Semana y Mes están bloqueados en Ventas para el paquete del administrador. El panel básico fue retirado de la navegación; sus datos se conservan. Aplica `panel-administracion.sql` después de `panel-equipo.sql`, luego [panel-ventas.sql](panel-ventas.sql) y por último [panel-caja-rapida.sql](panel-caja-rapida.sql).

### Instalación y acceso

1. En un Supabase nuevo, abre **SQL Editor** y ejecuta `content.sql`, `visit.sql`, `reception.sql`, `mvp.sql`, `fidelidad.sql` y `cliente-oro.sql`, en ese orden. Si ya utilizas el panel anterior, empieza en el siguiente paso.
2. Aplica [panel-operaciones.sql](panel-operaciones.sql), [panel-configuracion.sql](panel-configuracion.sql), [panel-fidelidad.sql](panel-fidelidad.sql), [panel-campanas.sql](panel-campanas.sql) y [panel-reportes.sql](panel-reportes.sql), en ese orden. Las ventas anteriores conservan sus importes y comisiones y aparecen como ventas de un servicio. Las fichas del primer registro de recepción quedan en su archivo histórico.
3. Aplica `panel-basico.sql`, `panel-oro-canales.sql`, [panel-equipo.sql](panel-equipo.sql), [panel-administracion.sql](panel-administracion.sql), [panel-ventas.sql](panel-ventas.sql) y [panel-caja-rapida.sql](panel-caja-rapida.sql), en ese orden. Si se necesitan las filas del Excel, ejecuta su importador antes de Caja rápida. La administración migra el antiguo propietario básico al rol Administrador y Ventas limita sus consultas a un día. Crea la primera cuenta de desarrollador en **Authentication → Users** y autorízala por UID en `public.campaign_owners`. Los accesos existentes en `public.reception_staff` siguen vigentes.
4. Copia [.env.example](.env.example) a `.env.local` y completa los valores. En Vercel usa las mismas variables con la clave **pública**. Ejecuta `npm install` y `npm run dev` para probar `/?panel=1`. Publica el código después de aplicar las migraciones.
5. Completa los precios reales y activa los pagos disponibles en **Configuración → Catálogo y pagos**. Agrega o actualiza a los barberos con su comisión y, si aplica, sus precios particulares. El catálogo operativo se instala con los nombres de servicios existentes. El administrador fija sus precios antes de que recepción los pueda cobrar.
6. Revisa los datos públicos del local en **Configuración → Negocio**. Completa en **Fidelización** el enlace de reseñas, los beneficios y las reglas de sellos cuando estén aprobadas.

Para asignar los permisos en **SQL Editor**, ejecuta la sentencia que corresponde a cada cuenta con su UID real.

```sql
insert into public.campaign_owners (user_id)
values ('UID_DEL_DESARROLLADOR') on conflict do nothing;

insert into public.panel_members (user_id, role)
values ('UID_DEL_ADMINISTRADOR_DEL_LOCAL', 'admin')
on conflict (user_id) do update set role = excluded.role, barber_id = null;

insert into public.reception_staff (user_id)
values ('UID_DE_RECEPCION') on conflict do nothing;
```

### Cuentas del equipo y recuperación

1. Publica la función de Supabase desde la raíz del proyecto con `supabase functions deploy provision-employee --project-ref TU_PROJECT_REF`. Usa las credenciales de servidor integradas de Edge Functions. En Vercel se usa la clave pública de `.env.example`. [Despliegue de Edge Functions](https://supabase.com/docs/guides/functions/deploy)
2. En **Authentication → URL Configuration**, establece el dominio de producción como Site URL y agrega `https://TU_DOMINIO/?panel=1&recuperar=1` a Redirect URLs. Para probar en local, registra también la URL con el origen exacto que uses, por ejemplo `http://localhost:5173/?panel=1&recuperar=1`. La plantilla de recuperación usa el enlace estándar `{{ .ConfirmationURL }}`. Mantén habilitado el acceso por correo y configura SMTP para enviar correos a los empleados. [URLs de redirección](https://supabase.com/docs/guides/auth/redirect-urls) · [SMTP de Supabase Auth](https://supabase.com/docs/guides/auth/auth-smtp)
3. En **Equipo → Agregar empleado**, elige **Recepcionista**, **Barbero** o **Administrador** e ingresa el correo. Si eliges Barbero, vincula su ficha. Comparte la contraseña temporal generada por un canal privado. La contraseña aparece al crear la cuenta. El primer acceso exige elegir una nueva, de al menos 12 caracteres, y volver a iniciar sesión. Si el empleado pierde la clave temporal, puede solicitar un enlace desde **¿Olvidaste tu contraseña?**.
4. Para una cuenta existente, usa **Asignar a cuenta existente** o **Editar acceso**. El rol y el vínculo de barbero cambian sin restablecer la contraseña actual. **Revocar acceso** retira los permisos del panel y conserva el historial comercial. El superadministrador puede administrar también las cuentas de propietario y los módulos.

**Equipo** reúne en el directorio las cuentas con acceso al panel y las fichas de barberos pendientes de vincular. Puedes buscar por nombre de ficha o correo y filtrar por rol. En **Barberos** se configuran las fichas, los precios y las comisiones.

| Rol | Acceso |
| --- | --- |
| Administrador | Inicio diario, clientes, ventas, equipo, comisiones, registro de pagos y configuración comercial. |
| Barbero | Servicios, comisiones y liquidaciones de la ficha vinculada a su cuenta. |
| Recepcionista | Registro de servicios con barbero, clientes, Cliente de Oro y resumen de sus propios cobros. |

Recepción usa **Caja rápida** para asignar al barbero y generar la comisión automáticamente. El antiguo registro básico no aparece en el panel. En el panel del barbero, las comisiones se agrupan por fecha del servicio y las liquidaciones por fecha de pago, en hora de Guayaquil. El resumen de recepción muestra sus propios cobros; el Inicio general queda reservado a administrador y superadministrador.

Prueba el primer acceso, el correo de recuperación y un cobro con cada rol en la instancia de destino. `npm test` verifica los permisos y el aislamiento de datos en PostgreSQL local. `npm run test:ui` combina pruebas con respuestas simuladas y recorridos de ventas/pagos con PostgreSQL real aislado; no se conecta al Supabase publicado.

### Operación diaria

- **Caja rápida** guarda una venta ocasional o identificada con servicios/productos, elecciones de combos, cantidades, profesional, precio y promoción por línea, método de pago, efectivo recibido, cambio y origen. Permite conservar borradores privados. Recepción respeta tarifas fijas y mínimos, y puede indicar el importe en artículos configurados como variables. El administrador puede ajustar precios. El canal de adquisición de la ficha y el canal de llegada para una venta se registran por separado.
- **Ventas** permite buscar por cliente, celular o servicio, y filtrar por fecha, barbero, servicio y pago. El administrador puede exportar el resultado a CSV y anular una venta indicando el motivo. La anulación conserva el registro y ajusta los indicadores, visitas y comisiones pendientes.
- **Clientes** muestra consentimiento, fecha de alta, canal de adquisición, visitas, gasto, frecuencia y barberos que atendieron al cliente. La ficha requiere nombre o celular. La normalización y el índice único del celular ayudan a prevenir duplicados. La actualización avanzada permite consolidar fichas con motivo y auditoría, conservando su historial.
- **Barberos** permite controlar el estado activo, precios por servicio, fotografía, porcentaje fijo y actividad por período. **Comisiones** conserva la tasa de cada servicio. La actualización avanzada incorpora propinas asignadas, pagos parciales por partida, método y referencia; una venta anulada después del pago genera un saldo que se resuelve con un ajuste vinculado, conservando los pagos originales.
- **Inicio** muestra ingresos del día, comisiones generadas, restante antes de otros gastos, servicios, pagos al equipo y pendientes acumulados. Incluye tablas de rendimiento por barbero, últimos cobros y medios de pago. No usa gráficos. Las fechas se calculan en hora de Guayaquil.
- **Estadísticas**, disponible para el desarrollador, conserva los análisis extensos anteriores. El administrador del local utiliza el resumen diario de Inicio.
- **Promociones** reúne las publicaciones de videos, ofertas y sorteos, Cliente de Oro y Asesoría Visítanos. El propietario revisa y publica las campañas.

### Fidelidad, QR e impacto digital

- Vincula el QR de los espejos a `https://TU_DOMINIO/fidelidad?origen=qr-espejo`. La dirección lista para copiar se muestra en **Configuración**. Conserva el parámetro `origen` si el QR existente usa una redirección editable.
- Para activar una tarjeta, abre **Clientes**, verifica la ficha y entrega a su titular el enlace o el código de un solo uso. Caduca en 15 minutos. La activación más reciente reemplaza el acceso previo. Una activación desde el enlace etiquetado se contabiliza por separado de las aperturas del QR.
- La tarjeta registra un sello por venta válida pagada que incluya un servicio elegible. El administrador configura la meta y el premio. Recepción confirma el canje en **Clientes** cuando entrega el beneficio. Cambiar la meta o el servicio abre un nuevo ciclo de sellos y conserva los canjes anteriores.
- En **Promociones → Cliente de Oro**, guarda la meta, el premio y las condiciones, y aprueba la publicación. Recepción selecciona **Página web**, identifica al cliente y marca la venta elegible. Cada cliente cuenta una vez por campaña. Quien completa la meta recibe el premio y el administrador registra la entrega. El historial conserva las participaciones, cierres y ganadores al iniciar otro ciclo.
- En **Estadísticas**, selecciona los primeros 30 días de operación para evaluar captación digital y visitas confirmadas. Las cifras digitales son aproximadas. La atribución usa la información registrada en la ficha y en la venta.

### Datos y permisos

| Migración | Datos y responsabilidades |
| --- | --- |
| `panel-operaciones.sql` | Cabeceras de venta y líneas compatibles con el historial anterior, precios por servicio y barbero, pagos habilitados y liquidaciones. |
| `panel-configuracion.sql` | Perfil del negocio, asignación de roles y métricas de clientes. |
| `panel-fidelidad.sql` | Activaciones atribuidas al QR, reglas de sellos, progreso y canjes. |
| `panel-campanas.sql` | Un cliente por ciclo, cierre, archivo, reinicio e historial de Cliente de Oro. |
| `panel-reportes.sql` | Tendencias comerciales, períodos comparables, atribución web y eventos de interacción. |
| `panel-ventas.sql` | Análisis comercial diario, bloqueo de períodos extendidos, productos, propinas y comisiones por producto. Se aplica después de `panel-administracion.sql`. |
| `panel-caja-rapida.sql` | Catálogo del PDF, modos de precio, combos y elecciones incluidas, cobro con cambio, búsqueda de confirmación y borradores privados. Se aplica al final. |

La interfaz usa módulos React y la base es PostgreSQL en Supabase. Supabase Auth identifica a los usuarios y las funciones y políticas verifican sus permisos. Recepción puede consultar su registro de ventas y las fichas necesarias para atender a clientes. El administrador tiene acceso a reportes, comisiones, exportación, configuración y anulaciones. Los códigos y tokens de tarjeta se almacenan como hashes. El registro de varias líneas usa una transacción y un identificador de reintento. Cada comisión puede pertenecer a una sola liquidación.

### Pruebas

- Compilación TypeScript y Vite con 15 rutas públicas prerenderizadas, incluida `/fidelidad`.
- PostgreSQL local con instalaciones repetidas y registros anteriores. Se verificaron roles, precios, promociones, venta multilínea atómica, reintentos, liquidación única, anulaciones, campañas, configuración, QR, sellos, canjes y reportes.
- Chrome en escritorio y celular con datos aislados. Se verificaron Inicio, Estadísticas, navegación móvil, búsqueda de cliente, registro ocasional y registro de dos servicios con distintos barberos, promoción, transferencia y Cliente de Oro. También se verificaron el CSV, la anulación, la liquidación manual, los métodos de pago y los datos públicos de contacto. Dos pulsaciones enviaron una sola venta.

### Puesta en marcha

Aplica las migraciones y prueba una venta con cada rol en la instancia de Supabase que usará la barbería. El QR impreso debe apuntar al enlace de Configuración. Confirma el catálogo y sus precios, los horarios, el enlace de reseñas, los datos de contacto y las condiciones reales de los beneficios. Los datos públicos editados desde el panel se cargan al abrir la web. La dirección y los metadatos que se generan en la compilación se mantienen en `src/data.ts`.

## Videos, ofertas y sorteos

Desde `/?panel=1`, el propietario abre **Promociones → Publicaciones**. Añade videos, ofertas o sorteos, pulsa **Destacar** en el video que debe aparecer primero y termina con **Publicar cambios**.

Los enlaces de YouTube, incluidos Shorts, y los archivos HTTPS MP4 o WebM tienen reproducción dentro del sitio. Las publicaciones de Instagram se pueden abrir dentro del sitio si permiten inserciones. TikTok y otros enlaces abren la publicación original. La portada es opcional. Las fechas de las promociones se ingresan en hora de Ecuador continental. Para publicar un sorteo, indica las condiciones de participación y la vigencia. Puedes añadir un enlace HTTPS a las bases.

## Campaña Visítanos

La campaña invita a quien llega por la web a pedir una asesoría en la barbería. El borrador que revisa el propietario usa «¿No sabes qué corte te queda mejor?» y «Menciona que vienes desde nuestra página web y recibe una asesoría personalizada de estilo gratuita.»

1. Ejecuta `visit.sql` después de `content.sql`. Autoriza al propietario con su UUID de Supabase Authentication en `public.campaign_owners` usando el ejemplo del archivo SQL.
2. En `/?panel=1`, abre **Promociones → Asesoría Visítanos** y revisa el texto y la vigencia en hora de Ecuador continental. Confirma que el equipo de la barbería pueda atender la asesoría ofrecida y reconocer la mención de la web. Pulsa **Guardar borrador** si haces cambios.
3. El propietario pulsa **Aprobar y publicar campaña**. La oferta aparece en `/visitanos` y en el bloque de la portada durante la vigencia configurada. **Pausar campaña** retira la oferta. Guardar cambios abre una nueva medición y devuelve la campaña a borrador para una nueva aprobación.

El panel muestra las vistas de la tarjeta, los clics en Cómo llegar y WhatsApp, y las asesorías realizadas en el local. Las vistas y los clics se cuentan una vez por sesión de navegador cuando el almacenamiento de sesión está disponible. El propietario pulsa **Registrar una asesoría presencial** cuando atiende a un visitante que menciona la web. Consulta **Medición de esta versión** y **Totales de todas las versiones** en el panel. Anota las cifras de la versión y su vigencia antes de editarla si quieres comparar campañas por separado. Para medir la captación general, revisa la visibilidad y las solicitudes de ruta en el Perfil de Empresa de Google, junto con visitas, repetición y reseñas de clientes.

## Fichas de recepción anteriores

Las métricas del registro anterior se consultan desde **Configuración → Negocio → Fichas de recepción anteriores** con una cuenta habilitada como administrador y recepción. El registro operativo actual se realiza en **Caja rápida**.

## Roadmap interno

1. Consolidar NATGOLD BARBERSHOP en Guayaquil. Priorizar SEO local, ficha de Google y Maps, catálogo y perfiles reales, galería, promociones o sorteos aprobados, visitas físicas, fidelización y reputación.
2. Validar nuevas etapas operativas cuando existan responsables, oferta y capacidad real. La planificación incluye NATGOLD ACADEMY, nuevas sucursales, venta de productos, eventos, membresías y otras unidades. Mantén estas iniciativas en la planificación del equipo hasta que puedan atender al público. Las páginas, la navegación y el sitemap se limitan a lo operativo.
3. Cuando NATGOLD ACADEMY opere, publicar `/academy`, `/academy/cursos` y `/academy/inscripcion` bajo el mismo dominio e infraestructura. Darle navegación y SEO propios, con títulos, descripciones y contenidos enfocados en cursos e inscripciones.
