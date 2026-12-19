# Administración operativa de NATGOLD

El sistema actual usa el **rol Administrador (`admin`)** para el cliente y **Superadministrador (`superadmin`)** para el desarrollador. El panel básico se retira de la navegación. Se reutilizan ventas, clientes, barberos, porcentajes de comisión, liquidaciones y configuración del proyecto existente.

## Activar esta etapa

1. Aplica las migraciones históricas en el orden del README. Las últimas son `panel-basico.sql`, `panel-oro-canales.sql`, `panel-equipo.sql`, **[panel-administracion.sql](panel-administracion.sql)**, **[panel-ventas.sql](panel-ventas.sql)** y **[panel-caja-rapida.sql](panel-caja-rapida.sql)**. Si Ventas ya está instalado, ejecuta únicamente `panel-caja-rapida.sql` en Supabase SQL Editor y publica el frontend actualizado. La importación histórica, si se necesita, se realiza antes de Caja rápida.
2. La migración convierte las cuentas de esta barbería que tenían el rol `owner` en `admin`, conservando sus contraseñas e historial. Las cuentas de `campaign_owners` continúan como superadministradores. Recepción y barberos mantienen sus roles.
3. Comprueba los servicios y precios en **Configuración → Catálogo y pagos**, y los barberos activos y porcentajes en **Equipo → Barberos y comisiones**.
4. Publica el frontend actualizado. Para crear nuevas cuentas de empleados, conserva desplegada la función `provision-employee` y la configuración de recuperación de Supabase Auth descrita en el README.
5. Comprueba una atención y un pago al empleado con las cuentas reales del local. Esta migración no ejecuta transferencias ni pagos bancarios.

Las migraciones pueden volver a aplicarse respetando ese orden. No se eliminan tablas ni registros comerciales. Las funciones del esquema básico siguen existiendo para consultar datos anteriores y para soporte, pero el formulario antiguo no aparece en el panel y su API de creación queda reservada al desarrollador.

## Menú del administrador

- **Inicio:** resumen de una fecha, disponible exclusivamente para administrador y superadministrador, tanto en interfaz como en API.
- **Caja rápida:** catálogo por categorías, cliente opcional, carrito de servicios/productos, combos, profesional, precios variables, pago, cambio, propina y canal de llegada. Conserva precios y comisiones aplicados al registrar cada concepto. Véase [CAJA-RAPIDA.md](CAJA-RAPIDA.md).
- **Clientes:** fichas e historial de atención.
- **Ventas:** análisis diario, filtros compartidos, registro, exportación y anulación con motivo. Semana y Mes quedan bloqueados en el paquete del administrador.
- **Equipo:** personal y accesos, más fichas de barberos, precios y porcentajes de comisión.
- **Comisiones y pagos:** comisiones generadas, pagadas y pendientes; selección y registro de entregas reales al equipo.
- **Configuración:** negocio, catálogo y pagos, y Cliente de Oro. La habilitación de módulos y los ajustes de fidelización avanzada quedan en el acceso del desarrollador.

El superadministrador conserva las herramientas avanzadas del proyecto. El cliente administrador no ve las páginas de estadísticas extensas, promociones ni actividad personal en su menú. El Inicio es el mismo resumen operativo para administrador y desarrollador.

Recepción registra servicios con barbero, consulta clientes y participaciones, y revisa sus propios cobros; no puede consultar el resumen diario general. El barbero consulta exclusivamente su actividad, comisiones y liquidaciones.

## Cifras del Inicio

| Indicador | Cálculo y alcance |
| --- | --- |
| Ingresos cobrados | Importes de servicios y productos válidos registrados en la fecha elegida. Excluye propinas y ventas anuladas. |
| Comisiones del día | Suma de las comisiones guardadas al registrar esos servicios. |
| Restante antes de otros gastos | Ingresos menos comisiones generadas. Todavía debe cubrir alquiler, insumos, impuestos y demás gastos. |
| Servicios realizados | Cantidad de líneas de servicio. Una atención con dos servicios cuenta como una atención y dos servicios. |
| Pagado al equipo | Entregas o liquidaciones registradas en la fecha seleccionada. Pueden corresponder a servicios de otras fechas. |
| Pendiente de pagar | Total actual de comisiones válidas sin liquidación, de todas las fechas. Es un saldo actual incluso al consultar un día anterior. |

