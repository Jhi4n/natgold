# Video de portada NATGOLD

La portada conserva la entrada de la escultura (1,25 s). Después, el video intenta reproducirse automáticamente en silencio y en bucle. La escultura desaparece solamente al comenzar la reproducción. El video se sitúa a la derecha en escritorio y centrado en celulares; usa máscaras CSS de degradado para difuminar los cuatro bordes.

## Archivo

El MP4 se encuentra en `public/natgold-hero.mp4`. Si falla la carga, se conserva la escultura como respaldo.

## Reproducción

La aplicación no pausa el video al hacer scroll ni al cambiar de pestaña. El botón Pausar video detiene la reproducción y conserva la pausa hasta que el visitante pulse Reproducir video. Si el navegador suspende la reproducción por sus propias políticas, la aplicación intenta reanudarla al regresar a la pestaña o a la portada, sin anular una pausa manual. Si el navegador bloquea el autoplay, se ofrece el botón Reproducir video. Se respeta la preferencia de movimiento reducido.

## Validación antes de publicar

- Ejecutar npm run build.
- Comprobar escritorio y móvil: entrada, transición suave, centrado móvil y texto legible.
- Confirmar autoplay silenciado, bucle y ausencia de pausas provocadas por scroll o cambio de pestaña.
- Pausar manualmente, bajar y regresar: el video debe permanecer pausado.
- Reproducir manualmente, comprobar recuperación tras suspensión del navegador.
- Simular video ausente/autoplay bloqueado y activar movimiento reducido.
