# Análisis del catálogo de NATGOLD

Fecha: 18 de diciembre de 2026.

Fuente principal: `Catalogo_NATGOLD_Barbershop_Visual_Corregido.pdf`, 4 páginas. Se revisaron sus textos, precios e imágenes de combos. El documento de «Rediseño del sistema POS y caja rápida» se utiliza como propuesta de funcionamiento, y la captura como referencia visual. Este informe corresponde a la solicitud de analizar el catálogo; no aplica una sincronización de precios ni una migración de POS.

## Resultado principal

El catálogo mezcla servicios individuales, paquetes con componentes incluidos, tratamientos con precio «desde» y productos. No conviene trasladarlo como una lista plana de nombres y precios: se perderían las inclusiones y podrían cobrarse dos veces.

El PDF contiene **40 renglones comerciales**: 15 en Servicios y cortes, 7 en Servicios especiales, 3 en Combos, 8 bebidas y 7 snacks. Esa cifra cuenta las dos apariciones de Corte VIP; todavía no equivale a 40 artículos únicos para insertar en la base.

Los valores siguientes son **precios de venta publicados en USD**, no costos de insumos ni márgenes. La decisión anterior de mantener importes variables sigue siendo la política operativa vigente; estos valores sirven de referencia hasta definir cómo se aplicarán a nuevos cobros. Los importes históricos de Excel conservan sus valores originales.

## Servicios y cortes — página 2

| Oferta publicada | Precio | Observación para el sistema |
| --- | ---: | --- |
| Classic Men | $5,00 | No confundir con Corte Plus: no se describen las mismas inclusiones. |
| Fade: High, Mid, Low y Taper | $5,00 | Una fila con variantes. En el proyecto ya existen `fade` y `taper`; revisar sus identidades antes de unificarlos. |
| Mullet | $6,00 | Servicio individual. |
| Corte con tijera | $7,00 | Incluye lavado. |
| Corte + Refresh Facial | $10,00 | Paquete con corte y facial. |
| Corte + barba normal | $6,00 | Distinguir barba normal de premium. |
| Corte + barba premium (vapor) | $8,00 | No equivale al combo Corte Premium solo por costar lo mismo. |
| Corte + degradado en barba | $7,00 | Paquete específico. |
| Lavado capilar | $1,50 | Extra de pago cuando no esté incluido o cuando se solicite una unidad adicional. |
| Corte + peinado | $7,50 | Incluye lavado. |
| Corte + depilación facial | $5,50 | No sustituir «facial» por «cejas» sin confirmar el procedimiento. |
| Diseños | Desde $0,99 | Precio mínimo publicado, importe final variable. |
| Decoloración (mechas o rayitos) | Desde $40,00 | Precio mínimo publicado, importe final variable. |
| Permanente | $50,00 | Incluye hidratación y corte. El PDF no dice «desde» para esta oferta. |
| Decoloración global | Desde $65,00 | Oferta distinta de mechas o rayitos. |

## Servicios especiales — página 2

| Oferta publicada | Precio | Observación |
| --- | ---: | --- |
| Refresh facial | $10,00 | También aparece combinado con corte por $10,00. Son composiciones diferentes. |
| Corte VIP | $14,99 | Incluye café con galletas, lavado capilar, hidratación, asesoramiento, masaje y refresh facial. Requiere conciliación con el VIP de página 3. |
| Depilación de cejas | $1,99 | El Excel registra «Cejas» a $1,00. Confirmar si es el mismo procedimiento o una variante. |
| Barba premium | $3,99 | Servicio independiente; no asumir equivalencia con barba normal o barba premium con vapor. |
| Pigmentación de barba | $3,00 | Se presenta como adicional. |
| Corte + tinturado cubre cañas | $12,99 | El PDF precisa cabello corto. No extrapolar esa tarifa a cualquier largo. |
| Corte con cejas | $6,00 | Paquete; no sumar otra vez el precio de cejas. |

## Combos NATGOLD — página 3

Las imágenes de los tres combos coinciden con sus encabezados: Plus $5,00, Premium $8,00 y VIP $15,00.

