const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const contract = require('../src/services/inventoryContract');
const model = require('../src/services/inventorySheetModel');

const USER_LUBRICANTES_HEADER_CSV = 'Sku,Codigo de Barras,Descripcion,Ubicacion,Ubicación 1,Ubicación 2,Sobrestock,Almacen,CLasificacion ABC,Unidad,Costo Unitario,Stock Sistema,Diferencia Final,Total 1er Conteo,Conteo B/E,Conteo M/E,Diferencia,Costo Diferencia,Fecha Ultimo Conteo,Responsable Conteo,Fecha Reconteo 1,Total 1er Reconteo,Reconteo 1 B/E,Reconteo 1 M/E,Diferencia 1er Reconteo,Costo Diferencia 1er Reconteo,Fecha de Justificacion,Estado de Jutificacion,Razon Justificacion ,Comentario Justificacion ,Responsable Justificacion ,Cant. Justificada ,Fecha Reconteo 2,Total Reconteo 2,Reconteo B/E 2,Reconteo M/E 2,Diferencia Reconteo 2,Costo Diferencia Reconteo 2,Fecha de Justificacion Final,Estado de Jutificacion Final,Razon Justificacion  Final,Comentario Justificacion Final,Responsable Justificacion Final,Cant. Justificada Final';

// Loads the real gasService with the Apps Script transport replaced by a recorder.
// storagePath is stubbed so the test never loads the Firestore connection.
function gasService(reply = () => ({success:true})) {
  const file = name => path.join(__dirname, '../src/services', name + '.js');
  const service = file('gasService'), stubs = {[file('gasTransport')]:async (url, body) => { requests.push(body); return reply(body); },
    [file('storagePath')]:{}};
  const requests = [];
  delete require.cache[service];
  for (const [name, exports] of Object.entries(stubs)) require.cache[name] = {id:name, filename:name, loaded:true, exports};
  try { return {gas:require(service), requests}; }
  finally { for (const name of [service, ...Object.keys(stubs)]) delete require.cache[name]; }
}

function lubricantesFixture(script = 'InventoryWebhookLubricantes.gs') {
  const files = new Map(), books = new Map();
  let serial = 0;
  const iterator = values => { let i = 0; return {hasNext:() => i < values.length, next:() => values[i++]}; };
  const folder = {getId:() => 'FINALS', getName:() => 'Archivos Finales',
    getFiles:() => iterator([...files.values()].filter(f => !f.trashed && f.inFolder)),
    getFoldersByName:() => iterator([folder])};
  function sheet(name, id, grid = []) {
    const sh = {name, id, grid:grid.map(r => r.slice()), hidden:false,
      getName:() => sh.name, setName(v) { sh.name = v; return sh; }, getSheetId:() => id,
      getMaxRows:() => Math.max(100, sh.grid.length), getMaxColumns:() => 44,
      getLastRow() { let n = sh.grid.length; while (n && !sh.grid[n - 1].some(v => v !== '' && v !== null && v !== undefined)) n--; return n; },
      insertRowsAfter() {}, deleteColumns() {}, hideSheet() { sh.hidden = true; },
      getDataRange:() => ({getValues:() => sh.grid.map(r => r.slice())}),
      getRange(row, col, height = 1, width = 1) {
        const values = () => Array.from({length:height}, (_, i) => Array.from({length:width}, (_, j) => sh.grid[row - 1 + i]?.[col - 1 + j] ?? ''));
        return {getValues:values, getDisplayValues:() => values().map(r => r.map(String)), getValue:() => values()[0][0],
          setValue(v) { this.setValues([[v]]); }, setNumberFormat() {},
          setValues(rows) { rows.forEach((r, i) => { sh.grid[row - 1 + i] ||= []; r.forEach((v, j) => { sh.grid[row - 1 + i][col - 1 + j] = v; }); }); },
          clearContent() { for (let i = 0; i < height; i++) for (let j = 0; j < width; j++) if (sh.grid[row - 1 + i]) sh.grid[row - 1 + i][col - 1 + j] = ''; }};
      }};
    return sh;
  }
  function book(id, sheets) {
    const b = {id, sheets, getId:() => id, getSheets:() => b.sheets.slice(), getSpreadsheetTimeZone:() => 'America/La_Paz',
      getSheetByName:n => b.sheets.find(s => s.name === n) || null,
      deleteSheet(s) { b.sheets = b.sheets.filter(o => o !== s); },
      insertSheet(n) { const s = sheet(n, 1000 + (++serial)); b.sheets.push(s); return s; }};
    books.set(id, b); return b;
  }
  function file(id, name, inFolder) {
    const f = {id, name, description:'', inFolder, trashed:false,
      getId:() => id, getName:() => f.name, setName(v) { f.name = v; }, getUrl:() => `https://docs.google.com/spreadsheets/d/${id}/edit`,
      getDescription:() => f.description, setDescription(v) { f.description = v; }, isTrashed:() => f.trashed,
      setTrashed(v) { f.trashed = v; }, getParents:() => iterator(inFolder ? [folder] : []), getLastUpdated:() => new Date(),
      makeCopy(newName) {
        const copyId = 'final_' + (++serial), master = books.get(id);
        book(copyId, master.sheets.map(s => sheet(s.name, s.id, s.grid)));
        return file(copyId, newName, true);
      }};
    files.set(id, f); return f;
  }
  const context = vm.createContext({console, Date, JSON,
    Session:{getScriptTimeZone:() => 'America/La_Paz'},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'}, formatDate:() => '20261202_100000',
      computeDigest:(_a, v) => [...createHash('sha256').update(v).digest()]},
    SpreadsheetApp:{openById:id => books.get(id), flush() {}, getUi:() => ({alert() {}})},
    LockService:{getScriptLock:() => ({waitLock() {}, releaseLock() {}})},
    DriveApp:{getFileById:id => { const f = files.get(id); if (!f) throw new Error('No existe'); return f; }}});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../integrations/apps-script/produccion', script), 'utf8'), context);
  const headers = USER_LUBRICANTES_HEADER_CSV.split(',');
  const master = book('MASTER', [sheet('1300', 11, [headers]), sheet('BD_BASE', 12, [['x']])]);
  file('MASTER', 'MENSUALES NIBOL MULTIMARCAS', false);
  context.spreadsheet_ = () => master;
  context.getRootFolderForType_ = () => folder;
  context.getOrCreateFolder_ = () => folder;
  context.allowedRoots_ = () => ['FINALS'];
  context.belongsToRoot_ = () => true;
  context.savePhotoIfAny_ = () => null;
  return {context, files, books, master, sheet, book, file};
}

