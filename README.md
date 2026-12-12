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

La portada admite enlaces por sección, como `/#inicio`, `/#servicios` y `/#reserva`. Este último lleva a Visítanos. El botón **Asesoramiento previo** abre el asesor de estilos en `/#asesor`. Para solicitar una cita o consultar un servicio se usa el WhatsApp de la barbería cuando está configurado. Visítanos y Contacto ofrecen los datos disponibles. El panel interno se abre con `/?panel=1` y usa Supabase Auth.

### SEO local y datos de publicación

Configura `VITE_SITE_URL` con la URL raíz HTTPS del dominio publicado para generar URLs canónicas, enlaces para compartir y el sitemap con las páginas operativas. Los títulos y descripciones de las páginas de servicios reflejan los cortes ofrecidos y la ubicación real. Usa **Guayaquil, Ecuador** y añade el sector cuando la barbería lo confirme. Completa la dirección real para generar los datos estructurados de la barbería en la portada.

Completa `config` en `src/data.ts` con el sector, la dirección, los horarios, los canales de contacto y los enlaces oficiales a Maps y reseñas. `maps` es el enlace para abrir Google Maps y `mapsEmbed` es la URL `src` del mapa de `/visitanos`. Usa el código de país en ambos números. `phone` lleva `+` y `whatsapp` lleva solo dígitos. Mantén dirección, horarios y contacto alineados con el Perfil de Empresa de Google. Añade los profesionales a `barbers`, las fotos y sus textos alternativos a `gallery` y los precios vigentes a `services`. Para incorporar archivos de fotos, colócalos en `public/` y usa su ruta pública en `src/data.ts`, por ejemplo `/galeria/fade.jpg` para `public/galeria/fade.jpg`. La galería identifica como referencias visuales las imágenes iniciales mientras se agregan trabajos verificados. Usa material propio o autorizado para presentar los cortes y el local. La escultura de portada es una pieza conceptual.

Después del despliegue, comprueba las URLs directas, los metadatos, el sitemap, el acceso desde Google Maps y los botones de contacto en móvil. Revisa también el foco de teclado y la preferencia de movimiento reducido. El esquema inicial de citas está en `supabase.sql`, con exclusión de intervalos por barbero. La reserva real requiere una operación de disponibilidad y confirmación protegida. El flujo de fotos de clientes requiere permisos de acceso y una política de retención antes de almacenar imágenes.