También se muestran rendimiento por barbero, últimos cinco cobros y distribución de importes por medio de pago en tablas, sin gráficos. Las fechas se calculan en hora de Guayaquil.

Las comisiones se calculan automáticamente al cobrar. La entrega al empleado se registra cuando ocurre: seleccionar y registrar un pago en **Comisiones y pagos** lo descuenta de pendientes, sin volver a restarlo del indicador de restante. Si se anula una venta cuyo pago de comisión ya fue entregado, se conserva ese pago en el historial.

Las visitas antiguas sin barbero siguen formando parte de sus ingresos históricos y se identifican como sin asignar; no se inventan porcentajes ni comisiones retroactivas.

## Cliente de Oro

Continúa disponible en recepción y en **Configuración → Cliente de Oro** para el administrador. Se admite cualquier canal de llegada sin alterar la atribución de la venta. Requiere cliente identificado, servicio pagado, campaña publicada y abierta, visita dentro de su vigencia y una participación por cliente. El historial puede confirmar una atención usando su ID de venta, incluso cuando tiene varias líneas. Una línea gratuita no se usa para validar una participación pagada.

## Ventas diarias y alcance del paquete

`panel-ventas.sql` incorpora indicadores de ventas, saldo antes de otros gastos, atenciones, ticket promedio, comisiones y propinas. Incluye evolución por hora, servicios por cantidad/ingresos, rendimiento por barbero, métodos de pago, desglose financiero y resumen para el cierre. El Inicio sigue siendo el resumen operativo sin gráficos.

El administrador consulta **Hoy**, **Ayer** o cualquier fecha individual anterior. **Semana** y **Mes** muestran candado, con una sugerencia discreta sobre análisis histórico para futuros estudios de mercado. El servidor rechaza rangos de varios días en los endpoints de Ventas y en el rendimiento comercial de barberos; cambiar el HTML o llamar la API directamente no amplía el paquete. Equipo mantiene sus consultas de rendimiento por día. Los períodos para liquidar comisiones y el historial individual del cliente mantienen su alcance operativo existente. El superadministrador conserva el análisis extendido para soporte. Su ajuste **Configuración → Módulos → Ventas: análisis semanal y mensual** permite habilitarlo al ampliar el paquete; empieza desactivado para el administrador y una reaplicación no lo restablece.

Los filtros de barbero, concepto, pago y búsqueda seleccionan **ventas completas** que contienen las coincidencias. Una venta con corte y cejas sigue siendo una atención, con dos servicios. Los gráficos, indicadores, tabla paginada y CSV comparten esa selección. Las anuladas se conservan en el registro y exportación, con estado y motivo, y se excluyen de los cálculos. El detalle lateral permite consultar conceptos, descuentos, comisiones aplicadas y anular según permisos.

Configura productos en **Configuración → Catálogo y pagos** seleccionando el tipo **Producto**, su precio y comisión porcentual. Se agregan al registro igual que los servicios; cada línea representa una unidad. Sus comisiones se incluyen en las liquidaciones existentes y conservan el porcentaje original aunque luego cambie el catálogo. Los servicios siguen usando el porcentaje del barbero. Recepción registra propinas y productos sin ver comisiones.

Las propinas se registran por venta y por separado del ingreso comercial; no generan comisión. Los registros históricos anteriores muestran **Sin registrar** cuando no tienen información de propina. El resumen de caja distingue ventas y propinas conocidas por método y no simula una conciliación con dinero recibido. Las comparaciones sin datos suficientes muestran **Sin datos comparables**; si faltan comisiones históricas, se indica que el saldo solo descuenta las conocidas.

No se incorporan datos de demostración al negocio. Las cifras contables se comprueban con ventas individuales en una base de pruebas aislada.