const lubricantesRow = contract.lubricantesColumns.map(key => ({SKU:'JD_TY26812', Descripcion:'ACEITE GL5', Ubicacion:'LUBRICANTE',
  Almacen:'CD01', Costo_Unitario:228.28, Stock_Sistema:219})[key] ?? '');

test('Mensual, Semanales and Cíclicos share the 44-column LUBRICANTES_44_V1 layout', () => {
  assert.equal(contract.usesWeeklySchema('MENSUAL'), true);
  assert.equal(contract.usesWeeklySchema('mensuales'), true);
  assert.equal(contract.usesWeeklySchema('SEMANAL'), true);
  assert.equal(contract.usesWeeklySchema('CICLICO'), true);
  assert.equal(contract.isWeeklyType('CICLICO'), false, 'Weekly-only rules stay for Semanales');
  assert.equal(contract.usesWeeklySchema('BARRIDO'), false);
  assert.equal(contract.isWeeklyType('MENSUAL'), false, 'Weekly-only rules stay for Semanales');
  assert.equal(contract.schemaVersionForType('MENSUAL'), contract.lubricantesVersion);
  assert.equal(contract.schemaVersionForType('MENSUALES'), contract.lubricantesVersion);
  assert.equal(contract.schemaVersionForType('SEMANAL'), contract.lubricantesVersion);
  assert.equal(contract.schemaVersionForType('CICLICO'), contract.lubricantesVersion);
  assert.equal(contract.schemaVersionForType('BARRIDO'), null);
  assert.equal(contract.lubricantesColumns.length, 44);
  assert.equal(contract.lubricantesHeaders.length, 44);
  assert.equal(new Set(contract.lubricantesColumns).size, 44);
  assert.equal(contract.lubricantesColumns[12], 'Diferencia_Neta_Final');
  assert.equal(contract.lubricantesColumns[20], 'Fecha_Reconteo');
  assert.equal(contract.lubricantesColumns[26], 'Fecha_Primera_Justificacion');
  assert.equal(contract.lubricantesColumns[32], 'Fecha_Reconteo_2');
  assert.equal(contract.lubricantesColumns[38], 'Fecha_Justificacion_2');
});