Valida los datos estructurados y envía el sitemap en Search Console tras publicar. [Datos de empresa en Google](https://developers.google.com/search/docs/appearance/establish-business-details) · [Guía de sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

## Videos, ofertas y sorteos

1. Ejecuta `content.sql` una vez en el editor SQL del proyecto Supabase.
2. Crea la cuenta del barbero en Authentication y añade su UUID a `public.content_editors` con el ejemplo del archivo SQL.
3. Configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con la URL y la clave pública del proyecto en el entorno de compilación. Para desarrollo local puedes usar `.env.local`. Usa una clave pública y conserva la clave de servicio en Supabase.
4. Abre `/?panel=1` e inicia sesión. Añade videos, ofertas o sorteos, pulsa **Destacar** en el video que debe aparecer primero y termina con **Publicar cambios**.

Los enlaces de YouTube, incluidos Shorts, y los archivos HTTPS MP4 o WebM tienen reproducción dentro del sitio. Las publicaciones de Instagram se pueden abrir dentro del sitio si permiten inserciones. TikTok y otros enlaces abren la publicación original. La portada es opcional. Las fechas de las promociones se ingresan en hora de Ecuador continental. Para publicar un sorteo, indica las condiciones de participación y la vigencia. Puedes añadir un enlace HTTPS a las bases.

## Campaña Visítanos

La campaña invita a quien llega por la web a pedir una asesoría en la barbería. El borrador que revisa el propietario usa «¿No sabes qué corte te queda mejor?» y «Menciona que vienes desde nuestra página web y recibe una asesoría personalizada de estilo gratuita.»

1. Ejecuta `visit.sql` después de `content.sql`. Autoriza al propietario con su UUID de Supabase Authentication en `public.campaign_owners` usando el ejemplo del archivo SQL.
2. En `/?panel=1`, abre **Campaña Visítanos** y revisa el texto y la vigencia en hora de Ecuador continental. Confirma que el equipo de la barbería pueda atender la asesoría ofrecida y reconocer la mención de la web. Pulsa **Guardar borrador** si haces cambios.
3. El propietario pulsa **Aprobar y publicar campaña**. La oferta aparece en `/visitanos` y en el bloque de la portada durante la vigencia configurada. **Pausar campaña** retira la oferta. Guardar cambios abre una nueva medición y devuelve la campaña a borrador para una nueva aprobación.

El panel muestra las vistas de la tarjeta, los clics en Cómo llegar y WhatsApp, y las asesorías realizadas en el local. Las vistas y los clics se cuentan una vez por sesión de navegador cuando el almacenamiento de sesión está disponible. El propietario pulsa **Registrar una asesoría presencial** cuando atiende a un visitante que menciona la web. Consulta **Medición de esta versión** y **Totales de todas las versiones** en el panel. Anota las cifras de la versión y su vigencia antes de editarla si quieres comparar campañas por separado. Para medir la captación general, revisa la visibilidad y las solicitudes de ruta en el Perfil de Empresa de Google, junto con visitas, repetición y reseñas de clientes.

## Recepción privada

1. Ejecuta `reception.sql` en el editor SQL del proyecto Supabase. Puedes aplicar esta migración por separado.
2. Crea o selecciona la cuenta del personal en Authentication. Agrega su UUID a `public.reception_staff` con el ejemplo de la migración. Este permiso habilita Recepción de forma independiente a los permisos de contenido y campañas.
3. Con `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` configuradas, inicia sesión en `/?panel=1` y abre **Recepción**. Desde allí el personal autorizado registra visitas, edita las fichas de la lista de las 20 visitas más recientes y consulta las métricas.

La ficha toma la fecha de Guayaquil. El nombre, celular, edad, servicio, interés principal, tipo de visita, canal de llegada y campaña son opcionales. Puedes registrar la visita con los campos en blanco. Marca **Sí autorizó** solo cuando la persona conceda el permiso de contacto expresamente y haya compartido su celular. Si lo rechaza, marca **No autorizó**. Puedes dejar el permiso **Sin registrar**.

El canal se anota según lo que cuente la persona. Elige Instagram, TikTok, Google / Maps, WhatsApp, Recomendación, Pasó por el local, Sitio web u Otro. El tipo puede ser **Primera visita** o **Visita recurrente**. Si menciona una campaña, escribe su nombre. Usa el mismo nombre en todas las fichas de esa campaña para agruparlas.

El informe abre con los últimos 30 días. El rango incluye las fechas de inicio y fin en hora de Guayaquil. Sus totales cuentan fichas de visita, fichas con celular y fichas con permiso de contacto. Los desgloses por rango de edad, servicio, interés, canal, campaña y tipo de visita usan los campos informados. Las vistas y clics de la campaña en la web se consultan en **Campaña Visítanos**.

## Roadmap interno

1. Consolidar NATGOLD BARBERSHOP en Guayaquil. Priorizar SEO local, ficha de Google y Maps, catálogo y perfiles reales, galería, promociones o sorteos aprobados, visitas físicas, fidelización y reputación.
2. Validar nuevas etapas operativas cuando existan responsables, oferta y capacidad real. La planificación incluye NATGOLD ACADEMY, nuevas sucursales, venta de productos, eventos, membresías y otras unidades. Mantén estas iniciativas en la planificación del equipo hasta que puedan atender al público. Las páginas, la navegación y el sitemap se limitan a lo operativo.
3. Cuando NATGOLD ACADEMY opere, publicar `/academy`, `/academy/cursos` y `/academy/inscripcion` bajo el mismo dominio e infraestructura. Darle navegación y SEO propios, con títulos, descripciones y contenidos enfocados en cursos e inscripciones.
