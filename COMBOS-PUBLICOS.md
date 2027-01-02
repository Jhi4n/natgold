# NATGOLD — Combos y precios públicos

- [x] Sección pública en Inicio y /servicios.
- [x] Plus, Premium y VIP con precio, duración y beneficios de mvp_services.
- [x] Fotos de referencia existentes, diferenciadas por tier.
- [x] Premium destacado visualmente sin afirmar que sea el más vendido.
- [x] CTA por combo: WhatsApp si está configurado, o visita con combo preseleccionado.
- [x] RPC pública de solo lectura con proyección limitada, helper en esquema privado. La tabla administrativa conserva sus permisos y RLS.
- [x] Migración aplicada al proyecto NATGOLD (20270102061123); verificado con SET LOCAL ROLE anon: tres combos, precios 5/8/15, no acceso SELECT a mvp_services.
- [ ] Verificar build y render en Vercel, desktop y móvil, CTA y refresco de precios.
- [ ] Sustituir fotos de referencia por fotos reales autorizadas cuando estén disponibles.
- [ ] Reserva real con disponibilidad y confirmación (fase futura).

La publicación sigue los combos activos de precio fijo y tier 1–3, solicitados para la web. No se alteraron precios, ventas, comisiones ni licencias. La interfaz no publica precios estáticos si falla la consulta. Los tiempos son estimados y las elecciones de un grupo son alternativas, no todos los componentes a la vez.

## Fase 2.1 — refinamiento visual

- Tarjetas con todos los servicios y beneficios visibles directamente, sin tabla comparativa ni límite de cuatro beneficios. CTA antes del detalle y altura natural para evitar relleno vacío.
- Por solicitud del usuario, se muestran «Corte a elegir», «Bebida» y las opciones de complemento como «Barba o cejas», sin sus encabezados redundantes. Se ocultan duraciones y la nota al pie del catálogo público; los datos y las opciones de Caja rápida permanecen intactos. No se supone que VIP incluya todos los beneficios de Premium.
- Inicio reorganizado: experiencias, acceso a tarjeta existente, explorador y asesoría juntos, equipo/galería, promociones y Cliente de Oro agrupados, cuidado y ubicación al final.
- Galería de videos se muestra en Inicio solo cuando hay publicaciones válidas; su ruta sigue disponible. Se elimina la segunda escultura como fondo. Fotos de referencia siguen identificadas. No se cambia ningún permiso, venta, precio ni regla de fidelidad.
- Validación visual, build, dispositivos reales y fotografías propias pendientes.
