const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const contract = require('../src/services/inventoryContract');
const model = require('../src/services/inventorySheetModel');
const reliability = require('../src/services/counterReliability');
const config={inventoryTypes:['CICLICO','SEMANAL','MENSUAL','BARRIDO'],getCenterCode:c=>c,
  isSameCenter:(a,b)=>a===b,findCenter:code=>({code,name:'Centro'})};
const base={SKU:'X',Almacen:'RVO6',Ubicacion:'L1',Stock_Sistema:10,Costo_Unitario:5,
  Stock_Total:10,Stock_Buen_Estado:8,Mal_estado:2,Fecha_Ultimo_Conteo:'2026-10-20T10:00:00.000Z',Responsable:'Contador'};
const url='https://docs.google.com/spreadsheets/d/copy_5100/edit#gid=123';
function moduleAt(name,mocks){
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/services',name),'utf8'),{
    module,console,Date:mocks.__Date || Date,Map,Set,require:key=>Object.hasOwn(mocks,key)?mocks[key]:require(key)
  });return module.exports;
}
function sourceFixture({active=[],history=[],remote=[],read,clock=Date}={}) {
  const calls=[],files=new Map();
  active.forEach((r,i)=>files.set(`/inventories/${i}.json`,r));
  history.forEach((r,i)=>files.set(`/history/${i}.json`,r));
  const service=moduleAt('metricsSourceService.js',{
    __Date:clock,
    '../config':config,'./inventorySheetModel':model,'./counterReliability':reliability,'./reportBreakdown':require('../src/services/reportBreakdown'),
    './storagePath':{getHistoryDirectory:()=>'/history',getInventoriesDirectory:()=>'/inventories',
      listFiles:dir=>[...files.keys()].filter(f=>f.startsWith(dir+'/')).map(f=>path.posix.basename(f)),readJson:p=>files.get(p.replaceAll('\\','/'))},
    './snapshotService':{isSnapshotDeleted:r=>r?.deleted===true},
    './gasService':{extractSpreadsheetId:value=>(value.match(/\/d\/([^/]+)/)||[])[1],
      getHistoryFromGAS:async(type,center)=>{calls.push({kind:'history',type,center});return typeof remote==='function'?remote(type):remote;},
      readInventorySpreadsheet:async record=>{calls.push({kind:'read',record});return read?read(record):{
        headers:contract.columns,rows:[contract.columns.map(key=>base[key]??'')],gid:123,sheetName:'5100'};}}
  });return {service,calls};
}
function dashboard(source){return moduleAt('metricsService.js',{
  './metricsSourceService':source,'./inventoryContract':contract,'./counterReliability':reliability,'./reportBreakdown':require('../src/services/reportBreakdown'),'../config':config,
  './storagePath':{getInventoriesDirectory:()=>'/inventories',getHistoryDirectory:()=>'/history',getUsersFilePath:()=>'/users',readJson:()=>[]},
  './auditService':{getAuditLogs:()=>[],logAction(){}}
});}

test('verified closures return immediately while revalidation runs and forced invalidation bypasses them',async()=>{
  let now=Date.now(), release, count=0;
  class Clock extends Date { static now(){return now;} }
  const archived={inventoryId:'INV-CACHE',type:'CICLICO',center:'5100',spreadsheetUrl:url};
  const good={headers:contract.columns,rows:[contract.columns.map(k=>base[k]??'')],gid:123};
  const f=sourceFixture({clock:Clock,history:[archived],read:()=>{
    count++; return count===2 ? new Promise(resolve=>{release=resolve;}) : good;
  }});
  await f.service.load({type:'CICLICO',center:'5100'});
  now+=31000;
  const cached=await f.service.load({type:'CICLICO',center:'5100'});
  assert.equal(cached[0].sourceValidation.cached,true);
  assert.equal(cached[0].sourceValidation.refreshing,true);
  assert.equal(cached[0].items.length,1);
  assert.equal(count,2);
  f.service.invalidate();
  const direct=await f.service.load({type:'CICLICO',center:'5100'});
  assert.equal(direct[0].sourceValidation.cached,undefined);
  assert.equal(count,3);
  release(good);
});

