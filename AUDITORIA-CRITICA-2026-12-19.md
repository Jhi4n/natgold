# Auditoría crítica de NATGOLD — 19/12/2026

> Seguimiento de implementación: [Operación avanzada](MEJORAS-OPERACION-AVANZADA.md). Incluye la respuesta por hallazgo, el alcance acordado, las migraciones y las pruebas. El diagnóstico siguiente conserva la evidencia del estado previo; las mejoras están implementadas localmente y requieren instalación en Supabase y publicación del frontend.

## Dictamen

El proyecto tiene una base operativa de ventas y comisiones, pero todavía no constituye un control administrativo completo. La interfaz ha avanzado más rápido que la unificación de reglas de registro, la recuperación de trabajo y el cierre financiero.

Hay defectos confirmados que pueden asignar ingresos al empleado equivocado, perder el cliente seleccionado o permitir registros sin las condiciones del POS actual. También hay funciones expresamente pendientes: deben distinguirse de errores de implementación y de lo que quedó fuera del paquete contratado.

## Alcance y evidencia

Revisión local de frontend, acceso por roles, SQL, caja rápida, combos, clientes, ventas, comisiones, empleados, sitio público, despliegue y pruebas. No se consultó ni modificó la instancia Supabase publicada. Los hallazgos de backend describen el resultado de instalar las migraciones del repositorio en PostgreSQL aislado; no prueban cuál es el estado instalado en producción.

Pasaron 694 comprobaciones: panel SQL 298, importación 41, POS SQL 82, sugerencias 21, validación 31, interfaz general 109 e interfaz POS con PostgreSQL real 112. TypeScript pasó. Se añadió una prueba exploratoria local en `.test-artifacts/audit-pos.mjs`; no se alteró la aplicación.

Una hipótesis descartada: `record_mvp_sale` **no** está abierta a recepción con la secuencia completa de migraciones. La llamada fue rechazada por permisos. El defecto confirmado está en la ruta de registro de órdenes, descrita a continuación.

## Defectos de prioridad alta

### A01. Hay dos niveles de reglas para registrar la misma venta

**Confirmado mediante ejecución.** `record_pos_checkout` exige elecciones de combo, efectivo recibido y metadatos de caja. Sin embargo, `record_mvp_order` sigue siendo invocable por usuarios autenticados autorizados para el cobro y no exige esas condiciones nuevas.

Con una cuenta de recepción de pruebas se registró un Corte Premium de $8 por la ruta anterior. El resultado guardado fue: `amount=8`, `combo_details=null`, `cash_received=null`, `tip=null`, `pos_request=null`. El registro tuvo éxito sin elegir bebida ni complemento del combo. Se respetan los controles antiguos de precio y acceso; lo que falta es unificar las reglas nuevas de caja.

**Impacto:** la integridad de la operación depende de que se utilice la pantalla nueva. Una integración o cliente anterior puede producir registros incompletos y distorsionar el significado de las ventas actuales.

**Evidencia:** `panel-operaciones.sql:193`, `panel-operaciones.sql:515`, `panel-ventas.sql:156`, `panel-ventas.sql:273`, `panel-caja-rapida.sql:303`.

**Corrección:** definir una entrada pública de cobro y convertir los escritores de nivel inferior en funciones internas, o aplicar invariantes equivalentes en todas las entradas autorizadas. Preservar expresamente el tratamiento de datos históricos; no cerrar permisos sin revisar las dependencias existentes.

### A02. Cambiar el barbero superior reasigna todo el carrito

**Confirmado en código.** `selectBarber` reemplaza `barberId` en todas las líneas existentes mediante `rows.map`. No pide confirmación.

**Ejemplo:** registrar un corte de Darling y después pulsar Aaron para preparar el siguiente servicio también cambia el corte anterior a Aaron. Cambia quién figura como responsable y qué comisión se calcula.

**Evidencia:** `src/QuickSalePage.tsx:102` y los botones de selección en la misma pantalla.

