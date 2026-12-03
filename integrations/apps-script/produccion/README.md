# Apps Script en producción

`InventoryWebhook.gs` es el webhook de 40 columnas que está desplegado (cíclicos). Es distinto de `../InventoryWebhook.gs`: el archivo final es una copia del libro maestro con las pestañas ocultas `__INVENTORY_MANIFEST` y `__JUSTIFICATIONS`. Los cambios para producción se aplican sobre este archivo y se prueban en `tests/apps-script-produccion.test.js`.

Para publicar: pegar el archivo completo en el proyecto de Apps Script, guardar y crear una **nueva versión** de la implementación web existente (Implementar → Administrar implementaciones → editar → Nueva versión), conservando la URL `/exec`.

## Cambios sobre la versión desplegada

- **Recierre en el mismo archivo.** Si la app envía `replaceFileId` (archivo del cierre anterior del mismo inventario y centro, en `Archivos Finales`), `createFinalFile_` reescribe ese archivo en vez de copiar el maestro otra vez: mismo enlace y pestaña, nuevo nombre con la fecha del cierre, manifiesto y justificaciones regenerados, y la lista `revisions` en la descripción. Si algo falla, restaura filas, pestañas ocultas, nombre y descripción. Sin `replaceFileId` válido se crea una copia nueva, igual que antes.

- **Justificación parcial.** Acepta `justifiedQuantity` con NO CUADRA: K no cambia y la diferencia de la última etapa guarda lo que queda. Justificar toda la diferencia queda como CUADRA y más que la diferencia se rechaza. Las 40 columnas no cambian.

- **Reconteo antes de justificar.** En todos los tipos, después de firmar el primer conteo el encargado debe habilitar el reconteo de los ítems con diferencias; no se crea una justificación previa. Tras firmar el reconteo, la revisión se guarda como segunda etapa aunque la primera justificación esté vacía. Publicar junto con la appweb la versión nueva de `InventoryWebhookSemanales.gs` (cíclicos y semanales) y de `InventoryWebhookLubricantes.gs` (mensuales).

- **Fotos de justificación en Drive.** Nueva lectura `listJustificationPhotos` (también en semanales): recorre las carpetas de todas las fechas de un centro y tipo, sin escribir nada, para que "Revisar respaldos" encuentre las fotos subidas otro día. Sin esta versión, el reporte sale igual y avisa que no pudo buscar en Drive.

## Semanales (`InventoryWebhookSemanales.gs`)

Lo usan **Semanales y Cíclicos** con el mismo modelo de columnas que Lubricantes. Cambios acumulados:

- **Modelo mensual (`LUBRICANTES_44_V1`).** `M` Diferencia Final, `N:T` 1er conteo, `U:Z` reconteo 1, `AA:AF` justificación 1, `AG:AL` reconteo 2 y `AM:AR` justificación final. El menú **📦 Inventarios → Reordenar columnas al modelo mensual** se ejecuta una sola vez por planilla: guarda un respaldo en Drive y mueve las columnas con sus datos. Los cierres anteriores se siguen leyendo; volver a cerrar uno de ellos crea un archivo nuevo.
- **44 columnas A:AR**: columna G `Sobrestock` (ubicación de sobrestock; se conserva y nunca se escribe ni cuenta para el ERU). El almacén y BD_BASE se ubican por nombre de columna.
- **Stock Sistema (L) fijo.** Las escrituras empiezan en M (Diferencia Final). CUADRA calcula sola la compensación para que M quede en 0; NO CUADRA guarda la cantidad parcial que escriba el encargado en Cant. Justificada.
- **Recierre en el mismo archivo**, igual que en cíclicos.
- **Limpiar hojas de centros** (menú 📦 Inventarios). Pide un código de centro o `TODOS`, confirma y borra las filas desde la 2; conserva encabezados y formato, y no toca `BD_BASE` ni las pestañas ocultas. Si una pestaña tiene otros encabezados, se detiene sin borrar. Usar solo sin inventarios semanales abiertos en esos centros; después cargar la semana con "Actualizar maestros desde BD_BASE".
- Contrato sincronizado con `src/services/inventoryContract.js` (incluye la lectura de fechas d/M/aaaa de Sheets).

Ver [docs/semanales-44-columnas.md](../../../docs/semanales-44-columnas.md).