test('failed background validation removes the verified closure and cache expires after five minutes',async()=>{
  let now=Date.now(), broken=false;
  class Clock extends Date { static now(){return now;} }
  const f=sourceFixture({clock:Clock,history:[{inventoryId:'INV-CACHE',type:'CICLICO',center:'5100',spreadsheetUrl:url}],
    read:()=>({headers:contract.columns,rows:[contract.columns.map(k=>({...base,Costo_Unitario:broken?-1:5})[k]??'')],gid:123})});
  await f.service.load({type:'CICLICO',center:'5100'});
  now+=31000; broken=true;
  const last=await f.service.load({type:'CICLICO',center:'5100'});
  assert.equal(last[0].sourceValidation.cached,true);
  // Flush background promises without waiting on real timers.
  for(let i=0;i<20;i++)await Promise.resolve();
  const invalid=await f.service.load({type:'CICLICO',center:'5100'});
  assert.equal(invalid[0].sourceValidation.status,'inconsistent');
  broken=false; f.service.invalidate();
  await f.service.load({type:'CICLICO',center:'5100'});
  now+=300001;
  const expired=await f.service.load({type:'CICLICO',center:'5100'});
  assert.equal(expired[0].sourceValidation.cached,undefined);
});

test('parent, history and child recount become one inventory with the exact final copy link',async()=>{
  const parent={id:'INV-5100-1',type:'CICLICO',center:'5100',status:'REVISADO',items:[base],spreadsheetUrl:url};
  const f=sourceFixture({active:[parent,{...parent,id:'REC-5100-1',parentInventoryId:parent.id}],
    history:[{...parent,inventoryId:parent.id,fileId:'copy_5100',isHistory:true}],
    remote:[{inventoryId:parent.id,fileId:'copy_5100',type:'CICLICO',center:'5100',spreadsheetUrl:url}]});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100'});
  assert.equal(metrics.availableInventories.length,1);assert.equal(metrics.summary.totalInventories,1);
  assert.equal(metrics.summary.totalItemsAudited,1);assert.equal(metrics.availableInventories[0].spreadsheetUrl,url);
  assert.equal(metrics.sourceDiagnostics[0].spreadsheetUrl,url);assert.equal(metrics.metricsComplete,true);
  assert.equal(f.calls.filter(call=>call.kind==='read').length,1);
  const selected=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100',inventoryId:'copy_5100'});
  assert.equal(selected.selectedInventory.spreadsheetUrl,url);assert.equal(selected.summary.totalInventories,1);
});

test('an orphan recount cannot generate metrics when the selector contains zero inventories',async()=>{
  const f=sourceFixture({active:[{id:'REC-5100-1',parentInventoryId:'INV-5100-1',type:'CICLICO',center:'5100',items:[base]}]});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100'});
  assert.equal(metrics.availableInventories.length,0);assert.equal(metrics.summary.totalInventories,0);
  assert.equal(metrics.summary.totalItemsAudited,0);assert.equal(metrics.metricsValid,false);assert.equal(metrics.metricsComplete,false);
});

test('an old closure can be discovered without a local JSON snapshot',async()=>{
  const f=sourceFixture({remote:[{fileId:'copy_5100',fileName:'Inventario_CICLICO_5100_FINAL_20261001_081711',
    type:'CICLICO',center:'5100',spreadsheetUrl:url,legacy:true}]});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100'});
  assert.equal(metrics.summary.totalInventories,1);assert.equal(metrics.metricsValid,true);
  assert.ok(metrics.sourceDiagnostics[0].warnings.some(w=>w.includes('sin manifiesto')));
});

test('corrupt archives remain listed with their link but do not enter metrics or exports',async()=>{
  for(const wrong of [{Costo_Unitario:-54541},{Stock_Buen_Estado:1900}]) {
    const f=sourceFixture({remote:[{fileId:'copy_5100',type:'CICLICO',center:'5100',spreadsheetUrl:url}],
      read:()=>({headers:contract.columns,rows:[contract.columns.map(key=>({...base,...wrong})[key]??'')],gid:123})});
    const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100'});
    assert.equal(metrics.availableInventories.length,1);assert.equal(metrics.summary.totalInventories,0);
    assert.equal(metrics.metricsValid,false);assert.equal(metrics.metricsComplete,false);
    assert.equal(metrics.sourceDiagnostics[0].status,'inconsistent');assert.equal(metrics.sourceDiagnostics[0].spreadsheetUrl,url);
  }
});