| Combo | Precio publicado | Incluye según el PDF |
| --- | ---: | --- |
| Corte Plus | $5,00 | Bebida a elegir: agua, café o té; mascarilla negra; asesoría. |
| Corte Premium | $8,00 | Lavado capilar; hidratación; barba **o** cejas; bebida a elegir: agua, café o té; mascarilla negra; asesoría. |
| Corte VIP | $15,00 | Agendamiento de cita; limpieza facial; lavado capilar; hidratación; café o té con galletas; mascarilla negra; asesoría; masaje de 5 minutos. |

Reglas que se desprenden de estas composiciones:

- Premium permite elegir barba **o** cejas. El PDF no indica que ambas estén incluidas simultáneamente.
- La bebida incluida en Plus/Premium se elige entre agua, café y té. No implica Monster ni capuchino incluidos.
- En VIP se ofrece café o té con galletas. No se especifica qué galleta ni su cantidad/presentación.
- El lavado incluido en Premium, VIP, corte con tijera y corte + peinado no debe volver a cobrarse como la misma prestación.
- Hidratación, mascarilla y asesoría aparecen como componentes incluidos sin precio individual publicado. No crearles un precio de venta por deducción.
- Una elección incluida puede registrarse como detalle del paquete. No representa un segundo ingreso ni otra atención.
- El PDF no define cómo repartir internamente la comisión entre los componentes. Debe respetarse la regla configurada de la venta, evitando duplicarla por añadir detalles incluidos.

### Corte VIP: discrepancia pendiente

Página 2: **$14,99** con refresh facial, café con galletas, lavado, hidratación, asesoramiento y masaje.

Página 3: **$15,00** con limpieza facial, bebida de café o té con galletas, mascarilla, agendamiento y masaje de 5 minutos, además de otros componentes comunes.

La diferencia no es solo de un centavo: las descripciones tampoco son idénticas. Antes de asignarle una identidad y tarifa definitivas, hay que establecer si es una misma oferta con una edición desactualizada o dos experiencias distintas. No fusionarlas, duplicarlas ni decidir su precio automáticamente.

## Bebidas — página 4

| Producto | Precio publicado |
| --- | ---: |
| Café | $0,75 |
| Capuchino | $2,00 |
| Té | $0,50 |
| Gaseosa | $0,50 |
| Limonada | $0,50 |
| Té helado | $0,50 |
| Bebida hidratante | $0,75 |
| Energizante Monster | $3,00 |

El agua aparece como bebida incluida en los combos, pero **no tiene un precio de venta individual publicado** en esta tabla. Tampoco se especifican tamaños o presentaciones de estas bebidas.

## Snacks — página 4

| Producto | Precio publicado |
| --- | ---: |
| Papa frita | $0,75 |
| Chicharrones | $0,75 |
| Chicharrones con carne | $1,60 |
| Plátanos fritos | $0,50 |
| Maduritos | $0,50 |
| Galletas de coco | $0,50 |
| Galleta Festival | $0,50 |

El PDF identifica las ofertas, pero no sus existencias, costo de compra o unidades de inventario. Estos datos no pueden deducirse de los precios de venta.

## Diferencias respecto a la imagen de caja rápida

| Elemento de la imagen | PDF / criterio de análisis |
| --- | --- |
| Premium y Lavado capilar cobrados en la misma venta | Premium ya incluye lavado. Solo corresponde otro importe si existe un lavado adicional solicitado y registrado como tal. |
| Agua mineral a $0,50 | Ese precio individual no figura en el PDF. Necesita una tarifa definida por el negocio. |
| Decoloración a $45,00 | Puede ser el precio aplicado a una atención, pero la referencia publicada para mechas/rayitos es **desde $40,00**. No convertir $45,00 en tarifa oficial por aparecer en la captura. |
| Permanente con una etiqueta adicional «Desde $40,00» | El PDF publica Permanente a **$50,00**. «Desde $40,00» corresponde a decoloración de mechas/rayitos. |
| Extras incluidos visibles en el carrito | Deben distinguirse de extras adicionales de pago; su visualización no autoriza sumar sus precios independientes. |

## Correspondencia con el proyecto existente

Se revisaron definiciones locales y código del repositorio. Este análisis no es un inventario leído de la base remota de Supabase.

