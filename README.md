# NATGOLD — The Art of the Cut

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

## Panel administrativo MVP

### Instalación y acceso

1. En Supabase, abre **SQL Editor**. Para un proyecto nuevo, ejecuta `content.sql`, `visit.sql` y `reception.sql` en ese orden. Si NATGOLD ya usa esas migraciones, continúa con el siguiente paso.
2. Ejecuta [mvp.sql](mvp.sql), [fidelidad.sql](fidelidad.sql) y [cliente-oro.sql](cliente-oro.sql), en ese orden. Cada archivo instala una parte del panel en el mismo proyecto Supabase. Las fichas anteriores de recepción siguen en `reception_visits`. Las ventas y visitas validadas del MVP empiezan con los servicios que el equipo registre en el nuevo flujo.
3. En **Authentication → Users**, toma el UID de cada cuenta. Agrega el del propietario a `public.campaign_owners` y el de cada recepcionista a `public.reception_staff`. Si antes usabas `content_editors` para acceder, asigna el rol correspondiente. El rol del propietario habilita las publicaciones.
4. Mantén `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en local y en Vercel. Usa la clave pública de Supabase en esas variables. Despliega el código e inicia sesión en `/?panel=1`.
5. En **Barberos**, crea los perfiles reales y asigna sus porcentajes. En **Configuración**, revisa la dirección del QR y añade los beneficios y el enlace de reseñas oficial cuando estén confirmados.

Para asignar los permisos en **SQL Editor**, ejecuta la sentencia que corresponde a cada cuenta con su UID real.

```sql
insert into public.campaign_owners (user_id)
values ('UID_DEL_PROPIETARIO') on conflict do nothing;

insert into public.reception_staff (user_id)
values ('UID_DE_RECEPCION') on conflict do nothing;
```

### Operación diaria

- **Registrar servicio** guarda servicio, barbero, importe, pago, canal y hora del servidor. Puedes registrar una venta anónima, buscar un cliente o crear su ficha. La edad y los intereses son opcionales. Una promoción vigente se puede aplicar a su servicio asociado por el importe publicado.
- **Clientes** muestra el consentimiento de contacto, fecha de alta, canal de adquisición y los servicios registrados. Las visitas, el gasto y el barbero habitual se calculan con ventas válidas. La ficha requiere nombre o celular. Cada celular ecuatoriano se normaliza para reducir duplicados.
- **Barberos, Historial de ventas y Comisiones** muestran actividad por período. La venta conserva el porcentaje y la comisión del momento del cobro. El propietario puede anular una venta con motivo. Las anulaciones se conservan en el historial y se descuentan de los indicadores.
- **Inicio** permite consultar hoy, este mes, los últimos 30 días o un período personalizado en hora de Guayaquil. Los clientes nuevos completaron su primera venta válida en el período. Los recurrentes ya tenían una venta válida anterior. Cada cliente identificado se cuenta una vez por período. Los ingresos después de comisiones descuentan exclusivamente la comisión del barbero.
- **Segmentos y promociones**, en Inicio, agrupa los clientes atendidos por edad e interés informado e indica cuántos dieron permiso de contacto. También muestra cuántas ventas aplicaron cada promoción.
- **Promociones** reúne las publicaciones de videos, ofertas y sorteos, Cliente de Oro y Asesoría Visítanos. El propietario revisa y publica las campañas.

### Fidelidad, QR e impacto digital

- Vincula el QR de los espejos a `https://TU_DOMINIO/fidelidad?origen=qr-espejo`. La dirección lista para copiar se muestra en **Configuración**. Conserva el parámetro `origen` si el QR existente usa una redirección editable.
- Para activar una tarjeta, abre **Clientes**, verifica la ficha y entrega a su titular el enlace o el código de un solo uso. Caduca en 15 minutos. La activación más reciente reemplaza el acceso previo. La tarjeta muestra servicios válidos vinculados a la ficha y conserva el acceso en el navegador que la activó.
- En **Promociones → Cliente de Oro**, guarda la meta de visitas, el premio y las condiciones, y luego aprueba la publicación. Recepción selecciona **Sitio web**, identifica al cliente y marca la visita elegible al registrar el servicio. La visita válida que alcanza la meta determina al ganador. Si se anula una visita antes de la entrega, el conteo se recalcula. El propietario confirma la entrega y conserva el ganador registrado.
- En **Inicio → Impacto digital**, compara durante 30 días las vistas y clics con los servicios válidos, los clientes cuyo canal de adquisición registrado fue la web y los ingresos de esas fichas. Las aperturas contabilizan el enlace etiquetado del QR. Estas interacciones son aproximadas y se miden por separado de los cobros. Registra la fecha de inicio del piloto y filtra ese período tras los primeros 30 días.

### Datos y permisos

| Migración | Datos y responsabilidades |
| --- | --- |
| `mvp.sql` | Clientes, catálogo operativo, barberos, ventas y comisiones históricas. RPC para registrar, anular y consultar datos. |
| `fidelidad.sql` | Configuración pública, códigos caducables, tarjetas privadas e interacciones digitales agregadas por día. |
| `cliente-oro.sql` | Aprobación, conteo de ventas elegibles, ganador y entrega del premio. |

Supabase Auth identifica al usuario. Las funciones y políticas del servidor verifican el rol. Recepción administra clientes, registra servicios y pagos y consulta los datos operativos. El propietario también puede modificar comisiones, publicar, anular ventas y cambiar la configuración. Las tablas privadas carecen de acceso directo desde el navegador. La tarjeta devuelve únicamente la cantidad, la fecha y el nombre del servicio de sus visitas. Los códigos y tokens de tarjeta se almacenan como hashes. La clave de cada intento de venta permite reintentar el mismo envío sin crear otra fila.

### Pruebas

- Compilación TypeScript y Vite con las rutas públicas prerenderizadas, incluida `/fidelidad`.
- Pruebas locales de PostgreSQL con las migraciones juntas. Se verificaron roles, promociones, celulares repetidos, reintentos de venta, comisiones históricas, anulaciones, activación de tarjeta, privacidad, Cliente de Oro e impacto digital.
- Pruebas en Chrome con datos locales de prueba. Se verificaron las vistas de propietario y recepción, el menú móvil, una venta anónima, su anulación, la activación de fidelidad y el contador público.
- Tras aplicar las migraciones a Supabase, verifica con cada cuenta del equipo. Comprueba también el QR impreso, el enlace oficial de reseñas y los importes de un día antes de empezar el piloto.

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

Las métricas del registro anterior se consultan desde **Configuración → Fichas de recepción anteriores** con una cuenta habilitada como propietario y recepción. El nuevo registro operativo se realiza en **Registrar servicio**.

## Roadmap interno

1. Consolidar NATGOLD BARBERSHOP en Guayaquil. Priorizar SEO local, ficha de Google y Maps, catálogo y perfiles reales, galería, promociones o sorteos aprobados, visitas físicas, fidelización y reputación.
2. Validar nuevas etapas operativas cuando existan responsables, oferta y capacidad real. La planificación incluye NATGOLD ACADEMY, nuevas sucursales, venta de productos, eventos, membresías y otras unidades. Mantén estas iniciativas en la planificación del equipo hasta que puedan atender al público. Las páginas, la navegación y el sitemap se limitan a lo operativo.
3. Cuando NATGOLD ACADEMY opere, publicar `/academy`, `/academy/cursos` y `/academy/inscripcion` bajo el mismo dominio e infraestructura. Darle navegación y SEO propios, con títulos, descripciones y contenidos enfocados en cursos e inscripciones.