test('weekly source normalization preserves compensations and signed authorship by full item identity',async()=>{
  const evidence={version:1,drafts:{},signed:[],corrections:[],verifications:[]};
  const counted=contract.normalize({...base,Schema_Version:contract.weeklyVersion,Stock_Buen_Estado:8,Mal_estado:0,Stock_Total:8,
    Estado:'CUADRA',Cantidad_Justificada_1:2,Fecha_Primera_Justificacion:'2026-10-20T11:00:00.000Z',counterEvidence:evidence});
  const record={id:'INV-WEEKLY',type:'SEMANAL',center:'5100',status:'REVISADO',items:[counted],spreadsheetUrl:url};
  const f=sourceFixture({active:[record],read:()=>({headers:contract.weeklyHeaders,rows:[contract.weeklyColumns.map(k=>counted[k]??'')],
    schemaVersion:contract.weeklyVersion,gid:123})});
  const loaded=await f.service.load({type:'SEMANAL',center:'5100'});
  assert.equal(loaded[0].items[0].Cantidad_Fisica_Final,10);
  assert.equal(JSON.stringify(loaded[0].items[0].counterEvidence),JSON.stringify(evidence));
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'SEMANAL',center:'5100'});
  assert.equal(metrics.summary.eriItemInicial,80);assert.equal(metrics.summary.eriItemFinal,100);
});

test('recalculation re-reads the same archive without overwriting snapshots or using the master Sheet',async()=>{
  let stock=10;
  const f=sourceFixture({history:[{inventoryId:'INV',fileId:'copy_5100',type:'CICLICO',center:'5100',spreadsheetUrl:url}],
    read:()=>({headers:contract.columns,rows:[contract.columns.map(key=>({...base,Stock_Total:stock,Stock_Buen_Estado:stock-2})[key]??'')],gid:123})});
  const service=dashboard(f.service);
  assert.equal((await service.getDashboardMetrics({type:'CICLICO',center:'5100'})).summary.eriItemFinal,100);
  stock=8;
  const refreshed=await service.recalculateMetrics({type:'CICLICO',center:'5100'});
  assert.equal(refreshed.summary.eriItemFinal,80);assert.equal(refreshed.resyncedCount,1);
  assert.equal(f.calls.filter(call=>call.kind==='read').length,2);
  assert.ok(f.calls.filter(call=>call.kind==='read').every(call=>call.record.spreadsheetUrl===url));
});

test('failure discovering history is reported and a selected valid file still has verified metrics',async()=>{
  const f=sourceFixture({active:[{id:'INV',type:'CICLICO',center:'5100',status:'REVISADO',items:[base],spreadsheetUrl:url}],
    remote:()=>{throw new Error('Apps Script unavailable');}});
  const service=dashboard(f.service);
  const partial=await service.getDashboardMetrics({type:'CICLICO',center:'5100'});
  assert.equal(partial.metricsValid,true);assert.equal(partial.metricsComplete,false);
  assert.ok(partial.sourceDiagnostics.some(s=>s.issues?.includes('Apps Script unavailable')));
  const selected=await service.getDashboardMetrics({type:'CICLICO',center:'5100',inventoryId:'INV'});
  assert.equal(selected.metricsComplete,true);
});

test('different closures on the same day and with identical products are not merged',async()=>{
  const f=sourceFixture({remote:['first','second'].map(id=>({fileId:id,inventoryId:'INV-'+id,
    type:'CICLICO',center:'5100',closedAt:'2026-10-20T10:00:00.000Z',spreadsheetUrl:url.replace('copy_5100',id)}))});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100'});
  assert.equal(metrics.availableInventories.length,2);assert.equal(metrics.summary.totalInventories,2);
  assert.equal(new Set(metrics.sourceDiagnostics.map(s=>s.spreadsheetUrl)).size,2);
});

test('period filtering skips remote reads for archives outside the requested dates',async()=>{
  const f=sourceFixture({remote:[{fileId:'copy_5100',type:'CICLICO',center:'5100',spreadsheetUrl:url,closedAt:'2026-09-01T10:00:00.000Z'}]});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100',period:'PERSONALIZADO',
    startDate:'2026-10-01',endDate:'2026-10-20'});
  assert.equal(metrics.availableInventories.length,0);assert.equal(metrics.metricsValid,false);
  assert.equal(f.calls.filter(c=>c.kind==='read').length,0);
});