| Situación local | Implicación al normalizar el catálogo |
| --- | --- |
| `src/data.ts` define seis servicios genéricos para la web pública. | No coincide con toda la oferta del PDF. Sincronizar únicamente Supabase no actualizaría por sí solo ese catálogo web. |
| `mvp_services` y el importador contemplan Corte Plus, Corte Premium y Cejas. | Reutilizar las identidades existentes; el Excel conserva «CORTE PREMIUN» como texto original de origen. No crear otro servicio por esa errata. |
| Los servicios importados sin tarifa fija permiten al administrador indicar el precio al cobrar. | Mantener esa política hasta que el negocio adopte o ajuste los precios publicados. Un precio de referencia no debe alterar ventas anteriores. |
| El checkout ya guarda varias líneas por orden, productos, propina y comisiones aplicadas. | Puede conservar la contabilidad existente. Los complementos incluidos de combos requieren una representación explícita para evitar ingresos/comisiones duplicados. |
| El catálogo actual distingue `service` y `product`, con un precio numérico o nulo. | Faltan categorías comerciales y un modo explícito de precio: fijo, desde o manual. |
| No se define composición de combos ni grupos de opciones en el catálogo revisado. | Un nombre como «Corte Premium» todavía no informa al sistema qué bebida o complemento incluye. |
| El checkout exige barbero activo en cada línea, incluidos productos. | La propuesta de vender solo bebidas sin barbero requiere definir la asignación de vendedor/comisión y adaptar la validación de servidor. No basta con ocultar el selector. |
| Recepción utiliza los importes configurados; el administrador puede indicar otros importes. | Antes de permitir importes variables en recepción hay que definir sus límites y validación en Supabase. |
| Los porcentajes de servicio provienen del barbero y los de producto de su configuración. | El PDF no aporta comisiones. No usarlo para reemplazar porcentajes vigentes ni inferir un 50 % general. |
| El Excel contiene $3,00 en productos sin descripción. | No convertir esa venta histórica en Monster solo porque el precio coincida. |

## Estructura propuesta para una siguiente etapa

Mantener una identidad por concepto, con tipo de venta y categoría independientes. Una categoría visual no debe multiplicar el mismo servicio en la base.

| Dato | Función |
| --- | --- |
| Nombre e identidad existentes | Asociar catálogo e histórico sin perder referencias. |
| Tipo: servicio / producto | Conservar la separación contable actual. |
| Categoría | Organizar cortes, barba/cejas, tratamientos, extras, bebidas y snacks. |
| Composición de paquete | Identificar servicios o productos incluidos y sus grupos de elección. |
| Modo de precio | Distinguir precio publicado fijo, mínimo «desde» e importe manual. |
| Precio aplicado y comisión de la línea | Conservar el valor real de cada cobro, independiente de cambios posteriores del catálogo. |
| Detalle de elecciones incluidas | Registrar barba o cejas y la bebida elegida sin facturarlos de nuevo. |
| Unidad adicional de pago | Distinguir un segundo café o un lavado adicional de lo ya incluido. |

Por presentación, se pueden destacar los tres combos y los servicios frecuentes. Por datos, debe seguir existiendo una sola identidad del concepto, aunque se muestre en varias pestañas o accesos rápidos.

## Decisiones pendientes antes de sincronizar tarifas

1. Resolver identidad, composición y precio del VIP: $14,99 / $15,00.
2. Definir si los precios del PDF se usarán como referencia editable o como tarifas de cobro, respetando la decisión actual de importes variables.
3. Determinar si «Cejas» del Excel y «Depilación de cejas» del PDF representan la misma prestación.
4. Establecer qué incluye exactamente «barba» en Premium, y la presentación de bebida/galletas si luego se controla inventario.
5. Definir precio de agua individual y de otros componentes que se quieran vender fuera de combos; el PDF no los aporta.
6. Mantener las comisiones configuradas y definir el responsable de una venta exclusiva de productos cuando no intervenga un barbero.

La próxima sincronización debería mostrar qué identidades se reutilizan, qué conceptos son nuevos y qué diferencias quedan pendientes. La migración de catálogo debe estar separada de la importación de ventas del 10/12/2026 y conservar precios, comisiones y estados históricos.

## Implementación posterior del panel

La revisión ya se llevó a **Caja rápida**, documentada en [CAJA-RAPIDA.md](CAJA-RAPIDA.md). El catálogo se activa con [panel-caja-rapida.sql](panel-caja-rapida.sql), sin modificar los importes históricos. Incluye categorías, referencias de precio, cobros variables, elecciones incluidas en Plus/Premium y un VIP pendiente de confirmar. La página de análisis por sí sola no cambiaba el panel; la nueva pantalla requiere el frontend actualizado y esa migración.
