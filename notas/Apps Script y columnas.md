---
creado: 2026-12-03
tags: [ciclicos, apps-script, sheets]
---

# Apps Script y columnas

## Qué script usa cada tipo

Los que se pegan en Apps Script están en `integrations/apps-script/produccion/`.

| Tipo | Script | Esquema | La app lo llama con |
| --- | --- | --- | --- |
| Cíclico | `InventoryWebhookSemanales.gs` | `WEEKLY_44_V1` | `CICLICOS_URL` |
| Semanal | `InventoryWebhookSemanales.gs` | `WEEKLY_44_V1` | `SEMANALES_URL` |
| Mensual (lubricantes) | `InventoryWebhookLubricantes.gs` | `LUBRICANTES_44_V1` | `MENSUALES_URL` |
| Barrido | `BarridoWebhook.gs` | 44 columnas | `BARRIDO_URL` |

Cíclicos y semanales usan el mismo código, pero cada uno tiene su propia dirección.

> [!warning] No publicar los otros scripts
> Los de la raíz de `integrations/apps-script/` y `produccion/InventoryWebhook.gs` (40 columnas) no son los vigentes. Los de la raíz rechazan la justificación posterior a un reconteo directo.

## Columnas A:K (iguales en ambos esquemas)

`A` SKU · `B` Código de barras · `C` Descripción · `D` Ubicación · `E` Ubicación 1 · `F` Ubicación 2 · `G` Sobrestock · `H` Almacén · `I` Clasificación ABC · `J` Unidad · `K` Costo unitario

`L` es **Stock Sistema** en ambos y los conteos y justificaciones no la reescriben.

## Cíclicos y semanales (`WEEKLY_44_V1`)

| Columnas | Contenido |
| --- | --- |
| M | Cantidad física final (último total + compensaciones) |
| N, O, P | Total, buen estado y mal estado del primer conteo |
| Q, R | Diferencia y costo del primer conteo |
| S, T | Fecha y responsable del conteo |
| U:Z | Justificación 1: fecha, estado, razón, comentario, responsable y cantidad |
| AA:AF | Reconteo 1: fecha, total, buen estado, mal estado, diferencia y costo |
| AG:AL | Justificación 2 |
| AM:AR | Reconteo 2 |

## Lubricantes (`LUBRICANTES_44_V1`)

| Columnas | Contenido |
| --- | --- |
| M | Diferencia final |
| N:T | Primer conteo |
| U:Z | Reconteo 1 |
| AA:AF | Justificación 1 |
| AG:AL | Reconteo 2 |
| AM:AR | Justificación final |

> [!important] Mismas letras, distinto contenido
> De la columna M en adelante los dos esquemas **no** coinciden. No copiar fórmulas ni filtros de uno al otro.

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

- [ ] Confirmar qué versión de cada script está publicada hoy.
- [ ] [[integrations/apps-script/README|La guía de integración]] describe el esquema anterior de 40 columnas.