test('reopened inventories use current observations and retain the old copy as a previous closure',async()=>{
  const previous={inventoryId:'INV',fileId:'copy_5100',type:'CICLICO',center:'5100',spreadsheetUrl:url,items:[base],
    manifest:model.createManifest({id:'INV',center:'5100',type:'CICLICO',items:[base]})};
  const active={...previous,id:'INV',status:'EN_PROGRESO',reopenedAt:'2026-10-20T12:00:00.000Z',
    items:[{...base,Stock_Total:8,Stock_Buen_Estado:6}]};
  const f=sourceFixture({active:[active],history:[previous]});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100',inventoryId:'INV'});
  assert.equal(metrics.summary.eriItemFinal,80);
  assert.equal(metrics.selectedInventory.previousSpreadsheetUrl,url);
  assert.equal(metrics.selectedInventory.spreadsheetUrl,undefined);
  assert.equal(metrics.sourceDiagnostics[0].source,'LOCAL_ACTIVE');
  assert.equal(f.calls.filter(c=>c.kind==='read').length,0);
});

test('legacy manifests with explicit members compare against the real membership, with or without a hash',async()=>{
  const record={inventoryId:'INV',fileId:'copy_5100',type:'CICLICO',center:'5100',spreadsheetUrl:url};
  for(const withHash of [false,true]) {
    const manifest={...model.createManifest({...record,items:[base]}),members:[contract.member(base)]};
    if(!withHash)delete manifest.membershipHash;
    assert.deepEqual(model.validateManifest(manifest,record,[base]),[]);
    assert.ok(model.validateManifest({...manifest,members:['wrong member']},record,[base]).length>0);
    const f=sourceFixture({remote:[{...record,manifest}],read:()=>({headers:contract.columns,
      rows:[contract.columns.map(k=>base[k]??'')],manifest,gid:123})});
    const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100'});
    assert.equal(metrics.metricsComplete,true);assert.equal(metrics.summary.totalInventories,1);
  }
});

test('ordinary inventory saves invalidate calculations while preserving recent archive and history reads',async()=>{
  const f=sourceFixture({remote:[{fileId:'copy_5100',type:'CICLICO',center:'5100',spreadsheetUrl:url}]});
  const service=dashboard(f.service);
  await service.getDashboardMetrics({type:'CICLICO',center:'5100'});
  service.invalidateCache();
  await service.getDashboardMetrics({type:'CICLICO',center:'5100'});
  assert.equal(f.calls.filter(c=>c.kind==='history').length,1);
  assert.equal(f.calls.filter(c=>c.kind==='read').length,1);
  await service.recalculateMetrics({type:'CICLICO',center:'5100'});
  assert.equal(f.calls.filter(c=>c.kind==='read').length,2,'Explicit recalculation must revalidate Google data');
});

test('a filtered view reuses the already discovered global history',async()=>{
  const f=sourceFixture({remote:type=>type==='CICLICO'?[{fileId:'copy_5100',type,center:'5100',spreadsheetUrl:url}]:[]});
  await f.service.load({type:'TODOS',center:'TODOS'});
  await f.service.load({type:'CICLICO',center:'5100'});
  assert.equal(f.calls.filter(c=>c.kind==='history').length,4);
  assert.equal(f.calls.filter(c=>c.kind==='read').length,1);
});

test('slow files do not leave the remaining read slots idle and concurrent reads never exceed three',async()=>{
  let release,active=0,maximum=0;
  const blocked=new Promise(resolve=>{release=resolve;});
  const f=sourceFixture({remote:Array.from({length:5},(_,i)=>({fileId:'copy_'+i,type:'CICLICO',center:'5100',
    spreadsheetUrl:url.replace('copy_5100','copy_'+i)})),read:async record=>{
      active++;maximum=Math.max(maximum,active);
      if(record.driveFileId==='copy_0')await blocked;
      active--;
      return {headers:contract.columns,rows:[contract.columns.map(k=>base[k]??'')],gid:123};
    }});
  const loading=f.service.load({type:'CICLICO',center:'5100'});
  try {
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.calls.filter(c=>c.kind==='read').length,5,'Later files can finish while the first file is still blocked');
    assert.ok(maximum<=3);
  } finally {release();}
  assert.equal((await loading).length,5);
});

