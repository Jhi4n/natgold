# Operación avanzada — 19/12/2026

La ampliación del 20/12/2026 está en [Módulos comerciales y pruebas gratuitas](MODULOS-COMERCIALES.md). Se instala después de los combos del POS y añade análisis opcionales sin retirar las funciones administrativas de esta actualización.

Implementación local basada en [la auditoría crítica](AUDITORIA-CRITICA-2026-12-19.md). Alcance acordado: ventas, clientes, empleados y pagos; las ampliaciones de otros módulos quedan para después. La propina se asigna expresamente al cobrar, con reparto cuando participan varios empleados.

## Instalación en Supabase

Sobre la instalación existente, con `panel-caja-rapida.sql` y sus dependencias completas, ejecutar los archivos completos en este orden:

1. [panel-operacion-avanzada.sql](panel-operacion-avanzada.sql): contrato de cobro, funciones completas versionadas, permisos, catálogo optimizado, composición de combos, borradores paginados y resolución de intentos sin confirmación.
2. [panel-pagos-avanzados.sql](panel-pagos-avanzados.sql): reparto de propinas, cuentas por empleado, pagos parciales y ajustes vinculados a ventas anuladas.
3. [panel-clientes-avanzados.sql](panel-clientes-avanzados.sql): consolidación supervisada de clientes y protección de fichas archivadas.

Después, publicar el frontend actualizado y recargar las sesiones abiertas. Ejecutar SQL por sí solo no cambia la pantalla del sitio publicado. En esta intervención no se modificó Supabase remoto ni se publicó el frontend.

Para el rediseño comercial posterior, continuar con [panel-pos-combos.sql](panel-pos-combos.sql) y [la guía de venta por combos](REDISENO-POS-COMBOS.md). Esa migración se aplica después de estas tres y configura precio cerrado y tipo de corte incluido para Plus, Premium y VIP.

Cada archivo utiliza una transacción y admite repetición. La suite comprueba su instalación repetida y la conservación de ventas, pagos y créditos. **No ejecutar las migraciones antiguas después de estas tres**: las anteriores contienen definiciones y permisos de otra versión. Las importaciones históricas que dependan de los escritores antiguos deben ejecutarse antes de esta actualización; una integración nueva debe usar el contrato actual.

Comprobación desde SQL Editor, con la cuenta de administración de la base:

```sql
select version, installed_at
from public.natgold_schema_versions
order by version;

select p.proname, pg_get_function_identity_arguments(p.oid) as argumentos,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as autenticado,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anonimo
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('record_mvp_sale', 'record_mvp_order',
    'record_mvp_checkout', 'record_pos_checkout', 'record_sale',
    'complete_sale', 'record_mvp_settlement', 'record_employee_payment')
order by p.proname;
```

Deben aparecer las versiones `20261219_operations`, `20261219_payments` y `20261219_clients`. Solo `complete_sale` y `record_employee_payment` deben tener ejecución para `authenticated` en ese listado; todas deben negarla a `anon`. Las funciones públicas vuelven a comprobar el rol, los módulos y la pertenencia de los datos en cada llamada. Las tablas financieras nuevas y la auditoría de consolidación no tienen acceso directo para los usuarios del panel.

## Cambios frente a la auditoría

