# Caja rápida — venta por combos

Rediseño sobre el POS existente, siguiendo el documento de estrategia comercial. Mantiene clientes, empleados, comisiones, propinas asignadas, borradores, idempotencia, roles y recuperación de cobros sin respuesta.

## Activación

1. Con las migraciones existentes y las tres de [Operación avanzada](MEJORAS-OPERACION-AVANZADA.md) instaladas, ejecutar completo [panel-pos-combos.sql](panel-pos-combos.sql) en Supabase SQL Editor.
2. Para seleccionar los combos con un clic, ejecutar completo [panel-pos-combos-simples.sql](panel-pos-combos-simples.sql) **al final**, después de las demás actualizaciones ya instaladas. Es la copia para SQL Editor de [la migración generada con Supabase CLI](supabase/migrations/20261228053558_simple_combo_packages.sql); ejecutar solo una de las dos copias. Si el sistema ya está actualizado, únicamente hace falta este SQL nuevo.
3. Publicar el frontend actualizado y recargar las sesiones abiertas.

### Combos de un clic — 28/12/2026

Plus, Premium y VIP se agregan directamente al carrito con **Agregar**. Sus inclusiones aparecen como información; no se exige elegir técnica, bebida, barba/cejas ni confirmar facial o masaje. El resumen, la edición y el servidor admiten el paquete completo sin elecciones. No se registra una bebida o técnica ficticia. El precio y la composición siguen siendo los configurados en Supabase; esta actualización no cambia esos importes ni las ventas históricas.

Las alternativas conservan sus vínculos de catálogo para detectar cobros duplicados. Cobrar aparte una bebida, corte u otro componente cubierto exige confirmar una unidad adicional de pago. Una mejora puede absorber una bebida por unidad del combo, no todas las alternativas, y conserva los extras pagados y los servicios de otros profesionales. El corte que se sustituye ya consume la inclusión de corte: no se retira otro corte independiente.

Los borradores con elecciones explícitas válidas siguen siendo compatibles, y los recibos anteriores conservan su composición exacta. Los combos sin la marca de paquete mantienen las validaciones originales descritas más abajo. Mientras no se ejecute el nuevo SQL, el frontend conserva la selección anterior para evitar ofrecer un cobro que el servidor rechazaría.

`npm run test:combos` comprueba cobros reales con PostgreSQL local y navegador, seguridad de roles, precio cerrado, propinas, duplicados, mejoras, compatibilidad histórica, recarga y edición. La migración es transaccional, repetible y no concede acceso directo a las funciones internas. No se ha ejecutado en Supabase remoto ni desplegado el frontend desde este cambio.

Verificación de esta actualización: `npm test` (774 comprobaciones), `npm run test:ui` (412 comprobaciones) y compilación de producción correctos. Las 68 comprobaciones nuevas cubren los paquetes simples en PostgreSQL, lógica de caja y navegador; las capturas locales de revisión están en `.test-artifacts/simple-combos-desktop.png` y `.test-artifacts/simple-combos-mobile.png`.

El nuevo SQL es transaccional y se puede repetir. Su carga inicial configura Plus a **$5**, Premium a **$8** y VIP a **$15**, activa VIP y registra Agua mineral a **$0,50** si no existe. Los importes iniciales proceden del documento comercial; React consulta precios, composiciones, profesionales y comisiones de Supabase. Volver a ejecutar este archivo no sobrescribe cambios posteriores del catálogo.

Las migraciones anteriores deben ejecutarse antes de esta. No reinstalarlas por encima del nuevo contrato. Las catorce migraciones que faltaban localmente se recuperaron de Git sin cambios, según lo autorizado. No se modificó el Supabase remoto ni se publicó el sitio en esta intervención.

## Operación en mostrador

### Continuidad al volver a la ventana

Las actualizaciones por foco, visibilidad, conexión y temporizador se realizan en segundo plano. Una vez cargado el catálogo, no se sustituye por una pantalla de carga al actualizarlo y no se vuelven a asignar el método de pago ni el barbero. Las elecciones de los combos y los formularios abiertos permanecen montados.

