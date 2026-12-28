# Caja rápida de NATGOLD

La pantalla `/?panel=1#registrar` reemplaza el formulario anterior por un catálogo con búsqueda y categorías, selección de cliente y barbero, carrito y cobro visibles en una sola página. El enlace existente se conserva y el menú ahora dice **Caja rápida**.

## Activación

La versión actual incorpora el [rediseño con prioridad en combos](REDISENO-POS-COMBOS.md). Tras instalar la operación avanzada, ejecutar [panel-pos-combos.sql](panel-pos-combos.sql) y publicar el frontend. Este paso configura los nuevos paquetes cerrados y el tipo de corte incluido.

Para la actualización actual de ventas, clientes y pagos, continuar después de esta migración base con las tres migraciones indicadas en [Operación avanzada](MEJORAS-OPERACION-AVANZADA.md). Ese documento describe el contrato de cobro vigente y su instalación; las instrucciones siguientes describen la base de Caja rápida.

1. Con la administración operativa y `panel-ventas.sql` instalados, ejecutar **[panel-caja-rapida.sql](panel-caja-rapida.sql)** en Supabase SQL Editor. Si se van a cargar las filas del Excel, ejecutar antes su importador.
2. Publicar el frontend actualizado. En desarrollo local, configurar `.env.local` según `.env.example` e iniciar Vite; en el sitio publicado se necesita desplegar esta versión además de ejecutar el SQL.
3. Abrir **Caja rápida**. Si falta la migración, se muestra el catálogo disponible junto a la indicación de activación, y el nuevo cobro queda deshabilitado.

El archivo es transaccional y se puede volver a ejecutar. Añade metadatos al catálogo, detalles a las líneas y datos de cobro a las órdenes. No borra ni renumera servicios, clientes, barberos, ventas ni pagos anteriores. Una coincidencia ambigua del catálogo aborta la sincronización y solicita revisar sus identidades.

Si una copia anterior mostró «No se pudo actualizar la validación de caja», volver a copiar y ejecutar el archivo completo actualizado. La adaptación ahora tolera espacios, tabulaciones, mayúsculas y saltos de línea distintos en las funciones existentes. Cada validación se adapta por separado, también en actualizaciones parciales. Si encuentra lógica distinta, detiene la transacción e identifica la función y el bloque, junto con una consulta `pg_get_functiondef` para revisar la definición real. El fallo anterior no confirmó los cambios de esa ejecución.

## Catálogo y tarifas

Los servicios del PDF se incorporan como referencias de precio y cobros variables. Los servicios ya configurados conservan sus precios, comisiones, actividad y duración. Las bebidas y snacks nuevos toman los precios publicados en el PDF y comienzan sin comisión por producto: el PDF no proporciona esos porcentajes. Sus tarifas y comisiones se configuran desde **Configuración → Catálogo y pagos**.

Las coincidencias por nombre normalizan mayúsculas, acentos y signos como «+». Fade y Taper conservan sus identidades existentes. El corte genérico no se fusiona automáticamente con Classic Men y las cejas históricas no se convierten en depilación de cejas. Una venta histórica de producto sin identificar no se renombra a Monster.

La instalación base dejó VIP inactivo por las diferencias del PDF. El rediseño comercial posterior lo activa a $15, configura Plus a $5 y Premium a $8 como paquetes cerrados y registra Agua mineral a $0,50, según el documento nuevo. Las tarifas individuales continúan siendo configurables y las duraciones iniciales deben ajustarse: el PDF no las publica.

El administrador puede editar categoría, tipo de precio, referencia, mínimo, destacado, nota, actividad, duración y porcentaje de producto. Los modos son **fijo**, **variable al cobrar** y **desde un mínimo**. Recepción puede indicar precios variables de artículos configurados con ese modo, respetando mínimos; mantiene la tarifa o promoción autorizada en los artículos fijos. Un artículo gratuito requiere administrador. Estos límites se verifican también en Supabase.

Los accesos frecuentes usan las ventas del día y los destacados del catálogo cuando falta historial. La búsqueda ignora tildes y mayúsculas y atraviesa las categorías. No se muestran conteos de popularidad inventados.

## Venta y cobro

La **Guía de venta** acompaña cada operación con tres pasos: **Artículos → Detalles → Cobro**. Se actualiza con las mismas validaciones del resumen y muestra el siguiente dato por completar: profesional, precio, elecciones del combo, reparto de propina o forma de pago y efectivo. Su botón enfoca el campo o abre la configuración correspondiente; en celular también abre el resumen cuando hace falta. El cliente sigue siendo opcional. Al quedar lista, la guía lleva al botón de cobro sin registrar automáticamente la venta. Solo marca la operación como completada al recibir la confirmación; una respuesta incierta pide consultar el resultado. Cancelar o iniciar otra venta reinicia el seguimiento.