**Corrección:** separar «barbero para próximos artículos» de «reasignar artículos existentes». La segunda acción debe ser explícita. La selección por línea que se añadió recientemente ya demuestra que es posible conservar las asignaciones de otros empleados.

### A03. F2 y «Cambiar cliente» eliminan el cliente antes de elegir otro

**Confirmado en código.** Ambos ejecutan `setClient(null)` y desmarcan Cliente de Oro inmediatamente.

**Impacto:** abrir la búsqueda y cancelarla deja la venta como ocasional. El cobro puede terminar sin asociarse al cliente original, afectando historial y fidelidad.

**Evidencia:** `src/QuickSalePage.tsx:167` y el botón «Cambiar cliente».

**Corrección:** mantener el cliente actual mientras se busca. Sustituirlo al confirmar otro; dejar «Venta ocasional» como acción separada y explícita.

### A04. El carrito en preparación no tiene recuperación automática

**Confirmado en código.** Las líneas y el cliente viven en estado React. Los borradores requieren guardado manual. `sessionStorage` conserva una solicitud de cobro pendiente, no todo carrito en preparación. `beforeunload` avisa, pero no guarda.

**Impacto:** cierre forzado, fallo del navegador o pérdida de energía pueden borrar trabajo. Si se cierra la sesión del navegador tras un cobro sin respuesta, también puede perderse el identificador pendiente que permitía resolver esa incertidumbre.

**Evidencia:** `src/QuickSalePage.tsx:38`, `src/QuickSalePage.tsx:42`, `src/QuickSalePage.tsx:88`, `src/QuickSalePage.tsx:134`, `src/QuickSalePage.tsx:154`.

**Corrección:** autoguardado con revisión y recuperación por usuario; tratamiento duradero y separado de solicitudes de cobro inciertas. Nunca generar otra venta automáticamente para resolver una respuesta perdida.

### A05. Las propinas se cobran, pero no se liquidan por empleado

**Incompleto en el modelo actual.** La propina está en la cabecera de la orden. La liquidación paga `commission_amount` de las líneas. No existe distribución de propinas entre los profesionales de una orden ni registro de su entrega en ese flujo.

**Impacto:** el total cobrado al cliente incluye dinero cuyo destino al empleado no queda conciliado. Con varios barberos en una venta, la asignación ni siquiera es inequívoca.

**Evidencia:** `panel-ventas.sql:25`, `panel-operaciones.sql:353`, `panel-operaciones.sql:383`, `src/CommercialLedger.tsx:321`.

**Corrección:** acordar la política de propinas, asignarlas a empleados y registrar entrega, pendientes y ajustes sin mezclarlas con la comisión.

### A06. Una comisión pagada de una venta anulada queda sin un ciclo de ajuste

**Incompleto y reconocido por el sistema.** Se conserva la liquidación y se expone `voided_paid`; no hay un flujo equivalente de devolución, compensación o ajuste vinculado a ese pago.

**Impacto:** puede verse cuánto se pagó por ventas anuladas, pero no cerrar administrativamente ese saldo desde el sistema. Eso no significa que deba descontarse automáticamente al empleado: falta una decisión y una operación auditada.

**Evidencia:** `panel-operaciones.sql:417`, `src/CommercialLedger.tsx:354` y la lista de liquidaciones sin acciones de ajuste.

**Corrección:** movimientos de ajuste vinculados al pago original, con motivo, autorización y saldo resultante. Conservar la historia, sin borrar el pago.

### A07. Las migraciones siguen dependiendo de sustituir texto de funciones

**Confirmado.** Caja rápida ahora verifica mejor los fragmentos que adapta, pero `panel-ventas.sql`, `panel-administracion.sql` y otras migraciones siguen usando `pg_get_functiondef` y `replace` para cambiar lógica de negocio. Algunas sustituciones no comprueban que hayan encontrado el bloque esperado.

**Impacto:** dos instalaciones pueden terminar con comportamientos diferentes aunque el operador haya ejecutado los archivos. El fallo de instalación que ya ocurrió es un síntoma de este enfoque.

**Evidencia:** `panel-ventas.sql:79`, `panel-ventas.sql:85`, `panel-administracion.sql:58`, `panel-caja-rapida.sql:197`.