Un fallo temporal al consultar permisos conserva la última vista autorizada y muestra un aviso. Una respuesta válida que revoca el acceso, un rechazo explícito de autorización o el cierre de sesión siguen retirando las vistas correspondientes. Cada RPC protegido conserva su validación en el servidor; el vencimiento conocido de módulos también se sigue aplicando.

La recuperación local guarda los cambios antes de pintar la pantalla, incluidos datos iniciales como barbero, canal, método, referencia o dinero recibido aunque todavía no haya artículos. Al recargar o salir y volver atrás se recupera la venta guardada localmente para ese usuario y pestaña. Los formularios o elecciones aún no agregados al carrito se conservan durante el refresco en segundo plano; deben confirmarse con **Guardar** o **Agregar** para formar parte de la venta recuperable. El control de otra pestaña y los identificadores de cobro se mantienen.

`npm run test:pos-focus` verifica estas situaciones con PostgreSQL local y navegador: foco, ocultar/mostrar, cortes de red, respuesta de permisos inválida, temporizador, recarga, navegación interna/externa y revocación real. Comprueba que no se cree ninguna venta por estas acciones. Esta corrección se publica con el frontend; no requiere SQL adicional.

Validación del 28/12/2026: 27 comprobaciones específicas de foco y recuperación; 391 de navegador entre panel, POS, operación avanzada, licencias, clientes y continuidad. Compilación de producción y TypeScript correctos. Se ajustó una fecha de la prueba semanal para que también sea válida cuando se ejecuta un lunes. La revisión detectó y corrigió además el área de clic de las opciones de combos, manteniendo su selección por ratón y teclado.

### Selección y cobro

- **Frecuentes** es la categoría inicial y la de una nueva venta. Presenta hasta cuatro servicios destacados con fotografías ilustrativas del catálogo local y ocho accesos compactos, ordenados con la frecuencia disponible. Las pestañas son Frecuentes, Combos NATGOLD, Servicios, Especiales y Bebidas y snacks. La búsqueda consulta todos los artículos activos.
- **Combos NATGOLD** mantiene Plus, Premium y VIP en su orden comercial. Las tarjetas muestran precio e inclusiones resumidas; las elecciones se despliegan al pulsar **Agregar** o abrir **Opciones del combo**. Deben completarse antes de incorporarlo al carrito. Un combo incompleto tras una mejora se abre automáticamente para completar sus elecciones.
- Cliente y barbero ocupan las filas numeradas 1 y 2; el catálogo comienza con **3 Servicios**. La búsqueda admite nombre o celular; **Venta ocasional** es una elección explícita y el alta de cliente conserva el carrito. Se muestran únicamente profesionales reales del catálogo, con sus fotos guardadas o iniciales. Activo/Seleccionado indican habilitación y selección, no ocupación en tiempo real.
- **Extras rápidos** utiliza artículos reales del catálogo. Las sugerencias muestran hasta cuatro complementos pertinentes, sin repetir categorías ni cobrar otra vez los componentes incluidos. Se mantienen la confirmación de mejoras y el descarte de sugerencias. Sin artículos seleccionados no se inventan recomendaciones.
- **Ventas recientes** muestra hora conocida, cliente, barberos, conceptos, método de pago y total reales. **Ver todas** lleva a Ventas para administración y a Mi actividad para recepción; conserva el alcance de los RPC existentes. Los cambios visuales de esta versión se activan publicando el frontend, sin una migración SQL adicional.
- El tipo de corte se elige dentro del combo: Classic Men, Fade, Taper, Mullet o Tijera. Cambiar la técnica o la bebida no cambia su tarifa. No se genera otro cobro ni otra comisión por cada componente incluido.
- Plus exige corte y bebida. Premium añade la elección de barba o cejas. VIP incluye los servicios de su ficha y requiere marcar limpieza facial y masaje de cinco minutos. Las tarjetas no dan por realizadas esas elecciones antes de que las confirme el operador.
- Las sugerencias calculan la diferencia con las tarifas actuales y las unidades ya incluidas. La mejora de un combo cerrado sustituye su línea y conserva cantidades, profesional y elecciones compatibles. Si faltan elecciones del destino, su tarjeta queda marcada para completarlas antes del cobro.
- Cuando una composición de destino excluye una elección anterior, se informa cuál se perdería y se pide confirmar el cambio. El VIP del documento no enumera la barba/cejas de Premium: no se concede esa inclusión automáticamente.
- Un artículo cubierto por el combo muestra un aviso al intentar agregarlo aparte. Solo una unidad adicional de pago explícita permite cobrarlo otra vez. El servidor aplica la misma regla.

