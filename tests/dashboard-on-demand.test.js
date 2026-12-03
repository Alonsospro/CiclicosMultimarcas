const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function fixture() {
  const calls = [], elements = new Map();
  const context = vm.createContext({ console, setTimeout: () => {},
    document: { getElementById: id => elements.get(id) || null, querySelectorAll: () => [] },
    window: { Auth: { currentUser: { username: 'a', role: 'ADMIN', center: '1120' }, sessionVersion: 1 }, Toast: { warning() {}, danger() {}, success() {} } } });
  context.window.API = {
    getDashboardMetrics: async params => { calls.push({ ...params }); return { availableInventories: [] }; },
    getAuditLogs: async () => ({ logs: [] })
  };
  vm.runInContext(read('public/js/views/dashboardView.js'), context);
  const view = context.window.DashboardView;
  view.updateInventoryDropdown = () => {};
  view.updateInventoryNumberDropdown = () => {};
  return { view, calls, context };
}

test('entering the dashboard or changing a filter only asks for the list of choices', async () => {
  const { view, calls } = fixture();
  await view.open();
  await view.onFiltersChanged();
  assert.equal(calls.length, 2);
  assert.ok(calls.every(params => params.listOnly === 'true' && params.inventoryId === 'TODOS'));
});

test('returning keeps the report already on screen, but never for another session', async () => {
  const { view, calls, context } = fixture();
  await view.open();
  view.currentData = { summary: {} };
  await view.open();
  assert.equal(calls.length, 1);
  context.window.Auth.sessionVersion = 2;
  await view.open();
  assert.equal(view.currentData, null);
  assert.equal(calls.length, 2);
});

test('the router opens the dashboard without loading a report, and deletions do not reload it', () => {
  assert.match(read('public/js/app.js'), /case 'dashboard':\s+window\.DashboardView\.open\(\);/);
  for (const file of ['public/js/views/historyView.js', 'public/js/components/snapshotManagerModal.js']) {
    assert.doesNotMatch(read(file), /DashboardView\??\.loadDashboard/);
  }
});

test('closures with the same number or the same lines are only flagged as possible duplicates', () => {
  const { view } = fixture();
  const inv = (id, groupId, membershipHash, extra = {}) => ({ id, center: '1120', type: 'CICLICO', groupId, membershipHash, isHistory: true, ...extra });
  const notes = view.duplicateNotes([inv('A-1', '1', 'x'), inv('B-1', '1', 'y'), inv('C-2', '2', 'y'), inv('D-3', '3', 'z'),
    inv('E-3', '3', 'z', { isHistory: false, status: 'EN_PROGRESO' }), inv('F-3', '3', 'w', { center: '1300' })]);
  assert.deepEqual([...notes.keys()].sort(), ['A-1', 'B-1', 'C-2']);
  assert.equal(notes.get('B-1').length, 2);
});

test('a picked selection travels with the request, and changing filters drops it', async () => {
  const { view, calls } = fixture();
  view.setSelection(['A-1']);
  assert.equal(view.filterParams().inventoryIds, '["A-1"]');
  await view.onFiltersChanged();
  assert.equal(view.selection, null);
  assert.equal(calls[0].inventoryIds, undefined);
});

test('deleting two selected copies of one inventory deletes both files', async () => {
  const deleted = [];
  const context = vm.createContext({ console, confirm: () => true, localStorage: { removeItem() {} },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {} },
    window: { Auth: { isAlonso: () => true }, Toast: { success() {}, warning() {}, danger() {} },
      API: { deleteSnapshot: async fileId => { deleted.push(fileId); return {}; } } } });
  vm.runInContext(read('public/js/components/snapshotManagerModal.js'), context);
  const manager = context.window.SnapshotManagerModal;
  manager.loadSnapshots = async () => {};
  manager.snapshots = [{ fileId: 'F1', inventoryId: 'INV-1' }, { fileId: 'F2', inventoryId: 'INV-1' }, { fileId: 'F3', inventoryId: 'INV-2' }];
  manager.selectedFileIds = new Set(['F1', 'F2']);
  await manager.deleteSelectedSnapshots();
  assert.deepEqual(deleted, ['F1', 'F2']);
});

test('the reports tab asks for nothing until "Ver periodos", and filters drop the list', async () => {
  const calls = [];
  const context = vm.createContext({ console,
    document: { getElementById: () => null, querySelectorAll: () => [] },
    window: { Auth: { currentUser: { username: 'a', role: 'ADMIN', center: '1120' }, sessionVersion: 1 },
      API: { getReportCatalog: async () => { calls.push('catalog'); return { SEMANAL: [] }; }, getReportLog: async () => { calls.push('log'); return { log: [] }; } } } });
  vm.runInContext(read('public/js/views/reportsView.js'), context);
  const view = context.window.ReportsView;
  view.enter();
  view.enter();
  assert.deepEqual(calls, []);
  await view.load();
  assert.deepEqual(calls, ['catalog']);
  view.enter();
  assert.ok(view.catalog, 'returning keeps the list already asked for');
  view.reset();
  assert.equal(view.catalog, null);
  assert.deepEqual(calls, ['catalog']);
  assert.match(read('public/js/app.js'), /case 'reports':\s+window\.ReportsView\.enter\(\);/);
});

test('the progress tab asks for nothing until "Ver avance", and a late answer is dropped', async () => {
  const calls = [];
  let answer;
  const context = vm.createContext({ console, Option: function () {},
    document: { getElementById: () => null },
    window: { Auth: { currentUser: { username: 'a', center: '1120' }, sessionVersion: 1, canViewProgress: () => true },
      API: { getInventoryTracking: () => { calls.push('tracking'); return new Promise(resolve => { answer = resolve; }); } } } });
  vm.runInContext(read('public/js/views/progressView.js'), context);
  const view = context.window.ProgressView;
  view.enter();
  view.enter();
  view.render();
  assert.equal(calls.length, 0);

  const first = view.load();
  answer({ groups: [{ inventories: [] }] });
  await first;
  view.enter();
  assert.equal(view.loaded, true, 'returning keeps what was already asked for');
  assert.equal(calls.length, 1);

  const late = view.load(true);
  view.reset();
  answer({ groups: [{ inventories: [] }] });
  await late;
  assert.equal(view.loaded, false);
  assert.equal(view.groups.length, 0);
  assert.equal(view.loading, false);
  assert.match(read('public/js/app.js'), /case 'progress':\s+window\.ProgressView\.enter\(\);/);
});