El botón **Cancelar**, junto a **Cobrar y registrar**, pregunta si se desea cancelar la venta. Al confirmar limpia artículos, cliente, selección de barbero, propinas y reparto, efectivo recibido, referencia y observación, dejando la caja lista para empezar de nuevo. Funciona también cuando ya no quedan artículos. Un borrador guardado sigue disponible; un cobro pendiente de confirmación debe resolverse antes de reiniciar el carrito.

- Se puede empezar por el cliente, el artículo o el barbero. El cliente es opcional y el nuevo cliente se crea en una ventana compacta conservando el carrito. El consentimiento comercial sigue sin seleccionarse automáticamente.
- Un servicio o producto fijo se agrega con un clic. Los importes variables y las elecciones de combos se completan en una ventana compacta.
- El carrito permite cantidades, eliminación, observaciones y edición de importe según permisos. Cada venta admite hasta 20 unidades, reutilizando el límite de la transacción existente.
- Un producto sin comisión puede venderse sin barbero. Si tiene comisión configurada, se requiere vendedor/barbero; los servicios siempre requieren profesional.
- Servicios, productos, descuentos y propinas permanecen separados. Las comisiones informativas se muestran solo al administrador y no se descuentan del cobro al cliente.
- Efectivo exige recibido suficiente y calcula cambio. Transferencia/tarjeta permiten referencia opcional y no simulan confirmación bancaria.
- El registro usa una sola transacción sobre las órdenes y líneas existentes. Una falla revierte la operación completa.

Después de confirmar el cobro, el panel derecho muestra un recibo con el total pagado (incluida la propina), forma de pago y, en efectivo, recibido y **cambio a entregar** destacado. Con el catálogo nuevo se cierra tras tres segundos visibles, pausables al interactuar; **Conservar recibo** lo mantiene abierto y **Último recibo** permite recuperarlo. **Ver detalle** abre la venta registrada. El historial reciente se actualiza y mantiene los cobros anteriores.

La confirmación permanece dentro de **Resumen de venta**, con una animación breve del aro, el check y destellos. Aparece al recibir la confirmación de Supabase y no se repite al refrescar el catálogo. El identificador mostrado pertenece a la venta registrada; no es un número de comprobante inventado. Si el navegador solicita reducir movimiento, el check aparece completo sin animación.

Antes de cobrar, el resumen identifica cada dato pendiente y el artículo afectado: barbero, precio, cantidad, opciones del combo, extras incluidos, forma de pago, propina o efectivo insuficiente. El barbero que falta puede elegirse en la propia línea, conservando los profesionales de los demás artículos. Los avisos incluyen accesos para corregir el dato; F9 dirige al resumen cuando faltan datos. Una venta válida indica **Todo listo para cobrar**. Los errores conocidos de Supabase se traducen a su causa concreta, y se puede actualizar el catálogo sin perder el carrito. Se mantienen las validaciones y permisos del servidor.

En celular se muestra el recibo al confirmar y el acceso inferior cambia a **Ver recibo de la venta** con el importe cobrado. Los cobros recuperados tras perder su confirmación muestran el mismo recibo. El detalle conserva las elecciones incluidas, notas, referencia y efectivo recibido. Las anulaciones siguen usando los permisos y motivos existentes. Este ajuste no requiere una migración SQL adicional.

Si se anula esa venta desde **Ver detalle**, el recibo cambia a **Venta anulada** y deja de indicar cambio a entregar; conserva el importe original para su consulta.

## Combos y extras

Plus permite seleccionar agua/café/té. Premium añade lavado, hidratación y la elección de barba o cejas. Sus opciones se guardan como **detalles incluidos**, sin crear líneas de venta ni comisiones adicionales.

Al agregar un artículo ya incluido, la caja lo advierte y permite solicitar explícitamente una **unidad adicional de pago**. Supabase rechaza el cobro duplicado cuando no se marcó esa intención.

La franja de sugerencias muestra hasta dos complementos o mejoras según el carrito y su precio de referencia o tarifa del profesional. Un corte sencillo o Plus puede mejorar a Premium; no se ofrece sustituir silenciosamente una promoción ni un corte con un importe superior. Lavados, cejas y bebidas incluidos se excluyen de los extras sugeridos. Una bebida puede sugerir un snack y un snack una bebida. La franja se puede ocultar y se renueva cuando cambia el carrito.

La mejora abre una confirmación con el nuevo subtotal. Conserva las elecciones compatibles del combo anterior o propone como bebida incluida una que ya está en el carrito. Al confirmar sustituye el corte y absorbe las unidades que pasan a estar incluidas, ajustando el importe a su cantidad. Conserva extras marcados expresamente como adicionales, unidades que excedan lo incluido y servicios de otro profesional. Las coincidencias restantes siguen requiriendo revisión como adicionales de pago. El cálculo previo no registra ingresos: solo el cobro confirmado crea la venta y la comisión.

Los componentes de los combos iniciales se definen en la migración. Con `panel-operacion-avanzada.sql`, su composición se administra desde **Configuración → Catálogo y pagos → Composición**, incluidos componentes, grupos y opciones. Se validan los vínculos y los cambios concurrentes; las ventas anteriores conservan sus detalles originales.