**Corrección:** migraciones versionadas, definiciones completas y comprobaciones posteriores de permisos e invariantes. Tener una prueba de actualización desde la versión realmente instalada, además de instalación limpia.

## Defectos y limitaciones de prioridad media

### M01. El catálogo público y el operativo son fuentes distintas

La web toma servicios de un arreglo estático de seis conceptos y el equipo público de `barbers`, inicialmente vacío. La caja administra su catálogo y barberos en Supabase. Cambiar el POS no publica esos cambios en el sitio.

**Impacto:** pueden faltar servicios del PDF y profesionales activos en la web. El equipo debe mantener dos catálogos sin un flujo explícito de publicación.

**Evidencia:** `src/data.ts:31`, `src/data.ts:34`, `src/BusinessPages.tsx:3`, `src/BusinessPages.tsx:48`.

**Corrección:** fuente común o proyección pública administrable que permita decidir qué se publica. No exponer datos privados de empleados al reutilizar las fichas.

### M02. El catálogo de combos no se administra completo desde la interfaz

Los precios y notas se editan, pero la composición inicial está en SQL. VIP sigue pendiente y las duraciones nuevas son valores administrativos de partida.

Además, el enlace al SKU de cejas se resuelve durante la migración. Si no existe entonces y se crea después, volver a ejecutar el archivo no corrige una definición de combo ya guardada, porque la actualización exige `combo_definition is null`.

**Impacto:** hay cambios comerciales que todavía requieren intervención técnica; componentes sin SKU no permiten comprobar equivalencias de cobro con la misma precisión.

**Evidencia:** `panel-caja-rapida.sql:115`, `panel-caja-rapida.sql:127`, `CAJA-RAPIDA.md:21`, sección de combos del mismo documento.

**Corrección:** editor de composición, validación de referencias y revisión explícita de vínculos pendientes. Mantener separados conceptos distintos como cejas y depilación; no fusionarlos solo por el nombre.

### M03. Otras sesiones no actualizan automáticamente lo que se está mirando

Inicio, caja e historiales consultan al cambiar filtros, revisión local o pulsar actualizar. No tienen una suscripción común ni una reconciliación al volver a la pestaña.

**Impacto:** otro empleado puede cobrar o anular y una pantalla abierta seguir mostrando cifras anteriores. El servidor vuelve a validar al escribir, pero la interfaz puede orientar decisiones con datos viejos.

**Evidencia:** `src/DailyOperation.tsx:24`, `src/QuickSalePage.tsx:70`, `src/QuickSalePage.tsx:76`.

**Corrección:** actualización al recuperar foco y tras cambios relevantes, con indicador de última actualización. Mantener un tratamiento separado del carrito que el operador está editando.

### M04. Listas limitadas sin recuperación completa desde la pantalla

Los borradores devuelven como máximo 50. La pantalla utiliza esa lista para sus contadores y no ofrece paginación. El libro de comisiones devuelve hasta 1000 líneas, aunque los totales se calculan sobre todas.

**Impacto:** borradores antiguos pueden dejar de ser recuperables desde el listado. En períodos con muchas operaciones, pueden existir pendientes incluidos en el total que no estén en las líneas seleccionables para liquidar.

**Evidencia:** `panel-caja-rapida.sql:262`, `src/QuickSalePage.tsx:78`, `panel-operaciones.sql:412`, `src/CommercialLedger.tsx:340`.

**Corrección:** paginación y totales explícitos; filtros de pendientes y búsqueda por identificador. No hacer pasar una lista limitada por una lista completa.

### M05. Las liquidaciones son un registro manual básico

El flujo paga comisiones completas seleccionadas y conserva importe, fecha, usuario y nota. No modela medio de pago, referencia bancaria, anticipo, pago parcial o comprobante de entrega.

**Impacto:** sirve para marcar comisiones como liquidadas, pero no cubre por sí solo la administración completa de pagos a empleados.

**Evidencia:** `panel-operaciones.sql:44`, `panel-operaciones.sql:353`, `src/CommercialLedger.tsx:321`.