test('a week report also reads the previous closure of each center, and nothing older',async()=>{
  const closure=(center,number,closedAt,type='CICLICO')=>({inventoryId:`INV-${type}-${center}-${number}`,type,center,closedAt,
    spreadsheetUrl:`https://docs.google.com/spreadsheets/d/${type}_${center}_${number}/edit#gid=123`});
  const f=sourceFixture({history:[
    closure('5100',1,'2026-10-05T10:00:00.000Z'),
    // Week 2 was reclosed after week 3: the inventory number still decides which one came before.
    closure('5100',2,'2026-10-30T10:00:00.000Z'),
    closure('5100',3,'2026-10-20T10:00:00.000Z'),
    closure('5100',4,'2026-11-02T10:00:00.000Z'),
    closure('1120',1,'2026-10-05T10:00:00.000Z'),
    closure('1120',3,'2026-10-20T10:00:00.000Z'),
    closure('1120',4,'2026-11-02T10:00:00.000Z'),
    closure('1300',3,'2026-10-20T10:00:00.000Z'),
    closure('1300',4,'2026-11-02T10:00:00.000Z'),
    closure('5100',2,'2026-10-12T10:00:00.000Z','SEMANAL')
  ]});
  const loaded=await f.service.load({center:'TODOS',inventoryId:'GRUPO:4',type:'CICLICO'});
  const read=f.calls.filter(call=>call.kind==='read').map(call=>call.record.inventoryId).sort();
  assert.deepEqual(read,['INV-CICLICO-1120-1','INV-CICLICO-1120-4','INV-CICLICO-1300-4','INV-CICLICO-5100-2','INV-CICLICO-5100-4']);
  assert.equal(loaded.find(inv=>inv.inventoryId==='INV-CICLICO-5100-1').sourceValidation.status,'not_requested');
});

test('the week report compares each center with its previous inventory without changing the week figures',async()=>{
  const closure=(number,closedAt,physical)=>({inventoryId:`INV-CICLICO-5100-${number}`,type:'CICLICO',center:'5100',closedAt,
    spreadsheetUrl:`https://docs.google.com/spreadsheets/d/week_${number}/edit#gid=123`,physical});
  const counted=physical=>({...base,Stock_Total:physical,Stock_Buen_Estado:physical,Mal_estado:0});
  const f=sourceFixture({history:[closure(1,'2026-10-30T10:00:00.000Z'),closure(2,'2026-10-20T10:00:00.000Z')],read:record=>({
    headers:contract.columns,gid:123,sheetName:'5100',
    rows:[contract.columns.map(key=>counted(record.inventoryId.endsWith('-1')?5:10)[key]??'')]})});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'TODOS',inventoryId:'GRUPO:2'});
  const center=metrics.reportData.centers[0];
  assert.equal(center.inventories.length,1);assert.equal(center.units,10);assert.equal(center.unitsExact,10);
  assert.deepEqual(Array.from(center.history,entry=>entry.number),['1','2']);
  assert.equal(center.history[0].exactUnits,5);assert.equal(center.history[0].totalUnits,10);
  assert.equal(metrics.availableInventories.length,2);
});

test('a month groups closures by the date the inventory was created, not when it was closed',async()=>{
  const sheet=id=>`https://docs.google.com/spreadsheets/d/${id}/edit#gid=123`;
  const inv=(id,createdAt,closedAt)=>({id,inventoryId:id,type:'CICLICO',center:'5100',status:'REVISADO',name:id,createdAt,closedAt,spreadsheetUrl:sheet(id),
    items:[{...base}]});
  const f=sourceFixture({active:[
    inv('INV-CICLICO-5100-1','2026-09-12T15:00:00.000Z','2026-09-20T15:00:00.000Z'),
    inv('INV-CICLICO-5100-2','2026-10-30T15:00:00.000Z','2026-11-10T15:00:00.000Z'),
    inv('INV-CICLICO-5100-4','2026-11-01T02:00:00.000Z','2026-11-05T15:00:00.000Z'),
    inv('INV-CICLICO-5100-5','2026-11-06T15:00:00.000Z','2026-11-09T15:00:00.000Z')
  ]});
  const service=dashboard(f.service);
  const october=await service.getDashboardMetrics({period:'MES_ESPECIFICO',month:'2026-10'});
  // Created at 22:00 of October 31 in Bolivia: it is an October inventory, although UTC already says November.
  assert.deepEqual(Array.from(october.filteredInventories||october.reportData.centers[0].inventories,value=>value.id||value).sort(),['INV-CICLICO-5100-2','INV-CICLICO-5100-4']);
  assert.equal(october.filters.month,'2026-10');
  const november=await service.getDashboardMetrics({period:'MES_ESPECIFICO',month:'2026-11'});
  assert.deepEqual(Array.from(november.reportData.centers[0].inventories,value=>value.id||value),['INV-CICLICO-5100-5']);
  assert.deepEqual(Array.from(october.reportData.centers[0].history,entry=>entry.number),['1','2','4'],'the closure before the month is read to compare');
  const read=f.calls.filter(call=>call.kind==='read').map(call=>call.record.id);
  assert.equal(read.includes('INV-CICLICO-5100-1'),true);
});

