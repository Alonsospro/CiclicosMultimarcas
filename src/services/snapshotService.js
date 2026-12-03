const fs = require('fs');
const path = require('path');
const storagePath = require('./storagePath');
const config = require('../config');
const auditService = require('./auditService');

function isAlonso(user) {
  if (!user) return false;
  if (user.isSuperadmin) return true;
  if (user.permissions && user.permissions.deleteSnapshots === true) return true;
  const u = String(user.username || user.usuario || '').toLowerCase().trim();
  const d = String(user.displayName || user.name || '').toLowerCase().trim();
  const email = String(user.email || '').toLowerCase().trim();
  return u === 'alonso' || d.includes('alonso') || email === 'alonsospro@gmail.com' || (user.isSuperadmin && u === 'alonso');
}

function extractSheetId(url) {
  if (!url) return '';
  const m = String(url).match(/\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : '';
}

// One identity per final file: its Drive id (with or without the old DRIVE-FILE- prefix) or its name.
// Always compared whole: INV-...-1 must never match INV-...-10.
const key = value => String(value || '').toLowerCase().trim().replace(/\.(json|xlsx|xls|csv)$/, '').replace(/^drive-file-/, '');
const CLOSED_STATUSES = ['REVISADO', 'FINALIZADO', 'COMPLETO', 'COMPLETADO', 'CERRADO', 'ARCHIVADO'];
// An inventory being counted again is not the closure that was deleted, even if it still links to it.
const isOpenRecord = item => !item.isHistory && !!item.status && !CLOSED_STATUSES.includes(String(item.status).toUpperCase());

class SnapshotService {
  constructor() {
    this.tombstoneFile = path.join(storagePath.getDataDirectory(), 'deleted_snapshots.json');
  }

  getTombstones() {
    return storagePath.readJson(this.tombstoneFile, []);
  }

  saveTombstones(list) {
    storagePath.writeJson(this.tombstoneFile, list);
  }

  // A deletion hides the chosen file only. `anyFile` also answers for the inventory it belonged to.
  // Deletions saved before that (no scope) keep hiding their whole inventory.
  isSnapshotDeleted(itemOrId, { anyFile = false } = {}) {
    if (!itemOrId) return false;
    const tombstones = this.getTombstones();
    if (!Array.isArray(tombstones) || tombstones.length === 0) return false;

    const item = typeof itemOrId === 'object' ? itemOrId : null;
    const values = item
      ? [item.id, item.fileId, item.inventoryId, item.fileName, item.driveFileId, extractSheetId(item.spreadsheetUrl || item.driveUrl)]
      : [itemOrId, extractSheetId(itemOrId)];
    const targets = new Set(values.map(key).filter(Boolean));
    const open = !!item && isOpenRecord(item);

    return tombstones.some(t => {
      const oneFile = t.scope === 'FILE';
      if (oneFile && open) return false;
      const names = [t.fileId, t.sheetId, t.fileName, ...(!oneFile || anyFile ? [t.inventoryId] : [])];
      return names.map(key).some(name => name && targets.has(name));
    });
  }

  async deleteSnapshot({ fileId, inventoryId, user, reason }) {
    if (!isAlonso(user)) {
      const err = new Error('Acceso denegado: Solo el perfil de usuario de Alonso tiene autorización para borrar snapshots y depurar cálculos.');
      err.status = 403;
      throw err;
    }

    if (!fileId) {
      const err = new Error('Identificador de snapshot requerido');
      err.status = 400;
      throw err;
    }

    const historyDir = storagePath.getHistoryDirectory();

    const cleanId = String(fileId).trim();
    const wanted = key(cleanId);

    // 1. The records of the chosen file only. Other closures of the same inventory stay.
    const records = storagePath.listFiles(historyDir).filter(f => f.endsWith('.json')).map(f => {
      const record = storagePath.readJson(path.join(historyDir, f), null);
      if (!record) return null;
      const sheetId = extractSheetId(record.spreadsheetUrl || record.driveUrl);
      return { path: path.join(historyDir, f), record, sheetId,
        keys: [f, record.fileId, record.driveFileId, record.fileName, sheetId].map(key).filter(Boolean) };
    }).filter(Boolean);
    const chosen = records.filter(entry => entry.keys.includes(wanted));
    // Local copies of one file can be saved under different names but share its spreadsheet.
    const sheets = new Set(chosen.map(entry => key(entry.sheetId)).filter(Boolean));
    const matched = records.filter(entry => chosen.includes(entry) || sheets.has(key(entry.sheetId)));
    const filesToDelete = matched.map(entry => entry.path);

    const first = field => matched.map(entry => entry.record[field]).find(Boolean) || null;
    const detectedInventoryId = first('inventoryId') || (inventoryId && key(inventoryId) !== wanted ? String(inventoryId) : null);
    const detectedFileName = first('fileName');
    const detectedSheetId = matched.map(entry => entry.sheetId).find(Boolean) || '';
    const detectedCenter = first('center') || 'GLOBAL';

    // 2. Register in persistent tombstone blacklist so GAS / Drive sync never resurrects it
    const tombstones = this.getTombstones();
    const newTombstone = {
      id: cleanId,
      scope: 'FILE',
      fileId: cleanId,
      inventoryId: detectedInventoryId || '',
      fileName: detectedFileName || `${cleanId}.xlsx`,
      sheetId: detectedSheetId || extractSheetId(cleanId) || '',
      center: detectedCenter,
      deletedBy: user.username || 'Alonso',
      deletedByEmail: user.email || 'alonsospro@gmail.com',
      deletedAt: new Date().toISOString(),
      reason: reason || 'Eliminado formalmente desde el perfil de Alonso'
    };

    const filteredTombstones = tombstones.filter(t => !(t.scope === 'FILE' && key(t.fileId) === wanted));
    filteredTombstones.push(newTombstone);
    this.saveTombstones(filteredTombstones);

    // 3. Delete all matching snapshot files in data/history
    for (const fp of filesToDelete) {
      storagePath.deleteFile(fp);
    }
    const directPath = path.join(historyDir, `${cleanId}.json`);
    if (fs.existsSync(directPath)) {
      storagePath.deleteFile(directPath);
    }

    // 4. Active inventories and the audit trail are preserved: other closures of the inventory may remain.

    // 6. Invalidate all metrics calculation caches so consolidated view is immediately clean
    const metricsService = require('./metricsService');
    if (metricsService && typeof metricsService.invalidateCache === 'function') {
      metricsService.invalidateCache();
    }
    if (metricsService && typeof metricsService.invalidateMetricsCache === 'function') {
      metricsService.invalidateMetricsCache();
    }

    // 7. Log snapshot deletion event in audit trail
    auditService.logAction({
      action: 'SNAPSHOT_DELETED',
      details: `Snapshot "${detectedFileName || cleanId}" (${detectedCenter}) quitado del historial y de las métricas.`,
      user: user.displayName || user.username || 'Alonso',
      center: detectedCenter,
      targetId: cleanId
    });

    console.log(`[snapshotService] ✅ Snapshot ${cleanId} ("${detectedFileName || cleanId}") eliminado por Alonso. Solo ese archivo.`);

    return {
      success: true,
      message: `Se quitó "${detectedFileName || cleanId}" del historial y de las métricas. Los demás cierres se mantienen.`,
      deletedSnapshot: {
        fileId: cleanId,
        fileName: detectedFileName || cleanId,
        inventoryId: detectedInventoryId,
        center: detectedCenter
      }
    };
  }
}

module.exports = new SnapshotService();