## Borradores y confirmaciones

**Guardar borrador** y **Dejar pendiente** persisten la venta en Supabase, exclusivamente para su usuario. Se pueden recuperar desde los botones superiores. Crear otra venta o recuperar una distinta pide conservar o descartar el carrito abierto. Los borradores no afectan ventas, atenciones ni comisiones.

La revisión del borrador evita sobrescribir cambios de otra sesión. Al cobrarlo se elimina dentro de la misma transacción; no puede cobrarse dos veces desde dos ventanas. Los reintentos del guardado también conservan identidad y revisión.

El carrito y la solicitud pendiente se conservan automáticamente en el almacenamiento local, por usuario y venta; pueden recuperarse después de recargar o perder la sesión del navegador. Los borradores de Supabase permiten recuperar una venta guardada en otro dispositivo. Si otra pestaña toma la misma venta, la anterior queda bloqueada para evitar sobrescribirla.

Si se pierde la respuesta de un cobro, el carrito queda temporalmente bloqueado y el reintento conserva el mismo identificador y datos. **Consultar confirmación** busca el registro sin crear otra venta. Con la actualización avanzada, **Resolver intento no confirmado** devuelve la venta existente o cancela de forma persistente el identificador ausente para revisar el carrito. Los errores definidos por el servidor en el primer intento permiten corregirlo; tras una respuesta incierta se conserva la solicitud hasta resolver su estado.

## Atajos y adaptación

F1 inicia otra venta con confirmación si hay cambios; F2 busca cliente conservando la selección actual, F3 enfoca barbero, F4 busca artículo, F7 imprime el recibo abierto, F8 guarda borrador y F9 dirige al dato pendiente o registra cuando los datos son válidos. Escape cierra ventanas. Los atajos solo actúan mientras Caja rápida está activa.

En escritorio se mantienen catálogo y carrito en columnas, con navegación lateral estrecha, cliente y barbero en barras compactas y doce accesos frecuentes. A 1366 px el catálogo muestra cuatro columnas de tarjetas. Las categorías y la búsqueda permiten recorrer el catálogo completo con desplazamiento dentro de la lista. En celular se muestran dos columnas de artículos y un botón inferior con el total que abre el cobro. Se conserva la navegación web y sus permisos. Este ajuste visual utiliza la migración de Caja rápida existente y se activa al actualizar el frontend.

## Archivos y comprobaciones

- `src/QuickSalePage.tsx`, `QuickSaleCart.tsx`, `QuickSaleReceipt.tsx`, `QuickSaleDialogs.tsx` y `quick-sale.css`: flujo y presentación.
- `src/quickSaleApi.ts` y `quickSaleModel.ts`: acceso a datos, categorías y cálculos monetarios en centavos.
- `src/ServiceDesk.tsx`: controles de cliente reutilizados; `ContentPanel.tsx`: navegación; `AdminSettings.tsx` y `commerce.ts`: configuración; `SaleDetailDrawer.tsx`: detalles del cobro.
- `panel-caja-rapida.sql`: catálogo, validaciones, registro transaccional y borradores privados.
- `scripts/test-pos.mjs`: PostgreSQL aislado, permisos, catálogo sin duplicados, precios, combos, pagos, borradores y reintentos.
- `src/quickSaleSuggestions.ts` y `scripts/test-pos-suggestions.mjs`: recomendaciones según el carrito, precios de referencia, cantidades incluidas y conservación de extras pagados.
- `src/quickSaleValidation.ts` y `scripts/test-pos-validation.mjs`: motivos específicos del bloqueo de cobro y traducción de errores del servidor.
- `scripts/test-pos-ui.mjs`: navegador conectado a RPC reales de PostgreSQL de prueba mediante un adaptador HTTP local. Cubre los casos A–F del documento, pérdida de confirmación, recarga y consulta del registro.

`npm test`, `npm run test:ui` y `npm run build` comprueban el panel. Las capturas de verificación se guardan en `.test-artifacts/quick-sale-desktop.png` y `quick-sale-mobile.png`, con datos de prueba aislados.

Quedan fuera de esta etapa la conciliación bancaria automática, facturación/impresión fiscal y control de existencias. No se añaden botones de esas integraciones. Inicio y Ventas conservan sus reglas del paquete diario.

## Identificación y asignación en caja

Cliente y Barbero ocupan ahora dos filas consecutivas dentro de un mismo bloque, con el buscador y las acciones de identificación en la primera y tarjetas de profesionales en la segunda. La foto usa el perfil existente, con iniciales como alternativa; el dorado y el check indican selección, no disponibilidad operativa. El contacto autorizado permanece plegado y la guía de venta se conserva debajo. En pantallas estrechas, las acciones y tarjetas se reorganizan sin eliminar funciones. No cambia la lógica de asignación por artículo ni se requieren migraciones.
