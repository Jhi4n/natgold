# Video de portada NATGOLD

La portada conserva la entrada de la escultura (1,25 s). Después, el video comienza automáticamente cuando la sección es visible y el navegador permite autoplay. La escultura desaparece solamente al comenzar la reproducción. El video se sitúa a la derecha y usa máscaras CSS de degradado en los cuatro bordes; el texto y CTA permanecen en su lugar. En móviles se ajusta al espacio disponible.

## Archivo requerido

Colocar el MP4 optimizado entregado junto con este cambio en `public/natgold-hero.mp4`. El archivo binario no está incluido en este commit. No utilizar una URL de WhatsApp ni un enlace temporal. Sin ese archivo se conserva la escultura como fallback.

El video se reproduce en silencio y en bucle, se pausa al salir de la portada o cambiar de pestaña, incluye un control manual para detenerlo y respeta la preferencia de movimiento reducido.

## Validación antes de publicar

- Confirmar que el archivo existe en public y ejecutar npm run build.
- En desktop y móvil, comprobar entrada, transición suave, bordes difuminados y texto legible.
- Verificar autoplay silenciado, bucle, pausa manual, cambio de pestaña y salida de sección.
- Simular video ausente/autoplay bloqueado: la escultura debe permanecer visible.
- Activar movimiento reducido: no se debe cargar el video.
