---
creado: 2026-12-03
tags: [ciclicos, apps-script, sheets]
---

# Apps Script y columnas

## Qué script usa cada tipo

Los que se pegan en Apps Script están en `integrations/apps-script/produccion/`.

| Tipo | Script | Esquema | La app lo llama con |
| --- | --- | --- | --- |
| Cíclico | `InventoryWebhookSemanales.gs` | `LUBRICANTES_44_V1` | `CICLICOS_URL` |
| Semanal | `InventoryWebhookSemanales.gs` | `LUBRICANTES_44_V1` | `SEMANALES_URL` |
| Mensual (lubricantes) | `InventoryWebhookLubricantes.gs` | `LUBRICANTES_44_V1` | `MENSUALES_URL` |
| Barrido | `BarridoWebhook.gs` | 44 columnas | `BARRIDO_URL` |

Cíclicos y semanales usan el mismo código, pero cada uno tiene su propia dirección. Los tres tipos comparten el modelo de columnas de lubricantes (el nombre interno `LUBRICANTES_44_V1` se mantiene).

> [!warning] No publicar los otros scripts
> Los de la raíz de `integrations/apps-script/` y `produccion/InventoryWebhook.gs` (40 columnas) no son los vigentes. Los de la raíz rechazan la justificación posterior a un reconteo directo.

## Columnas A:K

`A` SKU · `B` Código de barras · `C` Descripción · `D` Ubicación · `E` Ubicación 1 · `F` Ubicación 2 · `G` Sobrestock · `H` Almacén · `I` Clasificación ABC · `J` Unidad · `K` Costo unitario

`L` es **Stock Sistema** y los conteos y justificaciones no la reescriben.

## Cíclicos, semanales y lubricantes (modelo mensual)

| Columnas | Contenido |
| --- | --- |
| M | Diferencia final (cantidad física final − Stock Sistema) |
| N:T | Primer conteo: total, buen estado, mal estado, diferencia, costo, fecha y responsable |
| U:Z | Reconteo 1: fecha, total, buen estado, mal estado, diferencia y costo |
| AA:AF | Justificación 1: fecha, estado, razón, comentario, responsable y cantidad |
| AG:AL | Reconteo 2 |
| AM:AR | Justificación final |

> [!important] Orden anterior
> Los cierres de semanales y cíclicos hechos con `WEEKLY_44_V1` (M = cantidad física final) se siguen leyendo. Sus fórmulas y filtros por letra no sirven para el modelo mensual.

Como las diferencias se recuentan antes de justificar, lo habitual es que se llene la **segunda** justificación y la primera quede vacía. Ver [[Flujo de conteo y reconteo]].

## El contrato compartido

Las reglas de cantidades y columnas viven en `src/services/inventoryContract.js`. Después de editarlo:

```powershell
node scripts/build-apps-script.cjs
```

Ese comando copia el contrato al navegador y a los scripts. Luego hay que volver a publicar la app y los scripts. Ver [[Publicación]].

## Propiedades del script

Se configuran en cada proyecto de Apps Script. Los valores no se guardan en el repositorio ni en estas notas.

| Propiedad | Para qué |
| --- | --- |
| `APPS_SCRIPT_TOKEN` | Clave compartida con la app |
| `INVENTORY_SPREADSHEET_ID` | Hoja con las pestañas de centros |
| `ROOT_CICLICO`, `ROOT_SEMANAL`, `ROOT_MENSUAL`, `ROOT_BARRIDO` | Carpetas de cierres según el tipo |
| `PHOTOS_MALESTADO_ROOT_ID`, `PHOTOS_JUSTIFICATIONS_ROOT_ID` | Carpetas de fotos (opcionales) |
| `BARRIDO_FOLDER_ID`, `BARRIDO_ALMACENES` | Solo Barrido |

## Menús en las hojas

- **📦 Inventarios → Verificar columnas**
- **📦 Inventarios → Actualizar maestros desde BD_BASE (conservar conteos)**
- **📦 Inventarios → Limpiar hojas de centros (borra filas):** usar solo sin inventarios abiertos en esos centros.
- **📦 Barrido → Aplicar lista de almacenes**

## Relacionado

- [[Inicio - Proyecto Ciclicos]]
- [[integrations/apps-script/produccion/README|Apps Script en producción]]
- [[semanales-44-columnas|Semanales: 44 columnas y compensaciones]]

## Pendiente

- [ ] Pegar el script nuevo en semanales y cíclicos y reordenar sus columnas (ver [[semanales-44-columnas|los pasos]]).
- [ ] Rehacer las fórmulas de la pestaña `Reporte` de semanales y cíclicos.
- [ ] Confirmar qué versión de cada script está publicada hoy.
- [ ] [[integrations/apps-script/README|La guía de integración]] describe el esquema anterior de 40 columnas.
