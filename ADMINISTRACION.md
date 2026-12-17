# Administración operativa de NATGOLD

El sistema actual usa el **rol Administrador (`admin`)** para el cliente y **Superadministrador (`superadmin`)** para el desarrollador. El panel básico se retira de la navegación. Se reutilizan ventas, clientes, barberos, porcentajes de comisión, liquidaciones y configuración del proyecto existente.

## Activar esta etapa

1. Aplica las migraciones históricas en el orden del README. Las últimas son `panel-basico.sql`, `panel-oro-canales.sql`, `panel-equipo.sql` y finalmente **[panel-administracion.sql](panel-administracion.sql)**. Si lo anterior ya está instalado, ejecuta únicamente este último archivo en Supabase SQL Editor.
2. La migración convierte las cuentas de esta barbería que tenían el rol `owner` en `admin`, conservando sus contraseñas e historial. Las cuentas de `campaign_owners` continúan como superadministradores. Recepción y barberos mantienen sus roles.
3. Comprueba los servicios y precios en **Configuración → Catálogo y pagos**, y los barberos activos y porcentajes en **Equipo → Barberos y comisiones**.
4. Publica el frontend actualizado. Para crear nuevas cuentas de empleados, conserva desplegada la función `provision-employee` y la configuración de recuperación de Supabase Auth descrita en el README.
5. Comprueba una atención y un pago al empleado con las cuentas reales del local. Esta migración no ejecuta transferencias ni pagos bancarios.

Las migraciones pueden volver a aplicarse respetando ese orden. No se eliminan tablas ni registros comerciales. Las funciones del esquema básico siguen existiendo para consultar datos anteriores y para soporte, pero el formulario antiguo no aparece en el panel y su API de creación queda reservada al desarrollador.

## Menú del administrador

- **Inicio:** resumen de una fecha, disponible exclusivamente para administrador y superadministrador, tanto en interfaz como en API.
- **Registrar servicio:** cliente opcional, servicio, barbero responsable, precio, pago y canal de llegada. Todos los nuevos servicios usan este flujo compartido y guardan la comisión del barbero en ese momento.
- **Clientes:** fichas e historial de atención.
- **Ventas:** consulta, filtros y anulación con motivo.
- **Equipo:** personal y accesos, más fichas de barberos, precios y porcentajes de comisión.
- **Comisiones y pagos:** comisiones generadas, pagadas y pendientes; selección y registro de entregas reales al equipo.
- **Configuración:** negocio, catálogo y pagos, y Cliente de Oro. La habilitación de módulos y los ajustes de fidelización avanzada quedan en el acceso del desarrollador.

El superadministrador conserva las herramientas avanzadas del proyecto. El cliente administrador no ve las páginas de estadísticas extensas, promociones ni actividad personal en su menú. El Inicio es el mismo resumen operativo para administrador y desarrollador.

Recepción registra servicios con barbero, consulta clientes y participaciones, y revisa sus propios cobros; no puede consultar el resumen diario general. El barbero consulta exclusivamente su actividad, comisiones y liquidaciones.

## Cifras del Inicio

| Indicador | Cálculo y alcance |
| --- | --- |
| Ingresos cobrados | Importes de los servicios válidos registrados en la fecha elegida. Excluye ventas anuladas. |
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

## Verificación

`npm test` prueba las migraciones y permisos en PostgreSQL aislado, incluida la actualización de cuentas, cifras diarias, comisiones automáticas, liquidación, reintentos, anulaciones y límites del día. `npm run test:ui` verifica el resumen en escritorio/móvil, el menú reducido, registro con barbero, equipo, recuperación y accesos restringidos con respuestas simuladas. `npm run build` compila el frontend y las rutas públicas.