test('Lubricantes reads the center sheet with the 44 Lubricantes columns', async () => {
  const {gas} = gasService(() => ({success:true, schemaVersion:contract.lubricantesVersion, items:[lubricantesRow]}));
  const [item] = await gas.fetchProductsFromScript('MENSUAL', '1120');
  assert.equal(item.Schema_Version, contract.lubricantesVersion);
  assert.equal(item.Almacen, 'CD01');
  assert.equal(item.Stock_Sistema, 219);
});

test('an Apps Script that still answers with WEEKLY_44_V1 or 40 columns is refused', async () => {
  for (const type of ['MENSUAL', 'SEMANAL', 'CICLICO']) {
    const legacy = gasService(() => ({success:true, items:[]}));
    await assert.rejects(legacy.gas.fetchProductsFromScript(type, '1120'), /modelo mensual/);
    const oldWeekly = gasService(() => ({success:true, schemaVersion:contract.weeklyVersion, items:[]}));
    await assert.rejects(oldWeekly.gas.fetchProductsFromScript(type, '1120'), /modelo mensual/);
  }
});

test('Lubricantes writes declare LUBRICANTES_44_V1; so do Semanales and Cíclicos; Barrido declares none', async () => {
  const {gas, requests} = gasService();
  await gas.upsertCountToGAS('MENSUAL', {center:'1120', sku:'JD_TY26812', almacen:'CD01', location:'LUBRICANTE'});
  await gas.batchUpsertCountsToGAS('MENSUAL', {center:'1120', updates:[]});
  await gas.saveJustificationToGAS('MENSUAL', {center:'1120', sku:'JD_TY26812'});
  await gas.batchUpsertCountsToGAS('CICLICO', {center:'1120', updates:[]});
  await gas.upsertCountToGAS('BARRIDO', {center:'1120', sku:'X'});
  assert.deepEqual(requests.map(r => r.schemaVersion), [
    contract.lubricantesVersion,
    contract.lubricantesVersion,
    contract.lubricantesVersion,
    contract.lubricantesVersion,
    undefined
  ]);
});

test('InventoryWebhookLubricantes.gs validates the exact user headers, distributes BD_BASE, counts, justifies, and closes cleanly', () => {
  const f = lubricantesFixture();
  const base = f.master.getSheetByName('BD_BASE');
  base.grid = [
    ['codigo','descripcion','centro','almacen','Stock','Ubic','Valor','ClasificacionCentro','Sobrestock','Unidad'],
    ['JD_TY26812','ACEITE GL5','1300','CD01',10,'1A01001A01',50,'A','9Z99999Z99','GLN']
  ];
  f.context.distribuirBaseACentros();

  const readBefore = f.context.dispatchRead_({action:'getProducts', center:'1300'});
  assert.equal(readBefore.schemaVersion, contract.lubricantesVersion);
  assert.equal(readBefore.items.length, 1);
  assert.equal(readBefore.items[0].Sobrestock, '9Z99999Z99');
  assert.equal(readBefore.items[0].Stock_Sistema, 10);

  // 1er conteo: 8 B/E, 0 M/E -> Diferencia = -2, Diferencia Final (M) = -2
  const first = f.context.upsertCount_({
    schemaVersion:contract.lubricantesVersion, center:'1300', sku:'JD_TY26812', almacen:'CD01', location:'1A01001A01',
    stockBuenEstado:8, malEstado:0, fechaUltimoConteo:'2026-12-02T10:00:00.000Z', responsable:'Auxiliar'
  });
  const row1 = f.master.getSheetByName('1300').grid[1];
  assert.equal(row1[6], '9Z99999Z99', 'G: Sobrestock preserved');
  assert.equal(row1[11], 10, 'L: Stock Sistema preserved');
  assert.equal(row1[12], -2, 'M: Diferencia Final after 1er conteo');
  assert.equal(row1[13], 8, 'N: Total 1er Conteo');
  assert.equal(row1[16], -2, 'Q: Diferencia');
  assert.equal(first.item.Cantidad_Fisica_Final, 8);

  // Reconteo 1 (U:Z): 9 B/E -> Diferencia 1er Reconteo (Y) = -1, Diferencia Final (M) = -1
  f.context.upsertCount_({
    schemaVersion:contract.lubricantesVersion, center:'1300', sku:'JD_TY26812', almacen:'CD01', location:'1A01001A01',
    isReconteo:true, reconteo:9, malestadoReconteo:0, fechaReconteo:'2026-12-02T11:00:00.000Z'
  });
  const row2 = f.master.getSheetByName('1300').grid[1];
  assert.equal(row2[21], 9, 'V: Total 1er Reconteo');
  assert.equal(row2[24], -1, 'Y: Diferencia 1er Reconteo');
  assert.equal(row2[12], -1, 'M: Diferencia Final after reconteo 1');

  // Justificacion Final (AM:AR): CUADRA (+1) -> Diferencia Final (M) = 0, Stock Sistema (L) = 10
  const just2 = f.context.upsertCount_({
    schemaVersion:contract.lubricantesVersion, action:'saveJustification', center:'1300',
    sku:'JD_TY26812', almacen:'CD01', location:'1A01001A01', round:2, corroboracion:'CUADRA',
    fecha:'2026-12-02T12:00:00.000Z', comentarioJustificacion:'Despacho facturado', reviewedBy:'Encargado',
    workflow:{version:1, status:'RECONTEO_COMPLETADO', round:2, countStage:1}
  });
  const row3 = f.master.getSheetByName('1300').grid[1];
  assert.equal(row3[39], 'CUADRA', 'AN: Estado de Jutificacion Final');
  assert.equal(row3[43], 1, 'AR: Cant. Justificada Final');
  assert.equal(row3[11], 10, 'L: Stock Sistema never modified');
  assert.equal(row3[12], 0, 'M: Diferencia Final reconciled to 0');
  assert.equal(just2.item.Cantidad_Fisica_Final, 10);

  // Cierre y lectura de archivo final (incluyendo inventorySheetModel)
  const closed = f.context.createFinalFile_({
    type:'MENSUAL', center:'1300', operationId:'CLOSE-LUB-1', schemaVersion:contract.lubricantesVersion,
    driveRecord:{inventoryId:'INV-MENSUAL-1300-5', items:[just2.item], justifications:[]}
  });
  const read = f.context.readFinalInventory_({spreadsheetId:closed.fileId, center:'1300'});
  assert.equal(read.schemaVersion, contract.lubricantesVersion);
  const parsed = model.normalizeTable(Array.from(read.headers), Array.from(read.rows, r => Array.from(r)), read.schemaVersion);
  assert.equal(parsed[0].Schema_Version, contract.lubricantesVersion);
  assert.equal(parsed[0].Cantidad_Fisica_Final, 10);
  assert.equal(parsed[0].Diferencia_Neta_Final, 0);
  assert.equal(parsed[0].Diferencia_Final, -1);
  assert.equal(parsed[0].Cantidad_Justificada_2, 1);
});