Para cargar las **15 filas reales del Excel del 10 de diciembre de 2026**, ejecuta completo [importar-ventas-2026-12-10.sql](importar-ventas-2026-12-10.sql) en SQL Editor después de `panel-ventas.sql`. La carga es transaccional, conserva los importes y comisiones originales y sus IDs impiden duplicados al repetir el archivo. No modifica tarifas actuales, consentimiento de contacto, entregas de comisiones ni participaciones de Cliente de Oro. Reutiliza fichas que coinciden por teléfono y nombre; nunca fusiona personas con nombres distintos por compartir celular. Si detecta una atención previa de ese cliente y barbero en la fecha, aborta para revisar una posible carga por otro medio.

Los resultados son **$120 en ventas** ($115 cortes, $2 cejas, $3 productos), **$58,80 comisiones**, **$61,20 saldo**, **15 atenciones** y **$1 en propinas registradas**. Hay cinco filas sin información de propina: permanecen como nulas. La venta de $3 no tiene descripción y se identifica como **Producto sin especificar (Excel)**; ese producto nuevo permanece inactivo hasta identificarlo.

**Los precios todavía son variables.** Corte Plus, Corte Premium y Cejas se registran en el catálogo y los servicios nuevos quedan activos sin precio base. El importe se indica en **Caja rápida → elegir artículo → Precio aplicado (USD)**; cada venta conserva el valor y la comisión realmente aplicados. El importador también activa los servicios sin precio de una carga anterior, sin duplicar clientes ni atenciones. Las tarifas y precios personalizados que ya existan se conservan. Con la migración de Caja rápida, recepción puede indicar importes de artículos configurados como variables o «desde»; los artículos fijos siguen usando tarifa/promoción autorizada. El resultado del importador incluye `catalogo_servicios` para revisar el estado de cada concepto.

Las comisiones importadas quedan pendientes de liquidar. El Excel no acredita una entrega al empleado, por lo que el script no las marca pagadas.

César y Johan comparten `0967645898`. Sus fichas permanecen separadas y el contacto original se conserva en el origen privado de cada venta. El celular en sus fichas nuevas queda pendiente de confirmar porque el sistema exige teléfonos únicos. Si ya existe una ficha con ese número y nombre, se reutiliza sin cambiarla. Otros conflictos de teléfono también se indican en `contactos_por_revisar`, sin sobrescribir a su titular actual.

El Excel solo contiene la fecha. `time_recorded=false` distingue el ancla técnica de fecha de un horario conocido; las pantallas y el CSV muestran **Sin hora registrada** y el gráfico horario excluye esos registros, conservándolos en todos los totales diarios. Publica el frontend actualizado para mostrar esa distinción. El mismo archivo actualiza las funciones necesarias si `panel-ventas.sql` ya estaba instalado en su versión anterior.

## Verificación

Para consultar los roles como columnas dentro de Supabase, ejecuta opcionalmente [usuarios-y-roles.sql](usuarios-y-roles.sql) y abre **Table Editor → public → usuarios_y_roles**. La vista reúne UID, correo, rol asignado y barbero, leyendo las membresías existentes. Es privada para las herramientas administrativas de base de datos y no habilita lectura desde las API de usuarios. No añade columnas a la pantalla hospedada **Authentication → Users**, que tiene su propia interfaz de Supabase. En NATGOLD, el directorio habitual continúa en **Equipo → Personal y accesos**.

`npm test` prueba las migraciones y permisos en PostgreSQL aislado, incluida la actualización de cuentas, cifras diarias, comisiones automáticas, liquidación, reintentos, anulaciones y límites del día. También ejecuta `scripts/test-import-ventas.mjs`, con las filas reales del Excel: comprueba totales, repetición sin duplicados, precisión de fechas y conflictos de contactos. `npm run test:ui` verifica el resumen en escritorio/móvil, el menú reducido, registro con barbero, equipo, recuperación, fechas sin hora y accesos restringidos con respuestas simuladas. `npm run build` compila el frontend y las rutas públicas.
