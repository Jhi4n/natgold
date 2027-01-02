# Rediseño público NATGOLD — Fase 1

Base visual, navegación y portada. Esta fase no modifica el panel, el esquema de Supabase, los módulos comerciales ni las reglas de caja.

- Sistema visual limitado a .natgold-site: tokens de color, tipografía, espaciado, bordes y botones. Se conserva Impact como título de marca y se usa una pila sans-serif moderna para la interfaz, sin descargar fuentes externas.
- Barra fija y navegación visible desde 1120px. Menú móvil accesible, cierre por Escape, enlace y clic exterior. WhatsApp solo aparece cuando existe un número válido en la configuración. La CTA indica consulta o planeación de visita, no una reserva confirmada.
- Portada: título original, video y escultura existentes, acceso a cortes y visita, asesoría como acción alternativa. No cambia la lógica de reproducción ni de pausa.
- Sección de servicios: encabezado y tarjetas con mejor jerarquía y ritmo. El catálogo público sigue siendo el existente; no se inventan precios ni se publican combos sin autorización.
- Fidelidad enlaza a la ruta existente, que mantiene sus controles de acceso y módulos.

## Verificación pendiente

Ejecutar npm run build y node scripts/test-public-design-ui.mjs; comprobar escritorio, tablet y celular, navegación fija, scroll a #asesor, transición de la escultura al video, pausa y retorno de imagen, enlaces de WhatsApp y regresión del panel. Fase siguiente: publicación segura de combos/precios y equipo; no se ha implementado reserva real ni un nuevo Club.