for (const script of ['InventoryWebhookLubricantes.gs', 'InventoryWebhookSemanales.gs'])
test(`${script} still reads historical WEEKLY_44_V1 closures in Drive without header errors`, () => {
  const f = lubricantesFixture(script);
  const weeklyItem = contract.normalize({
    Schema_Version:contract.weeklyVersion, SKU:'JD_OLD', Almacen:'CD01', Ubicacion:'1A01001A01',
    Stock_Sistema:5, Costo_Unitario:10, Stock_Buen_Estado:5, Mal_estado:0, Fecha_Ultimo_Conteo:'2026-11-15T10:00:00.000Z'
  });
  const manifest = {
    version:2, schemaVersion:contract.weeklyVersion, inventoryId:'INV-MENSUAL-1300-1',
    operationId:'OLD-OP', center:'1300', type:'MENSUAL', gid:55, sheetName:'1300',
    closedAt:'2026-11-15T12:00:00.000Z', itemCount:1, skuCount:1,
    members:[contract.member(weeklyItem)]
  };
  const oldCenter = f.sheet('1300', 55, [
    contract.weeklyHeaders.slice(),
    contract.weeklyColumns.map(k => weeklyItem[k] ?? '')
  ]);
  const oldMeta = f.sheet('__INVENTORY_MANIFEST', 56, [
    [JSON.stringify({...manifest, members:undefined})],
    [manifest.members[0]]
  ]);
  f.book('OLD_LUB_FILE', [oldCenter, oldMeta]);
  f.file('OLD_LUB_FILE', 'Inventario_MENSUAL_1300_FINAL_20261115', true);

  const read = f.context.readFinalInventory_({spreadsheetId:'OLD_LUB_FILE', center:'1300'});
  assert.equal(read.schemaVersion, contract.weeklyVersion);
  const [normalized] = model.normalizeTable(Array.from(read.headers), Array.from(read.rows, r => Array.from(r)), read.schemaVersion);
  assert.equal(normalized.SKU, 'JD_OLD');
  assert.equal(normalized.Cantidad_Fisica_Final, 5);
});
