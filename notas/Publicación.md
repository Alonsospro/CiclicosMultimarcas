---
creado: 2026-12-03
tags: [ciclicos, publicacion, despliegue]
---

# Publicación

Hay dos cosas que se publican por separado: la **app** y los **Apps Script**. Integrar un PR en `main` no publica ninguna.

## Antes de publicar

1. Las pruebas pasan:

```powershell
npm test
```

2. GitHub muestra en verde la comprobación `Inventory integration checks` (usa Node 22).
3. Si cambió `src/services/inventoryContract.js`, se ejecutó `node scripts/build-apps-script.cjs`.

## App (AI Studio → Cloud Run)

1. Actualizar en el proyecto de AI Studio **todos** los archivos de `main`, incluidos `package.json` y `package-lock.json`.
2. Volver a publicar.
3. Comprobar `GET /api/health`: debe devolver `storage: "firestore"` y la revisión nueva de Cloud Run.

GitHub y AI Studio no quedan sincronizados solos. Detalle en [[firestore-persistence]].

## Apps Script

Por cada proyecto que haya cambiado (ver [[Apps Script y columnas]]):

1. Pegar el archivo completo de `integrations/apps-script/produccion/`.
2. Guardar.
3. Implementar → Administrar implementaciones → editar → **Nueva versión**. Así se conserva la URL `/exec`.
4. En la hoja, usar **Verificar columnas**.

Si la app cambia lo que envía, hay que publicar app y scripts juntos.

> [!warning] Un script desactualizado puede pasar desapercibido
> Si el script publicado rechaza una justificación, la app la guarda igual y el error solo queda en el registro del servidor: la hoja se queda sin escribir. Después de publicar, justificar un ítem de prueba y mirar la hoja.

## Vercel

No es la publicación de la app. El repositorio tenía conectados dos proyectos de Vercel que crean vistas previas.

- [ ] Desconectarlos si nadie los usa: en cada proyecto, Settings → Git → Disconnect.

## Pendiente

- [ ] Confirmar que los Apps Script publicados son los actuales, para que la regla de reconteo escriba en las hojas.
- [ ] Anotar aquí la fecha y la revisión de cada publicación.

## Relacionado

- [[Inicio - Proyecto Ciclicos]]
- [[Flujo de conteo y reconteo]]
- [[integrations/apps-script/produccion/README|Apps Script en producción]]