| Hallazgo | Resultado implementado |
| --- | --- |
| A01: rutas con reglas diferentes | `complete_sale` es la entrada pública de cobro con la actualización completa. Los escritores anteriores quedan internos. Se conservan validación de precios, promociones, combos, efectivo y reintentos. |
| A02: reasignación silenciosa | El barbero superior se aplica a los siguientes artículos. Reasignar el carrito requiere una acción y confirmación expresas. |
| A03: cambio de cliente destructivo | F2 abre el selector manteniendo el cliente actual; cancelar conserva su selección. Venta ocasional es una decisión explícita. |
| A04: pérdida del trabajo | Autoguardado local por usuario y venta, recuperación tras recargar o perder la sesión del navegador, y bloqueo de la pestaña anterior cuando otra toma esa venta. |
| A05: propinas sin destinatario | Reparto explícito y exacto al cobrar, guardado junto con la venta en la misma transacción. Las propinas pasan al estado de cuenta de sus destinatarios. |
| A06: anulación después del pago | El pago original permanece. La cuenta muestra la deuda resultante y permite registrar una devolución recibida o autorizar que el empleado conserve el importe, con motivo obligatorio. Incluye propinas pagadas. |
| A07: parches de texto frágiles | Las nuevas migraciones contienen definiciones completas de las funciones comerciales y un registro de versiones. No sustituyen fragmentos de texto dentro de funciones instaladas. Las migraciones anteriores quedan como historial. |
| M02: composición de combos | Editor en Configuración → Catálogo y pagos → Composición. Valida referencias, grupos y opciones; controla cambios concurrentes y conserva las elecciones históricas. |
| M03: datos desactualizados | Actualización al recuperar foco, volver a estar en línea, recibir cambios de otra pestaña y cada minuto mientras la página está visible. Los cambios de datos conservan el carrito en edición. |
| M04: listas recortadas | Borradores con búsqueda, paginación y contadores globales; cuenta del empleado con paginación y filtro de partidas con saldo. |
| M05: liquidación básica | Pagos parciales aplicados a comisiones o propinas, método, referencia, observación y solicitud identificada para resolver reintentos. |
| M06: clientes duplicados | Consolidación administrativa con selección de ficha principal, motivo, control de versiones y copia de las fichas originales en auditoría. |
| M07: cobertura incompleta | Pruebas nuevas de entradas de escritura, aislamiento por roles, recuperación, múltiples empleados, páginas posteriores, consolidación y entrega parcial. |

El recibo permite **Imprimir ticket / F7**. Imprime los datos confirmados de esa venta en un documento separado de la interfaz; no constituye una factura fiscal.

## Reglas de operación

### Ventas y recuperación

El navegador guarda automáticamente el carrito y la solicitud pendiente antes de enviarla. Si falla ese almacenamiento, se informa la causa y se bloquea un nuevo cobro hasta recuperarlo. Este guardado pertenece al usuario y al navegador: para recuperar el trabajo en otro dispositivo se utilizan los borradores privados de Supabase.

Tras perder una respuesta, **Reintentar registro** conserva identificador e importes y **Consultar confirmación** solo busca el resultado. **Resolver intento no confirmado** comprueba el registro con bloqueo en la base: devuelve el recibo existente o cancela el identificador ausente. Una solicitud retrasada con un identificador cancelado no puede registrarse después. Se conserva el carrito para revisarlo. Esa acción no devuelve efectivo ni revierte una transferencia.

Los borradores guardados usan su revisión para impedir sobrescrituras y cobros duplicados desde dos sesiones. Las ventas históricas conservan importes, tasas, horarios conocidos o desconocidos y elecciones originales. Un reintento confirmado antes de esta actualización sigue pudiendo recuperarse sin inventar un reparto de propina.

### Empleados y pagos

**Comisiones** muestra la cuenta acumulada por empleado: comisión o propina original, abonos aplicados y saldo por partida. Permite seleccionar importes parciales de la página visible. La base vuelve a comprobar cada saldo y el saldo neto del empleado; una anulación concurrente no permite pagar un importe ya inexistente.

Cada entrega conserva un identificador y su solicitud original. Una respuesta incierta puede consultarse, reintentarse o resolverse antes de preparar otra. Registrar una entrega representa el dinero que el administrador declara haber entregado; no ordena una transferencia bancaria.

Los ajustes de una venta anulada conservan el vínculo con el servicio o propina y sus pagos. Registrar una devolución requiere que el dinero se haya recibido. Autorizar conservar un importe requiere motivo y no se registra como una devolución de efectivo. No se aplica una compensación automática contra futuros ingresos del empleado.

El barbero vinculado consulta únicamente su propia cuenta, con comisiones, propinas, abonos y pagos históricos. Administrador y superadministrador administran las cuentas del equipo. Recepción cobra y reparte propinas; no registra pagos al equipo.

Inicio conserva el resumen diario, el rendimiento y el restante antes de otros gastos. Incluye las entregas nuevas en Pagado al equipo y las propinas asignadas en el saldo pendiente. Los pagos históricos permanecen visibles con su fecha e importe; cuando no existe medio de pago registrado se indica así. Las propinas históricas sin reparto generan un aviso: no se asignan ni se pagan automáticamente. El historial resumido muestra los últimos 20 pagos y ajustes; las partidas de saldo tienen paginación.

