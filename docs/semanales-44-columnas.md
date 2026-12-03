# Semanales: 44 columnas, stock inicial fijo y compensaciones

## Archivos y alcance

- Script desplegado en el proyecto semanal: [`produccion/InventoryWebhookSemanales.gs`](../integrations/apps-script/produccion/InventoryWebhookSemanales.gs). Es el que se pega en Apps Script.
- [`InventoryWebhookSemanales.gs`](../integrations/apps-script/InventoryWebhookSemanales.gs) es la variante del repo con archivo de evidencia `.metadata.json`; comparte las mismas reglas de columnas.
- El contrato compartido está en `src/services/inventoryContract.js`. Después de editarlo, ejecutar `node scripts/build-apps-script.cjs` para copiarlo al navegador y a los scripts semanales.

Semanales y cíclicos usan el mismo modelo de columnas que Mensual (lubricantes), identificado como `LUBRICANTES_44_V1`. Los ítems y cierres con las marcas anteriores `WEEKLY_44_V1` y `WEEKLY_43_V1` se siguen leyendo. Las hojas deben tener los 44 encabezados en el orden acordado; los datos no se desplazan automáticamente por posición.

## Columnas (A:AR)

D/E/F son las ubicaciones (cuentan para el ERU), G el sobrestock, H el almacén y L el Stock Sistema, que ninguna escritura de conteo o justificación modifica.

| Columnas | Contenido |
| --- | --- |
| M | Diferencia final (cantidad física final − Stock Sistema) |
| N:T | Primer conteo: total, buen estado, mal estado, diferencia, costo, fecha y responsable |
| U:Z | Reconteo 1: fecha, total, buen estado, mal estado, diferencia y costo |
| AA:AF | Justificación 1: fecha, estado, razón, comentario, responsable y cantidad |
| AG:AL | Reconteo 2 |
| AM:AR | Justificación final |

Las escrituras sobre una fila existente empiezan en M. G solo cambia desde la ventana de ubicación adicional.

## CUADRA y NO CUADRA

Las diferencias del primer conteo se recuentan antes de justificarlas, así que la revisión se guarda como justificación final (AR) sobre el total del reconteo 1 (V).

Al marcar **CUADRA** la app calcula sola la compensación: suma ante faltantes y resta ante sobrantes, de modo que **M queda en cero** (sin diferencia con el sistema). Si una integración envía una cantidad con CUADRA, debe coincidir exactamente con la diferencia.

Con **NO CUADRA** el encargado escribe cuánto justifica, de 0 a la diferencia; 0 conserva toda la diferencia. Justificar toda la diferencia queda registrado como CUADRA. Más que la diferencia, una cantidad negativa o con decimales se rechazan.

Ejemplos después del reconteo: L=10, V=8 → AR=+2 y M=0; L=10, V=13 → AR=−3 y M=0; L=10, V=3 y 6 justificados → AR=+6, M=−1 (falta 1); L=10, V=13 y 2 justificados → AR=−2, M=+1 (sobra 1). L, N y sus diferencias siguen mostrando el punto de partida y cómo se contó, para analizar variaciones y rotación.

Las etapas físicas no se suman entre sí. Una compensación anterior al último conteo físico permanece como historia y deja de participar en M. Un inventario semanal nuevo no hereda los conteos ni compensaciones del ciclo anterior.

## Indicadores

- **ERI ítem, SKU y monetario.** Inicial: primer conteo N contra L. Final: la diferencia de M. CUADRA lleva el final a cero diferencia sin tocar L. El SKU se evalúa junto con su almacén, para que un sobrante de otro almacén no esconda un faltante.
- **ERU.** Por cada SKU + almacén auditado: 100% si tiene solo su ubicación inicial (D) y esta cumple el formato de 10 caracteres alfanuméricos; 0% si tiene más de una ubicación (E o F) o si la ubicación inicial no cumple el formato. Sobrestock (G) no influye. CUADRA y las compensaciones no alteran el ERU.

La confiabilidad del contador usa las cantidades físicas firmadas, separadas de M y de las compensaciones. Ver [confiabilidad de contadores](confiabilidad-contadores-semanales.md).

## Paso al modelo mensual

1. Elegir un momento en que nadie esté contando ni justificando.
2. Publicar la appweb con estos cambios.
3. En los proyectos Apps Script de **SEMANALES NIBOL MULTIMARCAS** y de **CICLICOS NIBOL MULTIMARCAS**, reemplazar el código por el contenido completo de `produccion/InventoryWebhookSemanales.gs`, guardar y crear una **nueva versión** de la implementación existente (se conserva la URL `/exec`).
4. Recargar cada planilla y ejecutar una sola vez **📦 Inventarios → Reordenar columnas al modelo mensual**. Antes de mover nada guarda una copia de respaldo del archivo en Drive.
5. Comprobar con **📦 Inventarios → Verificar columnas**.

Entre los pasos 2 y 4 los conteos se rechazan sin escribir nada en las hojas. Una justificación hecha en ese intervalo queda guardada en la app pero no en la hoja: al terminar, justificar un ítem de prueba y mirar la hoja.

En `BD_BASE`, `Valor` debe traer el costo de una unidad: se copia tal cual a `Costo Unitario`, sin dividirlo. Las columnas que la base no trae (código de barras, unidad, ubicaciones adicionales, sobrestock) conservan lo que ya tiene la hoja del centro. Las columnas adicionales de la base, como `tipoMat`, `sector`, `Marca` o `Total USD`, se ignoran.

La appweb y el script deben actualizarse juntos: la app nueva envía `WEEKLY_44_V1` y el script anterior solo aceptaba 43 columnas (que además ya no coinciden con las hojas).

## Validación

Las pruebas locales ejecutan el código real de ambos scripts semanales con una simulación de Sheets y Drive: encabezados de 44 columnas, que L y G no se escriben, CUADRA automática, recierre en el mismo archivo y restauración ante fallas. No escriben en Firestore, Sheets ni Drive de producción.
