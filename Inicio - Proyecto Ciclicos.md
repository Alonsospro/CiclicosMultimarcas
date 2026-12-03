---
creado: 2026-12-02
tags: [proyecto, ciclicos, inventarios]
---

# Proyecto Cíclicos

Sistema de gestión de inventarios de NIBOL para **cíclicos, barrido, semanales y mensuales**.

## Piezas

| Parte | Dónde | Qué hace |
| --- | --- | --- |
| Servidor | `server.js`, `src/` | API en Node.js con Express |
| Interfaz | `public/` | Aplicación web de una sola página, en JavaScript |
| Datos | Firestore | Fuente principal de inventarios, usuarios, justificaciones, historial y auditoría |
| Hojas y fotos | Google Sheets y Drive, vía Apps Script | Conteos, cierres y evidencias |
| Pruebas | `tests/` | Usan servicios simulados |

Los JSON de `data/` son copias efímeras: no sirven para recuperar datos. Ver [[firestore-persistence]].

## Comandos

```powershell
npm start
```

```powershell
npm test
```

El puerto por defecto es 3000. `GET /api/health` indica si el servidor llega a Firestore.

## Flujo de un inventario

| Estado | Qué se puede hacer |
| --- | --- |
| `EN_PROGRESO` | Contar |
| `PENDIENTE_JUSTIFICACION` | Primera revisión, con el conteo firmado |
| `EN_RECONTEO` | Recontar; la segunda revisión está bloqueada |
| `RECONTEO_COMPLETADO` | Segunda revisión y, si hay NO CUADRA, segundo reconteo opcional |
| `REVISADO` | Consulta; para editar hay que reabrir |

En cíclicos, el encargado también puede habilitar el reconteo directo, sin justificación previa. Detalle en [[inventory-review-flow]].

## Esquemas de columnas

| Tipo | Esquema | Script de Apps Script en producción |
| --- | --- | --- |
| Cíclico | 44 columnas, desde el 2026-11-23 | `InventoryWebhookSemanales.gs` |
| Semanal | 44 columnas (`WEEKLY_44_V1`) | `InventoryWebhookSemanales.gs` |
| Mensual (lubricantes) | 44 columnas (`LUBRICANTES_44_V1`) | `InventoryWebhookLubricantes.gs` |
| Barrido | 44 columnas | `BarridoWebhook.gs` |

Los scripts están en `integrations/apps-script/produccion/`. El contrato compartido es `src/services/inventoryContract.js`; después de editarlo:

```powershell
node scripts/build-apps-script.cjs
```

## Publicación

- **App:** actualizar los archivos de `main` en AI Studio y volver a publicar (Cloud Run). Integrar un PR no publica por sí solo.
- **Apps Script:** pegar el script completo y crear una **nueva versión** de la implementación existente, para conservar la URL `/exec`.

## Centros

| Código | Nombre |
| --- | --- |
| 1120 | Volvo - Km 14 |
| 1160 | Av. Banzer 3er anillo |
| 1180 | Foton - Km 10 |
| 1300 | John Deere - Km 10 |
| 1310 | Sucursal Montero |
| 1340 | Sucursal Cuatro Cañadas |
| 1700 | Av. Grigota 3er anillo |
| 1800 | Express San Julián |
| 1820 | Express San Pedro |
| 2100 | Sucursal El Alto, La Paz |
| 2150 | Centro Foton El Alto, La Paz |
| 3100 | Sucursal Cochabamba |
| 3200 | Centro Foton Blanco Galindo |
| 5100 | Sucursal Tarija |

## Documentación del repositorio

- [[inventory-review-flow|Conteo, reconteo y justificaciones]]
- [[firestore-persistence|Persistencia en Cloud Run]]
- [[semanales-44-columnas|Semanales: 44 columnas y compensaciones]]
- [[cierres-y-fuentes-de-metricas|Cierres y fuentes de métricas]]
- [[confiabilidad-contadores-semanales|Confiabilidad de contadores]]
- [[integrations/apps-script/README|Integración con Google Sheets]]
- [[integrations/apps-script/produccion/README|Apps Script en producción]]
- [[FOTOS_JUSTIFICACIONES|Fotos de justificación]]
- [[METRICAS_LECTOR|Métricas como lector de Sheets]]

## Por revisar

- [ ] Algunos documentos todavía hablan de 40 o 43 columnas. Para lo vigente, guiarse por [[integrations/apps-script/produccion/README|Apps Script en producción]].
- [ ] `src/config/index.js` trae valores por defecto para el secreto de sesión y la clave de borrado. Confirmar que producción define `JWT_SECRET` y `ADMIN_DELETE_KEY`.
- [ ] Decidir si `.obsidian/` se agrega a `.gitignore`.