### Clientes y configuración

En **Clientes → ficha principal → Consolidar duplicado**, el administrador busca la segunda ficha y confirma que corresponden a la misma persona. Se trasladan referencias de ventas, visitas y beneficios sin reescribir importes ni solicitudes originales. La ficha secundaria queda archivada y no admite operaciones nuevas.

Teléfonos diferentes o beneficios/campañas que se superponen detienen la consolidación y requieren revisión. El proceso no deduce identidades por nombres parecidos ni concede consentimiento comercial: una negativa se conserva y un consentimiento desconocido no se convierte automáticamente en afirmativo.

El editor de composición permite vincular componentes a artículos simples del catálogo, conservar claves de elecciones y controlar cambios concurrentes. No admite combos anidados. Las nuevas composiciones se aplican a cobros posteriores; los detalles de las ventas existentes permanecen intactos.

## Estructura y rendimiento

- `posRecovery.ts` reúne persistencia y recuperación; `TipDistribution.tsx` controla el reparto explícito; `printSaleReceipt.ts` aísla el documento imprimible.
- `EmployeePayments.tsx` reúne cuenta, entrega parcial, recuperación de solicitudes y resolución de deuda; `ComboEditor.tsx` administra composición con control de versiones.
- `useWorkspaceRefresh.ts` centraliza las señales de actualización. No introduce consultas en cada pulsación del carrito.
- El catálogo calcula frecuencias en una agregación del día. Las consultas de saldos agrupan pagos y ajustes por empleado y fuente. Se añaden índices para esas consultas y las páginas de borradores.
- Las operaciones financieras y la consolidación utilizan transacciones, controles de concurrencia e identificadores de operación. Los registros de auditoría quedan privados.

## Verificación

Se comprobaron 871 casos locales: panel SQL 298, importación histórica 41, POS SQL 82, sugerencias 21, validación 31, operación avanzada SQL 59, combos SQL 25, interfaz general 109, interfaz POS 112 e interfaz avanzada 93. Las pruebas avanzadas de navegador usan RPC de PostgreSQL real aislado y una cuenta Administrador; la suite SQL también verifica superadministrador, recepción, barbero y anónimo. La interfaz incluye cancelar el carrito con confirmación, conservarlo al rechazar la cancelación y limpiar propinas y efectivo incluso sin artículos; un cobro incierto sigue requiriendo resolución. La guía dinámica de venta se verifica desde el catálogo hasta el cobro, con foco en los datos pendientes, cliente opcional, reparto de propinas, pago sin efectivo, adaptación móvil, reinicio y confirmación real del servidor. El rediseño añade selección de técnica dentro del combo, mejoras sin duplicación, cierre pausado de tres segundos y reapertura e impresión del último recibo.

Los escenarios nuevos incluyen reparto entre empleados, conservación de cliente al cancelar F2, recuperación de efectivo y propinas tras recargar, pérdida de sesión del navegador, toma de una venta desde otra pestaña, pérdida de respuestas, cancelación de identificadores ausentes, impresión, pagos parciales, anulación con dinero entregado, páginas posteriores, consolidación y edición de combos. TypeScript y la compilación de producción con 15 páginas públicas y 404 pasaron. Los artefactos de prueba se generan dentro de `.test-artifacts/`.

Comandos habituales: `npm test`, `npm run test:ui` y `npm run build`. Las pruebas SQL y de navegador no se conectan al Supabase publicado.

## Alcance posterior

Los servicios individuales mantienen sus precios variables y el paquete diario conserva su bloqueo semanal/mensual. El rediseño comercial posterior establece precios cerrados para los tres combos, conservando los importes históricos.

Quedan para otra fase: sincronización del catálogo público con el administrativo (M01), inventario real, agenda, apertura/arqueo/cierre de caja, conciliación bancaria automática, anticipos salariales, devoluciones parciales, contabilidad de gastos y utilidad neta. Las propinas anteriores sin destinatario requieren una revisión específica; esta actualización las señala y no inventa su distribución.
