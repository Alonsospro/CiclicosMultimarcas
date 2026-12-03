---
creado: 2026-12-03
tags: [ciclicos, flujo, inventarios]
---

# Flujo de conteo y reconteo

Regla vigente en **todos los tipos**: las diferencias del primer conteo se recuentan **antes** de justificarlas.

Hay diferencia cuando el total contado no coincide con el stock del sistema, o cuando hay unidades en mal estado.

## El camino normal

```mermaid
flowchart TD
  A[EN_PROGRESO: primer conteo] -->|Firmar| B[PENDIENTE_JUSTIFICACION]
  B -->|Sin diferencias| F[REVISADO: cerrado]
  B -->|Con diferencias: habilitar reconteo| C[EN_RECONTEO]
  C -->|Contar y firmar| D[RECONTEO_COMPLETADO]
  D -->|Justificar todo y cerrar| F
  D -->|Quedan NO CUADRA: segundo reconteo opcional| C
```

## Paso a paso

1. **Primer conteo.** El contador cuenta todos los ítems y firma. No se puede firmar con ítems pendientes.
2. **Habilitar reconteo.** Lo hace un administrador o el encargado del centro. Con diferencias, hasta entonces no se puede justificar, cerrar ni forzar el cierre.
3. **Reconteo.** El contador recuenta solo los ítems enviados, sin ver el stock del sistema, y firma.
4. **Justificación.** Se revisan todos los ítems del reconteo, también los que quedaron en cero diferencia.
5. **Segundo reconteo (opcional).** Solo para los ítems que quedaron NO CUADRA. Después hay que volver a justificarlos.
6. **Cierre.** Exige las revisiones completas y crea el archivo final en Drive.

## CUADRA y NO CUADRA

- **CUADRA:** la diferencia queda explicada por completo.
- **NO CUADRA:** queda una diferencia. Se puede indicar cuánta cantidad sí se justifica, sin pasar de la diferencia.
- Justificar toda la diferencia equivale a CUADRA.
- Faltantes y sobrantes no se compensan entre sí.
- Se puede cerrar con NO CUADRA como resultado final.

Algunos motivos exigen foto. No la piden: transferencia, balanceo, error de conteo, mal ubicado, error de typeo, sobrestock, empaque diferente, empaque similar, sin justificación y otro. Cualquier otro motivo la pide.

## Reabrir un inventario

Pueden hacerlo un administrador o el encargado del centro. Las explicaciones anteriores quedan como historial.

| Etapa | Cuándo sirve |
| --- | --- |
| Primer conteo | Solo si el inventario **no tuvo reconteo** |
| Reconteo 1 o 2 | Corregir cantidades de un inventario ya recontado |
| Justificación | Corregir explicaciones; se pueden elegir los códigos |

La primera justificación (sin reconteo) solo aparece al reabrir la justificación de un inventario antiguo, cerrado antes de esta regla.

## Funciones solo del usuario Alonso

- **Forzar el cierre** cuando faltan justificaciones, con conteo y reconteo firmados. Las que faltan se registran como NO CUADRA con razón `CIERRE FORZADO`.
- **Deshacer una reapertura** que no se usó: el inventario vuelve a su último cierre.

## Conteos y Google Sheets

El conteo se guarda primero en Firestore y llega a la hoja en lotes. Firmar y cerrar envían antes lo pendiente; si Google no lo recibe, la operación se detiene. Detalle en [[firestore-persistence]].

## Barrido

`BarridoWebhook.gs` no recibe justificaciones: en Barrido el script registra conteos y copia la pestaña al finalizar. Ver [[Apps Script y columnas]].

## Relacionado

- [[Inicio - Proyecto Ciclicos]]
- [[inventory-review-flow|Documento técnico del flujo]]
- [[Publicación]]

## Pendiente de actualizar en `docs/`

[[inventory-review-flow]] todavía describe la hoja de 40 columnas de cíclicos (sin columna de cantidad justificada, revisión nueva en AD-AH). Cíclicos usa hoy 44 columnas.