## Lubricantes (MENSUAL)

El archivo **MENSUALES NIBOL MULTIMARCAS** usa su propio script `InventoryWebhookLubricantes.gs` (`LUBRICANTES_44_V1`), con las 44 columnas reorganizadas: `M` guarda `Diferencia Final` (`Cantidad Física Final - Stock Sistema`), `N:T` 1er Conteo, `U:Z` Reconteo 1, `AA:AF` Justificación 1, `AG:AL` Reconteo 2 y `AM:AR` Justificación Final. La appweb envía `LUBRICANTES_44_V1` para `MENSUAL`, `SEMANAL` y `CICLICO` (`schemaVersionForType` en el contrato) y conserva compatibilidad de lectura con los cierres anteriores (`WEEKLY_44_V1` y 40 columnas). Las reglas propias de semanales, como la confiabilidad de contadores, siguen solo para `SEMANAL`.

Los cierres de Lubricantes se guardan en la carpeta **Finalizados Lubricantes** (`1uGPsBz620T_wYXQB0IFlxFjc93fnVeo7`). En el proyecto de Apps Script de Lubricantes, la propiedad `ROOT_MENSUAL` debe tener ese ID; sin ella el cierre falla con "Falta ROOT_MENSUAL".

## Paso de Semanales y Cíclicos al modelo mensual

1. Elegir un momento en que nadie esté contando ni justificando.
2. Publicar la appweb con estos cambios.
3. En los proyectos Apps Script de **SEMANALES NIBOL MULTIMARCAS** y de **CICLICOS NIBOL MULTIMARCAS**, reemplazar el código por el contenido completo de `produccion/InventoryWebhookSemanales.gs`, guardar y crear una **nueva versión** de la implementación existente (se conserva la URL `/exec`).
4. Recargar cada planilla y ejecutar una sola vez **📦 Inventarios → Reordenar columnas al modelo mensual**. Antes de mover nada guarda una copia de respaldo del archivo en Drive.
5. Comprobar con **📦 Inventarios → Verificar columnas**.

Entre los pasos 2 y 4 los conteos se rechazan sin escribir nada en las hojas. Una justificación hecha en ese intervalo queda guardada en la app pero no en la hoja: al terminar, justificar un ítem de prueba y mirar la hoja.

`InventoryWebhook.gs` (40 columnas) queda como referencia del despliegue anterior.

## Barrido (`BarridoWebhook.gs`)

Script de la planilla **BARRIDO NIBOL MULTIMARCAS** (pestañas por centro con las 44 columnas A:AR). Se pega en Extensiones → Apps Script de esa planilla y se publica como aplicación web (su URL `/exec` es `BARRIDO_URL`).

- **Conteos:** cada conteo de la appweb se escribe en la pestaña del centro. Si el código no está en ese almacén, agrega la fila; si está, actualiza Total, B/E, M/E, Cantidad Física Final, Diferencia, fecha y responsable. Una ubicación nueva va a Ubicación 1 o 2.
- **Almacenes:** lista en la propiedad `BARRIDO_ALMACENES` (por defecto `AL04, RJD0, AM01`). Se aplica como desplegable en la columna H de cada centro, la appweb la muestra al registrar y un administrador la cambia desde Barrido (botón del lápiz). Un almacén fuera de la lista se rechaza.
- **Fotos:** carpeta de barridos (`BARRIDO_FOLDER_ID`, por defecto `1SucBFevV5PEzM-ONZCriDQiBag31byD1`), subcarpeta `AAAA-MM-DD · centro nombre` y archivo con el código ingresado (`RE505881.jpg`; otra foto del mismo código, `RE505881 (2).jpg`). El enlace queda como nota en la celda del SKU.
- **Finalizar:** copia la pestaña del centro a `Inventario_BARRIDO_<centro>_FINAL_<fecha>` dentro de la subcarpeta del día.
- **Propiedades:** `APPS_SCRIPT_TOKEN` (igual a `BARRIDO_APPS_SCRIPT_TOKEN` de la appweb) y, opcional, `BARRIDO_FOLDER_ID`.
- Después de pegarlo: Implementar → Administrar implementaciones → editar → Nueva versión, y en la planilla 📦 Barrido → Aplicar lista de almacenes.
