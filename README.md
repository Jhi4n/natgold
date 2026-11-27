# NATGOLD — The Art of the Cut

React + Vite + TypeScript, Tailwind, GSAP/ScrollTrigger, Framer Motion y Lucide. Ejecutar `npm install` y `npm run dev`. `npm run build` genera dist.

Arquitectura: hero escultórico → servicios → catálogo/asesor → ambiente → comparador → cuidado → comunidad → reserva. `src/data.ts` contiene datos configurables; `src/main.tsx` contiene la experiencia; `src/style.css` contiene estilos mobile-first.

La imagen escultórica aportada es una referencia conceptual, no una foto del negocio. Sustituir por fotografías propias/licenciadas antes de publicar. No hay imágenes auténticas de cortes, instalaciones ni clientes. Los tiempos y horarios son ilustrativos; los precios, contacto, barberos y reseñas están pendientes. El comparador acepta imágenes locales. Los favoritos viven durante la sesión. La reserva solo bloquea horarios de ejemplo en el mismo navegador (no garantiza concurrencia entre dispositivos). No envía datos ni archivos. El asesor es orientativo.

Supabase: se incluye esquema inicial con exclusión de intervalos por barbero. Falta configurar proyecto, autenticar personal, implementar una RPC segura de disponibilidad/reserva y conectar interfaz. No exponer claves de servicio ni habilitar escritura pública indiscriminada. Implementar subida privada y políticas de retención antes de recibir fotos. Configurar WhatsApp, horarios y dirección reales en data.ts.

Pruebas pendientes: instalación y build con dependencias, navegador en 360/390/430 px, accesibilidad, dispositivos táctiles, rendimiento y concurrencia real.

## Videos y ofertas

1. Ejecuta `content.sql` una vez en el editor SQL del proyecto Supabase.
2. Crea la cuenta del barbero en Authentication y añade su UUID a `public.content_editors` con el ejemplo del archivo SQL.
3. Configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con la URL y la clave pública del proyecto en el entorno de compilación. Para desarrollo local puedes usar `.env.local`. Usa una clave pública y conserva la clave de servicio en Supabase.
4. Abre el sitio con `?panel=1` e inicia sesión. Añade videos u ofertas, pulsa **Destacar** en el video que debe aparecer primero y termina con **Publicar cambios**.

Los enlaces de YouTube, incluidos Shorts, y los archivos HTTPS MP4 o WebM tienen reproducción dentro del sitio. Las publicaciones de Instagram se pueden abrir dentro del sitio si permiten inserciones. TikTok y otros enlaces abren la publicación original. La portada es opcional. Las fechas de las ofertas se ingresan en hora de Ecuador continental. Al abrir una oferta, la reserva de demostración preselecciona el servicio.