Los servicios individuales conservan sus tarifas fijas, variables o desde un mínimo. Los combos comerciales tienen precio cerrado también para administración: su tarifa se cambia en Configuración, no editando el cobro ni aplicando una promoción de otro importe. Los precios particulares de un barbero no alteran ese paquete.

## Cobro y seguimiento

La guía **Artículos → Detalles → Cobro** permanece activa. Al pulsar **Cobrar y registrar / F9** con datos incompletos, la caja dirige al campo y muestra una explicación en dorado. Una venta incompleta no envía una solicitud de registro.

El resumen conserva cantidades, corte, complementos, bebida, inclusiones, subtotales, descuentos, propina y reparto. El efectivo exige importe recibido y calcula cambio; los accesos rápidos destacan una denominación suficiente. Tarjeta, transferencia y otro mantienen sus referencias. **Otro** sigue siendo un único método de registro; no se simula un pago mixto.

El cobro confirmado muestra su recibo dentro del resumen durante **3 segundos**, con una barra de cierre. Pasar el puntero o enfocar sus acciones pausa el tiempo. **Conservar recibo** lo mantiene abierto. **Último recibo** permite consultarlo después del cierre, imprimirlo o ver el detalle sin repetir la venta. El cierre automático solo se activa cuando está instalado el nuevo catálogo; las instalaciones anteriores mantienen su confirmación persistente.

El contador avanza mientras el panel está activo y visible; abrir el detalle pausa el cierre. La impresión contiene el tipo de corte y las inclusiones realmente guardadas. El recibo no constituye una factura fiscal. El componente «Agendamiento» del VIP es un detalle del paquete, no implementa una agenda de disponibilidad.

| Atajo | Acción |
| --- | --- |
| F1 | Nueva venta |
| F2 | Buscar o cambiar cliente |
| F3 | Seleccionar barbero |
| F4 | Buscar servicio o producto |
| F7 | Imprimir el recibo abierto |
| F8 | Guardar borrador |
| F9 | Revisar pendientes o registrar una venta válida |

## Integridad y configuración

`complete_sale` continúa siendo la única entrada pública de cobro. La orden, sus líneas, las elecciones, la propina y sus destinatarios se guardan en la misma transacción. Una validación fallida no deja una orden huérfana.

La migración añade `combo_tier` al catálogo, valida el precio cerrado y exige una selección de técnica válida. Las elecciones se guardan como `combo_details`, con el nombre del grupo y referencias de catálogo. Las confirmaciones históricas conservan su composición e importe originales; un reintento pendiente previo a la migración sigue resolviendo el registro existente.

El editor de composición conserva el control de concurrencia y no permite eliminar el grupo de corte de un paquete cerrado. Una técnica como Tijera puede tener inclusiones propias cuando se vende individualmente; elegirla dentro de Plus no expande esas inclusiones ni cambia la tarifa del paquete. Los demás componentes siguen usando referencias simples, sin combos anidados.

## Verificación

Pasaron 871 comprobaciones locales: 557 de SQL y modelos y 314 de navegador, además de TypeScript y la compilación de producción. La suite nueva de combos verifica 25 casos y la interfaz avanzada suma 93, con RPC de PostgreSQL real aislado.

Las pruebas cubren precio cerrado por rol, tarifa particular del barbero, selecciones obligatorias, elección del corte, componentes duplicados, extras explícitos, ausencia de órdenes huérfanas, recuperación histórica, edición de composición y repetición de la migración. Los recorridos de navegador comprueban tarjetas, mejoras sin duplicación, propinas, ayudas de cobro, cambio, cierre de tres segundos, recuperación e impresión del recibo y presentación móvil.

Ejecutar `npm test`, `npm run test:ui` y `npm run build`. Las pruebas usan PostgreSQL aislado y no se conectan al Supabase publicado. Las capturas del rediseño se generan en `.test-artifacts/pos-combos-desktop.png` y `.test-artifacts/pos-combos-mobile.png`.