**Corrección:** definir el alcance contratado y añadir movimientos de pago y aplicaciones contra saldos, con trazabilidad.

### M06. Falta una operación de consolidación de clientes

Se admiten fichas solo con nombre; el control de celular único no resuelve homónimos, duplicados sin teléfono ni los casos históricos de teléfonos compartidos. No hay un flujo de fusión con traslado auditado de visitas y ventas.

**Impacto:** un mismo cliente puede terminar con historias separadas. No se debe resolver eliminando fichas ni asignando teléfonos compartidos a personas equivocadas.

**Evidencia:** `src/ServiceDesk.tsx:84`, `src/ServiceDesk.tsx:99`, `mvp.sql` y el tratamiento explícito de teléfonos compartidos del importador histórico.

**Corrección:** búsqueda antes del alta y consolidación supervisada que preserve ventas, consentimiento y trazabilidad.

### M07. La cobertura de pruebas no equivale a cubrir todos los caminos de negocio

Las 694 comprobaciones pasan, pero la prueba adicional de A01 también consiguió registrar la orden incompleta. La suite verifica muchos flujos esperados, pero no exige todavía que todas las rutas autorizadas compartan las reglas del nuevo POS.

**Corrección:** pruebas de invariantes por cada entrada pública de escritura; escenarios de múltiples empleados, recuperación de carrito, ajustes de pagos y sincronización entre sesiones. Mantener las pruebas visuales, sin utilizarlas como certificación de cierre administrativo.

## Funciones ausentes o fuera del alcance actual

Estas son brechas de producto; no todas son incumplimientos del paquete contratado:

1. **Arqueo y cierre de caja:** falta apertura, fondo inicial, entradas/salidas, conteo físico y diferencias. `cash_management` figura como etapa futura en `src/panelAccess.ts:10`.
2. **Utilidad neta:** no se registran todos los costos, insumos y gastos. Inicio dice correctamente «Restante antes de otros gastos»; ese valor no es utilidad final (`src/DailyOperation.tsx:47`).
3. **Inventario:** vender bebidas o snacks no equivale a controlar existencias, compras, mermas y mínimos.
4. **Conciliación de tarjeta/transferencia:** la selección registra el método y una referencia; no acredita por sí misma un ingreso bancario verificado.
5. **Agenda real:** el sitio conduce consultas a WhatsApp; no hay agenda de disponibilidad y reservas implementada en este flujo (`src/BusinessPages.tsx:14`).
6. **Ticket imprimible:** el recibo visual existe, pero la referencia de diseño con «Imprimir ticket / F7» no tiene una función equivalente implementada en `src/QuickSaleReceipt.tsx`. No confundir el aviso de éxito con un documento generado.
7. **Devoluciones parciales y correcciones posteriores:** anular una venta completa no cubre devolver una parte, cambiar el método con auditoría ni corregir un registro pasado conservando su fecha de operación.

Las vistas semanales/mensuales bloqueadas para el paquete diario **no se cuentan como defecto**: ese bloqueo responde a una decisión expresa. Los precios variables tampoco son un defecto por sí mismos; fueron solicitados. Sí hace falta conservar reglas y trazabilidad para aplicarlos.

## Orden de intervención

1. **Integridad del registro:** resolver A01 y probar todas las entradas autorizadas.
2. **Exactitud en mostrador:** resolver reasignación de barberos, cambio de cliente y recuperación del carrito.
3. **Cierre de dinero del equipo:** definir propinas y ajustes de comisiones ya pagadas; completar el registro de liquidaciones según el alcance acordado.
4. **Instalación y consistencia:** versionar migraciones, unificar publicación de catálogo, resolver referencias de combos y actualizar entre sesiones.
5. **Ampliación comercial:** priorizar arqueo, inventario, agenda y documentos solo después de acordar cuáles pertenecen al paquete.

No recomiendo rehacerlo todo. Recomiendo detener la ampliación visual hasta cerrar los primeros cuatro grupos y convertir cada defecto confirmado en una prueba de regresión.