test('a closure known only from Drive falls back to its closing date for the month',async()=>{
  const f=sourceFixture({remote:type=>type==='CICLICO'?[{fileId:'file-1',inventoryId:'INV-CICLICO-5100-9',fileName:'Final',type:'CICLICO',center:'5100',
    closedAt:'2026-08-20T15:00:00.000Z',spreadsheetUrl:url}]:[]});
  const loaded=await f.service.load({month:'2026-08'});
  assert.equal(loaded[0].creationDate,'2026-08-20T15:00:00.000Z');assert.equal(loaded[0].sourceValidation.status,'valid');
  const other=await f.service.load({month:'2026-09'});
  assert.equal(other[0].sourceValidation.status,'not_requested');
});

test('a closed inventory read from its final file keeps the name it was created with',async()=>{
  const closedCopy={inventoryId:'INV',fileId:'copy_5100',fileName:'Inventario_CICLICO_5100_FINAL_20261020_120000',type:'CICLICO',center:'5100',
    spreadsheetUrl:url,items:[base],manifest:model.createManifest({id:'INV',center:'5100',type:'CICLICO',items:[base]})};
  const local={...closedCopy,id:'INV',name:'CICLICO-5100-2026-10-20',status:'REVISADO',closedAt:'2026-10-20T12:00:00.000Z'};
  delete local.fileName;
  const f=sourceFixture({active:[local],history:[closedCopy]});
  const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100',inventoryId:'INV'});
  assert.equal(metrics.selectedInventory.inventoryName,'CICLICO-5100-2026-10-20');
});

test('the list of inventories to choose from reads no spreadsheet',async()=>{
  const f=sourceFixture({history:[{inventoryId:'INV-5100-1',type:'CICLICO',center:'5100',spreadsheetUrl:url}]});
  const list=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100',listOnly:true});
  assert.equal(list.availableInventories.length,1);
  assert.equal(list.summary,undefined);
  assert.equal(f.calls.filter(call=>call.kind==='read').length,0);
  const report=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100'});
  assert.equal(report.summary.totalInventories,1);
  assert.equal(f.calls.filter(call=>call.kind==='read').length,1);
});

test('the monthly selection lists its inventories without reading spreadsheets',async()=>{
  const f=sourceFixture({history:[{inventoryId:'INV-5100-1',type:'CICLICO',center:'5100',spreadsheetUrl:url,closedAt:'2026-10-20T12:00:00.000Z'}]});
  const month=await dashboard(f.service).getMonthlyReport({month:'2026-10',listOnly:true,includeExcluded:true});
  assert.equal(month.current.availableInventories.length,1);
  assert.equal(f.calls.filter(call=>call.kind==='read').length,0);
});

test('a hand-picked selection reads and consolidates only what was checked',async()=>{
  const closure=(number,day)=>({inventoryId:`INV-5100-${number}`,type:'CICLICO',center:'5100',closedAt:`2026-10-${day}T12:00:00.000Z`,
    spreadsheetUrl:`https://docs.google.com/spreadsheets/d/copy_${number}/edit#gid=123`});
  const f=sourceFixture({history:[closure(1,'05'),closure(2,'12'),closure(4,'19')]});
  for(const period of [{},{period:'MES_ESPECIFICO',month:'2026-10'}]){
    f.service.invalidate(); f.calls.length=0;
    const metrics=await dashboard(f.service).getDashboardMetrics({type:'CICLICO',center:'5100',inventoryIds:['INV-5100-1','INV-5100-4'],...period});
    assert.equal(metrics.summary.totalInventories,2);
    assert.equal(metrics.availableInventories.length,3,'the unchecked one can still be chosen again');
    assert.deepEqual(f.calls.filter(call=>call.kind==='read').map(call=>call.record.inventoryId).sort(),['INV-5100-1','INV-5100-4']);
  }
});
