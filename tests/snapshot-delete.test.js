const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const url = id => `https://docs.google.com/spreadsheets/d/${id}/edit#gid=1`;
const closure = (fileId, inventoryId) => ({ fileId, inventoryId, center: '1300', type: 'CICLICO',
  fileName: `Inventario_CICLICO_1300_FINAL_${fileId}`, spreadsheetUrl: url(fileId) });
const user = { username: 'alonso' };

function fixture({ history = [], tombstones = [] } = {}) {
  const files = new Map(history.map(record => [`/history/${record.fileId}.json`, record]));
  files.set('/data/deleted_snapshots.json', tombstones);
  const audits = [{ inventoryId: 'INV-CICLICO-1300-1' }, { inventoryId: 'INV-CICLICO-1300-10' }];
  files.set('/audit/audit-consolidated.json', audits);
  const storage = {
    getDataDirectory: () => '/data', getHistoryDirectory: () => '/history', getInventoriesDirectory: () => '/inventories',
    getTrashDirectory: () => '/trash', getAuditDirectory: () => '/audit',
    listFiles: dir => [...files.keys()].filter(file => file.startsWith(`${dir}/`)).map(file => path.posix.basename(file)),
    readJson: (file, fallback) => files.get(file.replaceAll('\\', '/')) ?? fallback,
    writeJson: (file, value) => files.set(file.replaceAll('\\', '/'), value),
    deleteFile: file => files.delete(file.replaceAll('\\', '/'))
  };
  const mocks = { fs: { existsSync: () => false }, path: path.posix, './storagePath': storage, '../config': {},
    './auditService': { logAction() {} }, './metricsService': {} };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/services/snapshotService.js'), 'utf8'),
    { module, console: { log() {}, warn() {} }, require: name => mocks[name] });
  return { service: module.exports, files, audits };
}

test('deleting one duplicate hides that file only', async () => {
  const f = fixture({ history: [closure('DUP', 'INV-CICLICO-1300-1'), closure('GOOD', 'INV-CICLICO-1300-1')] });
  await f.service.deleteSnapshot({ fileId: 'DUP', user });
  const hidden = record => f.service.isSnapshotDeleted(record);

  assert.equal(hidden(closure('DUP', 'INV-CICLICO-1300-1')), true);
  assert.equal(hidden({ fileId: 'DRIVE-FILE-DUP', inventoryId: 'INV-CICLICO-1300-1' }), true, 'the old alias of the same file');
  assert.equal(hidden('DUP.json'), true);
  assert.equal(hidden(closure('GOOD', 'INV-CICLICO-1300-1')), false);
  assert.equal(hidden(closure('OTHER', 'INV-CICLICO-1300-10')), false);
  assert.equal(hidden('INV-CICLICO-1300-1.json'), false);
  assert.equal(f.files.has('/history/DUP.json'), false);
  assert.equal(f.files.has('/history/GOOD.json'), true);
  assert.deepEqual(f.files.get('/audit/audit-consolidated.json'), f.audits, 'the audit trail is kept');
  assert.equal(f.service.isSnapshotDeleted({ inventoryId: 'INV-CICLICO-1300-1' }, { anyFile: true }), true, 'its ending stays used');
});

test('the app inventory is hidden only when it is the closure that was deleted', async () => {
  const f = fixture({ history: [closure('DUP', 'INV-CICLICO-1300-1')] });
  await f.service.deleteSnapshot({ fileId: 'DUP', user });
  const record = (status, fileId) => ({ id: 'INV-CICLICO-1300-1', status, driveFileId: fileId, spreadsheetUrl: url(fileId) });

  assert.equal(f.service.isSnapshotDeleted(record('REVISADO', 'DUP')), true);
  assert.equal(f.service.isSnapshotDeleted(record('REVISADO', 'GOOD')), false);
  assert.equal(f.service.isSnapshotDeleted(record('EN_PROGRESO', 'DUP')), false, 'reopened and being counted again');
});

test('deleting a second file keeps the first deletion', async () => {
  const f = fixture({ history: [closure('A', 'INV-CICLICO-1300-1'), closure('B', 'INV-CICLICO-1300-1')] });
  await f.service.deleteSnapshot({ fileId: 'A', user });
  await f.service.deleteSnapshot({ fileId: 'B', user });
  assert.equal(f.service.isSnapshotDeleted({ fileId: 'A' }), true);
  assert.equal(f.service.isSnapshotDeleted({ fileId: 'B' }), true);
});

test('earlier deletions still hide their inventory, never one whose number only starts alike', () => {
  const f = fixture({ tombstones: [{ fileId: 'OLD', inventoryId: 'INV-CICLICO-1300-1', fileName: 'OLD.xlsx', sheetId: '' }] });
  assert.equal(f.service.isSnapshotDeleted({ fileId: 'X', inventoryId: 'INV-CICLICO-1300-1' }), true);
  assert.equal(f.service.isSnapshotDeleted('INV-CICLICO-1300-1.json'), true);
  for (const number of ['10', '12']) {
    assert.equal(f.service.isSnapshotDeleted({ fileId: 'X', inventoryId: `INV-CICLICO-1300-${number}` }), false);
  }
});
