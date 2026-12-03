/**
 * SEMANALES y CÍCLICOS: modelo mensual de 44 columnas A:AR, el mismo de Lubricantes.
 * El contrato se sincroniza con scripts/build-apps-script.cjs.
 * Pegar el archivo completo en los proyectos Apps Script de SEMANALES y de CICLICOS NIBOL MULTIMARCAS.
 * Una sola vez por hoja: menú 📦 Inventarios → Reordenar columnas al modelo mensual.
 * G: ubicación de sobrestock (se conserva; no cuenta para el ERU).
 * L: Stock Sistema, punto de partida inmutable.
 * M: Diferencia Final = (último total físico + compensaciones vigentes) - Stock Sistema.
 * N:T = 1er Conteo; U:Z = Reconteo 1; AA:AF = Justificación 1; AG:AL = Reconteo 2; AM:AR = Justificación Final.
 */

const SHEET_LAYOUT = 'LUBRICANTES_44_V1';

const CFG = {
  defaultCenterIfMissing: '1120',
  defaultSheetName: 'Inventario',
  headerRow: 1,
  dataStartRow: 2,
  // Carpetas existentes proporcionadas para evidencias; cada una contiene fecha/centro.
  photoRoots: {
    malestado: '1q0rRvFpiFXDlXuX97odyz-bVcGZIxwEm',
    justificaciones: '1tBlqX8MXyfD6SjQ6aLoViCDqYd_8MK54'
  },
  // Configurar ROOT_CICLICO, ROOT_SEMANAL, etc. en propiedades.
  driveRoots: {}
};

const LEGACY_COL = {
  SKU: 1,                           // A (1)
  Codigo_Barras: 2,                 // B (2)
  Descripcion: 3,                   // C (3)
  Ubicacion: 4,                     // D (4)
  Ubicacion_1: 5,                   // E (5)
  Ubicacion_2: 6,                   // F (6)
  Almacen: 7,                       // G (7)
  Clasificacion_ABC: 8,             // H (8)
  Unidad: 9,                        // I (9)
  Costo_Unitario: 10,               // J (10)
  Stock_Sistema: 11,                // K (11)
  Stock_Total: 12,                  // L (12) STOCK TOTAL
  Stock_Fisico: 12,                 // L (12) alias para compatibilidad interna
  Stock_Buen_Estado: 13,            // M (13) stock B/E (BUEN ESTADO PRIMER CONTEO)
  Mal_estado: 14,                   // N (14) stock M/E (MAL ESTADO PRIMER CONTEO)
  Diferencia: 15,                   // O (15) Diferencia
  Costo_Diferencia: 16,             // P (16) Costo_Diferencia
  Fecha_Ultimo_Conteo: 17,          // Q (17) Fecha_Ultimo_Conteo
  Responsable: 18,                  // R (18) Responsable
  Fecha_Primera_Justificacion: 19,  // S (19) FECHA PRIMERA JUSTIFICACION
  Estado: 20,                       // T (20) Estado
  Razon: 21,                        // U (21) Razón
  Comentario_Justificacion: 22,     // V (22) Comentario Justificacion
  Responsable_Justificacion: 23,    // W (23) RESPONSABLE JUSTIFICACION
  Fecha_Reconteo: 24,               // X (24) Fecha reconteo
  Stock_Total_Reconteo: 25,         // Y (25) stock total reconteo
  Reconteo: 26,                     // Z (26) RECONTEO (BUEN ESTADO PRIMER RECONTEO)
  Malestado_Reconteo: 27,           // AA (27) MALESTADO RECONTEO (MAL ESTADO PRIMER RECONTEO)
  Diferencia_Final: 28,             // AB (28) Diferencia Final
  Costo_Diferencia_Final: 29,       // AC (29) Costo Diferencia Final
  Fecha_Justificacion_2: 30,        // AD (30) FECHA JUSTIFICACION 2
  Estado_Justificacion_2: 31,       // AE (31) ESTADO JUSTIFICACION 2
  Razon_Justificacion_2: 32,        // AF (32) RazónJUSTIFICACION 2
  Comentario_Justificacion_2: 33,   // AG (33) Comentario JustificaciON 2
  Responsable_Justificacion_2: 34,  // AH (34) RESPONSABLE JUSTIFICACION 2
  Fecha_Reconteo_2: 35,             // AI (35) Fecha reconteo 2
  Stock_Total_Reconteo_2: 36,       // AJ (36) stock total reconteo 2
  Reconteo_2: 37,                   // AK (37) RECONTEO 2 (BUEN ESTADO SEGUNDO RECONTEO)
  Malestado_Reconteo_2: 38,         // AL (38) MALESTADO RECONTEO 2 (MAL ESTADO SEGUNDO RECONTEO)
  Diferencia_Final_2: 39,           // AM (39) Diferencia Final 2
  Costo_Diferencia_Final_2: 40       // AN (40) Costo Diferencia Final 2
};

const LEGACY_HEADERS = [
  'SKU',                          // A (1)
  'Codigo_Barras',                // B (2)
  'Descripcion',                  // C (3)
  'Ubicación',                    // D (4)
  'Ubicación 1',                  // E (5)
  'Ubicación 2',                  // F (6)
  'Almacen',                      // G (7)
  'Clasificacion_ABC',            // H (8)
  'Unidad',                       // I (9)
  'Costo_Unitario',               // J (10)
  'Stock_Sistema',                // K (11)
  'STOCK TOTAL',                  // L (12)
  'stock B/E',                    // M (13)
  'stock M/E',                    // N (14)
  'Diferencia',                   // O (15)
  'Costo_Diferencia',             // P (16)
  'Fecha_Ultimo_Conteo',          // Q (17)
  'Responsable',                  // R (18)
  'FECHA PRIMERA JUSTIFICACION',  // S (19)
  'Estado',                       // T (20)
  'Razón',                        // U (21)
  'Comentario Justificacion',     // V (22)
  'RESPONSABLE JUSTIFICACION',    // W (23)
  'Fecha reconteo',               // X (24)
  'stock total reconteo',         // Y (25)
  'RECONTEO',                     // Z (26)
  'MALESTADO RECONTEO',           // AA (27)
  'Diferencia Final',             // AB (28)
  'Costo Diferencia Final',       // AC (29)
  'FECHA JUSTIFICACION 2',        // AD (30)
  'ESTADO JUSTIFICACION 2',       // AE (31)
  'RazónJUSTIFICACION 2',         // AF (32)
  'Comentario JustificaciON 2',   // AG (33)
  'RESPONSABLE JUSTIFICACION 2',  // AH (34)
  'Fecha reconteo 2',             // AI (35)
  'stock total reconteo 2',       // AJ (36)
  'RECONTEO 2',                   // AK (37)
  'MALESTADO RECONTEO 2',         // AL (38)
  'Diferencia Final 2',           // AM (39)
  'Costo Diferencia Final 2'      // AN (40)
];

// Canonical quantities: Stock_Fisico is GOOD stock; Stock_Total includes damaged stock.
const InventoryContract = (() => {
  const columns = ["SKU","Codigo_Barras","Descripcion","Ubicacion","Ubicacion_1","Ubicacion_2","Almacen","Clasificacion_ABC","Unidad","Costo_Unitario","Stock_Sistema","Stock_Total","Stock_Buen_Estado","Mal_estado","Diferencia","Costo_Diferencia","Fecha_Ultimo_Conteo","Responsable","Fecha_Primera_Justificacion","Estado","Razon","Comentario_Justificacion","Responsable_Justificacion","Fecha_Reconteo","Stock_Total_Reconteo","Reconteo","Malestado_Reconteo","Diferencia_Final","Costo_Diferencia_Final","Fecha_Justificacion_2","Estado_Justificacion_2","Razon_Justificacion_2","Comentario_Justificacion_2","Responsable_Justificacion_2","Fecha_Reconteo_2","Stock_Total_Reconteo_2","Reconteo_2","Malestado_Reconteo_2","Diferencia_Final_2","Costo_Diferencia_Final_2"];
  const has = v => v !== undefined && v !== null && String(v).trim() !== '';
  // 44-column sheets (A:AR): G holds the overstock location and L the system stock as the
  // immutable starting point. weeklyColumns is the previous order (M = final physical quantity),
  // kept to read the closures and rows written with it.
  const weeklyVersion = 'WEEKLY_44_V1';
  const lubricantesVersion = 'LUBRICANTES_44_V1';
  const weeklyVersions = [weeklyVersion, 'WEEKLY_43_V1', lubricantesVersion];
  const weeklyColumns = [...columns.slice(0,6), 'Sobrestock', ...columns.slice(6,11), 'Cantidad_Fisica_Final', ...columns.slice(11,23),
    'Cantidad_Justificada_1', ...columns.slice(23,34), 'Cantidad_Justificada_2', ...columns.slice(34)];
  const weeklyMasterColumns = weeklyColumns.slice(0, weeklyColumns.indexOf('Stock_Sistema') + 1);
  const weeklyHeaders = ['Sku','Codigo de Barras','Descripcion','Ubicacion','Ubicación 1','Ubicación 2','Sobrestock','Almacen',
    'CLasificacion ABC','Unidad','Costo Unitario','Stock Sistema','Cantidad Fisica Final','Total Conteo','Conteo B/E',
    'Conteo M/E','Diferencia','Costo Diferencia','Fecha Ultimo Conteo','Responsable Conteo','Fech. Primera Justificacion',
    'Estado','Razón','Comentario Justificación','Responsable Justificación','Cant. Justificada 1','Fecha Reconteo 1',
    'Total Reconteo 1','Reconteo B/E 1','Reconteo M/E 1','Diferencia Reconteo 1','Costo Diferencia Reconteo 1',
    'Fecha de Justificacion 2','Estado de Jutificacion 2','Razon Justificacion 2','Comentario Justificacion 2',
    'Responsable Justificacion 2','Cant. Justificada 2','Fecha Reconteo 2','Total Reconteo 2','Reconteo B/E 2',
    'Reconteo M/E 2','Diferencia Reconteo 2','Costo Diferencia Reconteo 2'];
  // Current model for Mensual (lubricantes), Semanal and Cíclico: M holds the reconciled net difference (Diferencia Final),
  // followed by 1er Conteo (N:T), Reconteo 1 (U:Z), Justificación 1 (AA:AF), Reconteo 2 (AG:AL) and Justificación Final (AM:AR).
  const lubricantesColumns = [
    ...weeklyMasterColumns,
    'Diferencia_Neta_Final',
    ...columns.slice(11,18),
    ...columns.slice(23,29),
    ...columns.slice(18,23), 'Cantidad_Justificada_1',
    ...columns.slice(34,40),
    ...columns.slice(29,34), 'Cantidad_Justificada_2'
  ];
  const lubricantesHeaders = ['Sku','Codigo de Barras','Descripcion','Ubicacion','Ubicación 1','Ubicación 2','Sobrestock','Almacen',
    'CLasificacion ABC','Unidad','Costo Unitario','Stock Sistema','Diferencia Final','Total 1er Conteo','Conteo B/E',
    'Conteo M/E','Diferencia','Costo Diferencia','Fecha Ultimo Conteo','Responsable Conteo','Fecha Reconteo 1',
    'Total 1er Reconteo','Reconteo 1 B/E','Reconteo 1 M/E','Diferencia 1er Reconteo','Costo Diferencia 1er Reconteo',
    'Fecha de Justificacion','Estado de Jutificacion','Razon Justificacion','Comentario Justificacion',
    'Responsable Justificacion','Cant. Justificada','Fecha Reconteo 2','Total Reconteo 2','Reconteo B/E 2',
    'Reconteo M/E 2','Diferencia Reconteo 2','Costo Diferencia Reconteo 2','Fecha de Justificacion Final',
    'Estado de Jutificacion Final','Razon Justificacion Final','Comentario Justificacion Final',
    'Responsable Justificacion Final','Cant. Justificada Final'];
  const isWeekly = r => weeklyVersions.includes(r?.Schema_Version);
  const isWeeklyLayout = layout => weeklyVersions.includes(layout);
  const isWeeklyType = type => ['SEMANAL','SEMANALES'].includes(String(type || '').trim().toUpperCase());
  const isLubricantesType = type => ['MENSUAL','MENSUALES'].includes(String(type || '').trim().toUpperCase());
  // Semanal, Mensual (lubricantes) and Cíclico share one 44-column model; old closures keep their own layout.
  const usesWeeklySchema = type => isWeeklyType(type) || isLubricantesType(type) || ['CICLICO','CICLICOS'].includes(String(type || '').trim().toUpperCase());
  const schemaVersionForType = type => usesWeeklySchema(type) ? lubricantesVersion : null;
  const columnsForSchema = schema => schema === lubricantesVersion ? lubricantesColumns : (weeklyVersions.includes(schema) ? weeklyColumns : columns);
  const headersForSchema = schema => schema === lubricantesVersion ? lubricantesHeaders : (weeklyVersions.includes(schema) ? weeklyHeaders : columns);
  const first = (...v) => v.find(has);
  const identity = v => String(v ?? '').trim().toUpperCase();
  function number(v, label, fallback = 0) {
    if (!has(v)) return fallback;
    if (!['number','string'].includes(typeof v) || !Number.isFinite(Number(v))) throw new Error('Número inválido: ' + label);
    return Number(v);
  }
  function quantity(v, label) {
    const n = number(v, label);
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('Cantidad inválida: ' + label);
    return n;
  }
  function date(v) {
    const d = has(v) ? new Date(v) : new Date();
    if (!Number.isFinite(d.getTime())) throw new Error('Fecha inválida');
    return d.toISOString();
  }
  const stages = [
    ['Stock_Buen_Estado','Mal_estado','Stock_Total','Diferencia','Costo_Diferencia','Fecha_Ultimo_Conteo'],
    ['Reconteo','Malestado_Reconteo','Stock_Total_Reconteo','Diferencia_Final','Costo_Diferencia_Final','Fecha_Reconteo'],
    ['Reconteo_2','Malestado_Reconteo_2','Stock_Total_Reconteo_2','Diferencia_Final_2','Costo_Diferencia_Final_2','Fecha_Reconteo_2']
  ];
  function normalize(raw) {
    const r = {...raw};
    r.SKU = identity(first(raw.SKU, raw.sku));
    r.Almacen = String(first(raw.Almacen, raw.almacen, raw.warehouse) ?? '').trim();
    r.Ubicacion = String(first(raw.Ubicacion, raw.ubicacion, raw.location) ?? '').trim();
    r.Stock_Sistema = number(first(raw.Stock_Sistema, raw.stockSistema), 'Stock_Sistema');
    r.Costo_Unitario = number(first(raw.Costo_Unitario, raw.costoUnitario), 'Costo_Unitario');
    if (r.Costo_Unitario < 0) throw new Error('Costo_Unitario no puede ser negativo');
    r.Reconteo = first(raw.Reconteo, raw.Reconteo_Fisico) ?? null;
    r.Malestado_Reconteo = first(raw.Malestado_Reconteo, raw.Reconteo_Mal_Estado) ?? null;
    if (!has(r.Stock_Buen_Estado)) {
      r.Stock_Buen_Estado = has(r.Stock_Total)
        ? number(r.Stock_Total, 'Stock_Total') - number(r.Mal_estado, 'Mal_estado')
        : first(raw.Stock_Fisico, raw.stockFisico) ?? null;
    }
    for (const [good,bad,total,diff,cost] of stages) {
      if (!has(r[good]) && !has(r[total])) { r[good]=null; r[bad]=has(r[bad])?quantity(r[bad],bad):null; r[total]=null; continue; }
      r[bad] = quantity(r[bad], bad);
      r[good] = quantity(has(r[good]) ? r[good] : number(r[total],total)-r[bad],good);
      const sum=r[good]+r[bad];
      if (!Number.isSafeInteger(sum)) throw new Error('Total fuera de rango: '+total);
      if (has(r[total]) && quantity(r[total],total)!==sum) throw new Error('Total inconsistente: '+total);
      r[total]=sum;
      r[diff]=isWeekly(r)?sum-r.Stock_Sistema:(has(r[diff])?number(r[diff],diff):sum-r.Stock_Sistema);
      r[cost]=r[diff]*r.Costo_Unitario;
    }
    r.Stock_Fisico=r.Stock_Buen_Estado;
    r.Reconteo_Fisico=r.Reconteo;
    r.Reconteo_Mal_Estado=r.Malestado_Reconteo;
    if(isWeekly(r)){
      for(const key of ['Cantidad_Justificada_1','Cantidad_Justificada_2']){
        r[key]=has(r[key])?number(r[key],key):null;
        if(has(r[key])&&!Number.isSafeInteger(r[key]))throw new Error('Cantidad justificada inválida');
      }
      const physical=latestPhysical(r);
      r.Cantidad_Fisica_Final=has(physical)?physical+adjustment(r,1)+adjustment(r,2):null;
      if(has(r.Cantidad_Fisica_Final)&&!Number.isSafeInteger(r.Cantidad_Fisica_Final))throw new Error('Cantidad final fuera de rango');
      r.Diferencia_Neta_Final=has(r.Cantidad_Fisica_Final)?r.Cantidad_Fisica_Final-r.Stock_Sistema:null;
    }
    return r;
  }
  function latestStage(r){return has(r.Stock_Total_Reconteo_2)?2:has(r.Stock_Total_Reconteo)?1:0;}
  function latestPhysical(r){return r[stages[latestStage(r)][2]];}
  function timestamp(value){
    if(value instanceof Date)return Number.isFinite(value.getTime())?value.getTime():0;
    if(typeof value!=='string'||!value.trim())return 0;
    // Sheets in es_BO emits d/M/yyyy; Date.parse can treat it as US m/d/yyyy.
    const local=value.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if(local){
      const [,dayText,monthText,yearText,hourText='0',minuteText='0',secondText='0']=local;
      const day=Number(dayText),month=Number(monthText),year=Number(yearText);
      const hour=Number(hourText),minute=Number(minuteText),second=Number(secondText);
      const parsed=new Date(Date.UTC(year,month-1,day,hour,minute,second));
      if(parsed.getUTCFullYear()!==year||parsed.getUTCMonth()!==month-1||parsed.getUTCDate()!==day||hour>23||minute>59||second>59)return 0;
      return parsed.getTime();
    }
    const parsed=Date.parse(value);
    return Number.isFinite(parsed)?parsed:0;
  }
  function adjustment(r,round){
    const second=round===2,key=second?'Cantidad_Justificada_2':'Cantidad_Justificada_1';
    const state=identity(r[second?'Estado_Justificacion_2':'Estado']).replace(/_/g,' ');
    const reviewed=timestamp(r[second?'Fecha_Justificacion_2':'Fecha_Primera_Justificacion']);
    const counted=timestamp(r[stages[latestStage(r)][5]]);
    // A new physical observation supersedes an earlier compensation, without erasing its history.
    return ['CUADRA','NO CUADRA'].includes(state)&&has(r[key])&&reviewed>0&&counted>0&&reviewed>=counted
      ? number(r[key],key):0;
  }
  function compensationNeeded(raw,round){
    const r=normalize(raw),physical=latestPhysical(r);
    if(!has(physical))throw new Error('No se puede justificar sin conteo físico');
    if(!isWeekly(r))return number(first(r.Stock_Sistema_Original,r.Stock_Sistema),'Stock_Sistema_Original')-physical;
    return r.Stock_Sistema-physical-adjustment(r,round===2?1:2);
  }
  // The decision that a review really records and its signed compensation: the units the manager
  // justified, never more than the difference. Justifying all of it is what CUADRA means.
  function resolveJustification(raw,p,round){
    const state=status(p),supplied=first(p.justifiedQuantity,p.cantidadJustificada);
    if(!isWeekly(raw)&&!has(latestPhysical(normalize(raw)))){
      if(state==='CUADRA')throw new Error('No se puede justificar sin conteo');
      if(has(supplied)&&quantity(supplied,'cantidad justificada')>0)throw new Error('No se puede justificar sin conteo');
      return {state,compensation:0};
    }
    const needed=compensationNeeded(raw,round),total=Math.abs(needed);
    if(!has(supplied))return {state,compensation:state==='CUADRA'?needed:0};
    const units=quantity(supplied,'cantidad justificada');
    if(state==='CUADRA'&&units!==total)
      throw new Error('La cantidad justificada debe ser '+total+' para cuadrar la diferencia; si justifica menos, marque NO CUADRA');
    if(units>total)throw new Error('La cantidad justificada no puede superar la diferencia de '+total);
    return {state:total>0&&units===total?'CUADRA':state,compensation:(needed<0?-units:units)||0};
  }
  function latestDecision(r){return identity(has(r.Estado_Justificacion_2)?r.Estado_Justificacion_2:r.Estado).replace(/_/g,' ');}
  // Cyclic sheets have no compensation column: under NO CUADRA the latest difference keeps
  // only what stays unexplained, and K stays the system stock. Anything else is not a compensation.
  function cyclicCompensation(r){
    const [, ,total,diff]=stages[latestStage(r)];
    if(latestDecision(r)!=='NO CUADRA'||!has(r[total])||!has(r[diff]))return 0;
    const counted=Number(r[total])-Number(r.Stock_Sistema),remaining=Number(r[diff]);
    return Math.sign(remaining)===Math.sign(counted)&&Math.abs(remaining)<Math.abs(counted)?remaining-counted:0;
  }
  // What was counted against the system, how much of it was justified and what really remains.
  function differenceDetail(raw){
    const r=normalize(raw),physical=latestPhysical(r);
    const stage=latestStage(r);
    if(!has(physical))return {stage,system:r.Stock_Sistema,physical:null,difference:null,justified:0,remaining:null};
    if(isWeekly(r)){
      const difference=physical-r.Stock_Sistema,justified=adjustment(r,1)+adjustment(r,2);
      return {stage,system:r.Stock_Sistema,physical,difference,justified,remaining:difference+justified};
    }
    if(latestDecision(r)==='CUADRA'){
      const system=number(first(r.Stock_Sistema_Original,r.Stock_Sistema),'Stock_Sistema_Original'),difference=physical-system;
      return {stage,system,physical,difference,justified:-difference||0,remaining:0};
    }
    const difference=physical-r.Stock_Sistema,justified=cyclicCompensation(r);
    return {stage,system:r.Stock_Sistema,physical,difference,justified,remaining:difference+justified};
  }
  // After replacing a stage from its recount copy: a review newer than the count keeps applying.
  function restoreCompensation(r){
    if(isWeekly(r)||latestDecision(r)!=='NO CUADRA')return r;
    const [, ,total,diff,cost]=stages[latestStage(r)];
    if(!has(r[total]))return r;
    r[diff]=Number(r[total])-Number(r.Stock_Sistema)+(adjustment(r,2)||adjustment(r,1));
    r[cost]=r[diff]*Number(r.Costo_Unitario||0);
    return r;
  }
  function finalQuantity(raw){const r=normalize(raw);return isWeekly(r)?r.Cantidad_Fisica_Final:has(latestPhysical(r))?latestPhysical(r)+cyclicCompensation(r):latestPhysical(r);}
  function isValidLocation(value){return /^[A-Z0-9]{10}$/.test(String(value??'').trim().toUpperCase());}
  function locationScore(raw){
    const primary=first(raw.Ubicacion,raw.ubicacion,raw.location);
    const locations=[primary,raw.Ubicacion_1,raw.ubicacion1,raw.Ubicacion1,raw.Ubicacion_2,raw.ubicacion2,raw.Ubicacion2,
      ...(Array.isArray(raw.additionalLocations)?raw.additionalLocations.map(location=>typeof location==='string'?location:location?.location):[])];
    const distinct=new Set(locations.filter(has).map(identity));
    return isValidLocation(primary)&&distinct.size===1?1:0;
  }
  function status(p) {
    const raw=identity(first(p.corroboracion,p.corroboration,p.estadoJustificacion2,p.estadoJustificacion,p.estado,p.status)).replace(/_/g,' ');
    if (p.isCuadra===false || raw==='NO CUADRA') return 'NO CUADRA';
    if (p.isCuadra===true || raw==='CUADRA') return 'CUADRA';
    throw new Error('Indique CUADRA o NO CUADRA');
  }
  function update(original,p) {
    if(p.resetWeeklyCycle===true){
      if(!isWeekly(original)||!p.inventoryId||p.action==='saveJustification'||p.isReconteo||p.isReconteo2
        ||[p.countPhase].some(v=>String(v||'').startsWith('RECONTEO'))
        ||![p.stockBuenEstado,p.stockFisico,p.stockTotal].some(has))throw new Error('Inicio semanal inválido');
      // A newly created inventory starts its own observations; the previous cycle stays in its archived copy.
      original={...Object.fromEntries(weeklyMasterColumns.map(key=>[key,original[key]])),
        Schema_Version:original.Schema_Version||weeklyVersion,id:original.id};
    }
    const r=normalize(original);
    const rec2=p.isReconteo2===true || ['RECONTEO_2','RECONTEO 2'].includes(identity(p.countPhase));
    const rec1=!rec2 && (p.isReconteo===true || ['RECONTEO','RECONTEO_1','RECONTEO 1'].includes(identity(p.countPhase)));
    const inputs=[
      [first(p.stockBuenEstado,p.stockFisico),p.malEstado,p.stockTotal,p.fechaUltimoConteo],
      [first(p.reconteo,p.reconteoFisico,p.RECONTEO),first(p.malestadoReconteo,p.reconteoMalEstado,p.MALESTADO_RECONTEO),p.stockTotalReconteo,p.fechaReconteo],
      [first(p.reconteo2,p.RECONTEO_2),first(p.malestadoReconteo2,p.MALESTADO_RECONTEO_2),p.stockTotalReconteo2,p.fechaReconteo2]
    ];
    let countChanged=false;
    inputs.forEach((values,i)=>{
      if ((i===0 && (rec1||rec2)) || (i===1 && rec2)) return;
      const [g,b,t,d]=values;
      if (![g,b,t].some(has)) return;
      countChanged=true;
      const [good,bad,total,,,when]=stages[i];
      const badQty=quantity(has(b)?b:r[bad],bad);
      const goodQty=has(g)?quantity(g,good):(has(t)?quantity(number(t,total)-badQty,good):quantity(r[good],good));
      const sum=goodQty+badQty;
      if (!Number.isSafeInteger(sum) || (has(t)&&quantity(t,total)!==sum)) throw new Error('Total inconsistente: '+total);
      r[good]=goodQty;r[bad]=badQty;r[total]=sum;r[when]=date(d);
      if(i===0 && has(first(p.responsable,p.username))) r.Responsable=first(p.responsable,p.username);
    });
    for (const [field,alias] of [['Ubicacion_1','ubicacion1'],['Ubicacion_2','ubicacion2']]) {
      if(Object.prototype.hasOwnProperty.call(p,alias)||Object.prototype.hasOwnProperty.call(p,field))
        r[field]=String(p[alias]??p[field]??'').trim();
    }
    if(p.isNewLocation){
      const loc=String(first(p.newLocation,p.location)??'').trim();
      if(!loc) throw new Error('Falta la nueva ubicación');
      const locations=[r.Ubicacion,r.Ubicacion_1,r.Ubicacion_2].map(identity);
      if(!locations.includes(identity(loc))){
        if(!has(r.Ubicacion_1))r.Ubicacion_1=loc;
        else if(!has(r.Ubicacion_2))r.Ubicacion_2=loc;
        else throw new Error('Máximo de dos ubicaciones adicionales');
      }
    }
    const locations=[r.Ubicacion,r.Ubicacion_1,r.Ubicacion_2].filter(has).map(identity);
    if(new Set(locations).size!==locations.length)throw new Error('Ubicaciones duplicadas');
    if(isWeekly(r)&&has(p.sobrestock)){
      const overstock=String(p.sobrestock).trim().toUpperCase();
      if(locations.includes(overstock))throw new Error('La ubicación de sobrestock ya está registrada como ubicación del ítem');
      r.Sobrestock=overstock;
    }
    const justification=p.action==='saveJustification'||[p.isCuadra,p.corroboracion,p.corroboration,p.estadoJustificacion,p.estadoJustificacion2].some(has);
    let resolved=false,partial=0;
    if(justification){
      const round=Number(p.round??p.justificationRound??(p.isJustification2?2:1));
      if(![1,2].includes(round))throw new Error('Ronda de justificación inválida');
      const originalStock=first(p.originalStockSistema,p.stockSistemaOriginal,r.Stock_Sistema_Original,r.Stock_Sistema);
      r.Stock_Sistema_Original=isWeekly(r)?r.Stock_Sistema:number(originalStock,'Stock_Sistema_Original');
      const {state,compensation}=resolveJustification(r,p,round);
      // K never changes in weekly sheets: the compensation moves M toward K (zero difference when it
      // is whole), while the counted totals keep showing what was physically observed.
      r[round===2?'Cantidad_Justificada_2':'Cantidad_Justificada_1']=compensation;
      if(!isWeekly(r)){
        if(state==='CUADRA'){r.Stock_Sistema=latestPhysical(r);resolved=true;}
        else{r.Stock_Sistema=r.Stock_Sistema_Original;partial=compensation;}
      }
      const second=round===2;
      r[second?'Fecha_Justificacion_2':'Fecha_Primera_Justificacion']=date(first(second?p.fechaJustificacion2:p.fechaPrimeraJustificacion,p.fecha));
      r[second?'Estado_Justificacion_2':'Estado']=state;
      r[second?'Razon_Justificacion_2':'Razon']=first(second?p.razonJustificacion2:null,p.razon,p.reasonType,p.razonJustificacion)??'AJUSTE_INVENTARIO';
      r[second?'Comentario_Justificacion_2':'Comentario_Justificacion']=first(second?p.comentarioJustificacion2:null,p.comentarioJustificacion,p.justification)??'';
      const reviewer=first(second?p.responsableJustificacion2:null,p.responsableJustificacion,p.reviewedBy,p.reviewer);
      if(has(reviewer))r[second?'Responsable_Justificacion_2':'Responsable_Justificacion']=reviewer;
    }
    if(countChanged||justification)for(const [, ,total,diff,cost] of stages){
      if(has(r[total])){r[diff]=resolved?0:r[total]-r.Stock_Sistema;r[cost]=r[diff]*r.Costo_Unitario;}
    }
    if(partial){
      const [, , ,diff,cost]=stages[latestStage(r)];
      r[diff]+=partial;r[cost]=r[diff]*r.Costo_Unitario;
    }
    return normalize(r);
  }
  function finalItem(raw, targetSchema){
    const r=normalize(raw);
    if(!r.SKU||!r.Almacen||!has(r.Stock_Total))throw new Error('Cierre incompleto: SKU, almacén y primer conteo son obligatorios');
    const version=isWeekly(r)?(targetSchema&&weeklyVersions.includes(targetSchema)?targetSchema:(r.Schema_Version===lubricantesVersion?lubricantesVersion:weeklyVersion)):null;
    const result=Object.fromEntries((version?columnsForSchema(version):columns).map(k=>[k,r[k]??'']));
    if(version)result.Schema_Version=version;
    return result;
  }
  function member(r){return JSON.stringify([identity(r.SKU||r.sku),identity(r.Almacen||r.almacen||r.warehouse),identity(r.Ubicacion||r.ubicacion||r.location)]);}
  return {columns,weeklyColumns,weeklyMasterColumns,weeklyHeaders,weeklyVersion,lubricantesColumns,lubricantesHeaders,lubricantesVersion,weeklyVersions,
    isWeekly,isWeeklyLayout,isWeeklyType,isLubricantesType,usesWeeklySchema,schemaVersionForType,columnsForSchema,headersForSchema,stages,has,first,identity,number,quantity,date,
    normalize,status,update,finalItem,member,latestStage,latestPhysical,adjustment,compensationNeeded,resolveJustification,differenceDetail,restoreCompensation,finalQuantity,isValidLocation,locationScore};
})();

const SHEET_COLUMNS = InventoryContract.columnsForSchema(SHEET_LAYOUT);
const SHEET_WIDTH = SHEET_COLUMNS.length;
const DEFAULT_HEADERS = InventoryContract.headersForSchema(SHEET_LAYOUT);
const COL = Object.fromEntries(SHEET_COLUMNS.map((key,index)=>[key,index+1]));

function layoutSpec_(version){
  if(version===InventoryContract.lubricantesVersion)return {version:InventoryContract.lubricantesVersion,columns:InventoryContract.lubricantesColumns,headers:InventoryContract.lubricantesHeaders,width:InventoryContract.lubricantesColumns.length};
  if(InventoryContract.isWeeklyLayout(version))return {version:InventoryContract.weeklyVersion,columns:InventoryContract.weeklyColumns,headers:InventoryContract.weeklyHeaders,width:InventoryContract.weeklyColumns.length};
  return {version:null,columns:InventoryContract.columns,headers:LEGACY_HEADERS,width:LEGACY_HEADERS.length};
}

function onOpen(){
  SpreadsheetApp.getUi().createMenu('📦 Inventarios')
    .addItem('Actualizar maestros desde BD_BASE (conservar conteos)','distribuirBaseACentros')
    .addItem('Verificar columnas','asegurarTodasLasColumnas')
    .addItem('Limpiar hojas de centros (borra filas)','limpiarHojasCentros')
    .addItem('Reordenar columnas al modelo mensual (una sola vez)','reordenarColumnasModeloMensual').addToUi();
}
function json_(data){return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);}
function property_(key){return PropertiesService.getScriptProperties().getProperty(key);}
function spreadsheet_(){const id=property_('INVENTORY_SPREADSHEET_ID');const ss=id?SpreadsheetApp.openById(id):SpreadsheetApp.getActiveSpreadsheet();if(!ss)throw new Error('Configure INVENTORY_SPREADSHEET_ID');return ss;}
function authenticate_(p){
  const expected=property_('APPS_SCRIPT_TOKEN');
  if(!expected||String(p.apiToken||'')!==expected)throw new Error('Acceso no autorizado');
}
function doGet(e){
  const p=(e&&e.parameter)||{};
  if(!p.action||p.action==='ping')return json_({success:true,version:2,schemaVersion:SHEET_LAYOUT,message:'Inventarios API',timestamp:new Date().toISOString()});
  try{authenticate_(p);return json_(dispatchRead_(p));}catch(e){return json_({success:false,error:e.message});}
}
function doPost(e){
  let lock;
  try{
    const body=JSON.parse(e?.postData?.contents||'{}');authenticate_(body);
    const readActions=['ping','getItems','getProducts','readItems','getHistory','listFinalFiles','readFinalInventory','getReferencePhoto','getLogos','listLogos','diagnostic','listJustificationPhotos'];
    if(readActions.includes(body.action))return json_(dispatchRead_(body));
    // Photos use a separate user lock so Drive uploads cannot block inventory writes.
    if(body.action==='savePhoto'||body.action==='uploadPhoto'){
      const photoLock=LockService.getUserLock();
      if(!photoLock.tryLock(25000))return json_({success:false,retryable:true,error:'Servidor ocupado al guardar la foto. Reintente con el mismo operationId.'});
      try{
        const result=savePhotoDirectly_(body);
        return json_({success:true,action:body.action,...result});
      }finally{photoLock.releaseLock();}
    }
    lock=LockService.getScriptLock();
    if(!lock.tryLock(25000))return json_({success:false,retryable:true,error:'Servidor ocupado. Reintente con el mismo operationId.'});
    const clean={...body};delete clean.apiToken;
    // A close retry can have a new wall-clock date; its immutable rows/identity determine the operation.
    if(clean.action==='createFinalFile'&&clean.driveRecord){clean.driveRecord={...clean.driveRecord};delete clean.driveRecord.closedAt;}
    const fingerprint=hash_(JSON.stringify(clean)),id=String(body.operationId||'');
    if(!id)throw new Error('Falta operationId');
    const previous=readOperation_(id);
    if(previous){if(previous.hash!==fingerprint)throw new Error('operationId reutilizado con datos diferentes');return json_(previous.result);}
    let result;
    switch(body.action){
      case 'upsertCount':result=upsertCount_(body);break;
      case 'batchUpsertCounts':result=batchUpsertCounts_(body);break;
      case 'saveJustification':result=upsertCount_({...body,action:'saveJustification'});break;
      case 'deleteAdditionalLocation':case 'deleteItem':result=deleteAdditionalLocation_(body);break;
      case 'createFinalFile':result=createFinalFile_(body);break;
      default:throw new Error('Acción no soportada: '+body.action);
    }
    result={success:true,action:body.action,...result};
    SpreadsheetApp.flush();
    if(result.success)confirmOperation_(id,fingerprint,result);
    return json_(result);
  }catch(e){return json_({success:false,error:e.message});}
  finally{if(lock?.hasLock())lock.releaseLock();}
}
function listJustificationPhotos_(p){
  // Read-only. Every upload day has its own folder, so a late photo lives in a later date than its inventory.
  const root=getDriveFolder_(property_('PHOTOS_JUSTIFICATIONS_ROOT_ID')||CFG.photoRoots.justificaciones,'PHOTOS_JUSTIFICATIONS_ROOT_ID');
  const type=String(p.type||'').trim().toUpperCase(),center=String(p.center||'').trim(),deadline=Date.now()+90000;
  const files=[],dates=root.getFolders();let truncated=false;
  while(dates.hasNext()&&!truncated){
    const date=dates.next(),groups=date.getFolders();
    while(groups.hasNext()&&!truncated){
      const group=groups.next(),match=String(group.getName()).match(/^(\d{4}) (.+)$/);
      if(!match||match[2].toUpperCase()!==type||(center&&match[1]!==center))continue;
      const found=group.getFiles();
      while(found.hasNext()){
        if(Date.now()>deadline){truncated=true;break;}
        const file=found.next();
        files.push({id:file.getId(),name:file.getName(),url:file.getUrl(),createdAt:file.getDateCreated().toISOString(),center:match[1],type:match[2],folderDate:date.getName()});
      }
    }
  }
  return {success:true,files,truncated};
}
function dispatchRead_(p){
  switch(p.action){
    case 'ping':return {success:true,version:2,schemaVersion:SHEET_LAYOUT};
    case 'listJustificationPhotos':return listJustificationPhotos_(p);
    case 'getItems':case 'getProducts':case 'readItems':{
      const items=readRowsAsObjects_(getCenterSheet_(p.center||p.centro));
      return {success:true,schemaVersion:SHEET_LAYOUT,center:p.center,items,total:items.length};
    }
    case 'getHistory':case 'listFinalFiles':{const history=getHistory_(p.type,p.center);return {success:true,history,count:history.length};}
    case 'readFinalInventory':return {success:true,...readFinalInventory_(p)};
    case 'getReferencePhoto':return {success:true,photo:getReferencePhotoBySku_(p.sku)};
    case 'getLogos':case 'listLogos':{
      const folder=DriveApp.getFolderById(property_('LOGOS_FOLDER_ID')||'1ZECgK7i8DAqXH0K3quRqaIlcnbpF7nSe');
      const it=folder.getFiles(),logos=[];while(it.hasNext()){const f=it.next();logos.push({id:f.getId(),name:f.getName(),url:f.getUrl(),downloadUrl:'https://drive.google.com/uc?export=download&id='+f.getId()});}return {success:true,logos};
    }
    case 'diagnostic':return {success:true,version:2,schemaVersion:SHEET_LAYOUT,sheets:spreadsheet_().getSheets().filter(s=>/^\d{4}$/.test(s.getName())).map(s=>({name:s.getName(),rows:s.getLastRow(),cols:s.getLastColumn()}))};
    default:throw new Error('Acción de lectura no soportada');
  }
}
function hash_(value){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(value)).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');}
function operationSheet_(){const ss=spreadsheet_();let sh=ss.getSheetByName('_NIBOL_SYNC');if(!sh){sh=ss.insertSheet('_NIBOL_SYNC');sh.appendRow(['Operacion','Resultado','Fecha','RequestHash']);sh.hideSheet();}return sh;}
function readOperation_(id){
  const sh=operationSheet_();if(sh.getLastRow()<2)return null;
  const cell=sh.getRange(2,1,sh.getLastRow()-1,1).createTextFinder(id).matchEntireCell(true).useRegularExpression(false).findNext();
  if(!cell)return null;const r=sh.getRange(cell.getRow(),1,1,4).getValues()[0];return {hash:r[3],result:JSON.parse(r[1])};
}
function confirmOperation_(id,hash,result){const value=JSON.stringify(result);if(value.length>45000)throw new Error('Respuesta demasiado grande para confirmar la operación');operationSheet_().appendRow([id,value,new Date(),hash]);}
function getCenterSheet_(center,ss){
  const clean=String(center||'').trim();if(!/^\d{4}$/.test(clean))throw new Error('Centro inválido: '+clean);
  const sh=(ss||spreadsheet_()).getSheetByName(clean);if(!sh)throw new Error('No existe la pestaña del centro '+clean);
  validateHeaders_(sh);return sh;
}
function ensureColumns_(sh){
  if(sh.getMaxColumns()<SHEET_WIDTH)sh.insertColumnsAfter(sh.getMaxColumns(),SHEET_WIDTH-sh.getMaxColumns());
  if(!sh.getLastRow())sh.getRange(1,1,1,SHEET_WIDTH).setValues([DEFAULT_HEADERS]);
  validateHeaders_(sh);
}
function headerKey_(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');}
function validateHeaders_(sh, spec){
  const target=spec||layoutSpec_(SHEET_LAYOUT);
  if(sh.getMaxColumns()<target.width)throw new Error('La hoja '+sh.getName()+' requiere '+target.width+' columnas; no se migran datos por posición automáticamente');
  const headers=sh.getRange(1,1,1,target.width).getDisplayValues()[0];
  target.headers.forEach((h,i)=>{
    const colKey=target.columns[i];
    const aliases=[h,colKey];
    if(colKey==='Estado_Justificacion_2')aliases.push('Estado de Justificacion 2','Estado de Justificacion Final','Estado de Jutificacion Final');
    if(colKey==='Estado')aliases.push('Estado de Justificacion','Estado de Jutificacion');
    if(colKey==='Razon')aliases.push('Razon Justificacion');
    if(colKey==='Razon_Justificacion_2')aliases.push('Razon Justificacion Final');
    if(!aliases.some(alias=>headerKey_(headers[i])===headerKey_(alias)))throw new Error('Encabezado inesperado en '+sh.getName()+', columna '+(i+1)+': se esperaba '+h);
  });
}
function rowToObject_(row, spec){
  const target=spec||layoutSpec_(SHEET_LAYOUT);
  const obj=Object.fromEntries(target.columns.map((k,i)=>[k,row[i]]));
  if(target.version)obj.Schema_Version=target.version;
  return InventoryContract.normalize(obj);
}
function readRowsAsObjects_(sh){validateHeaders_(sh);return sh.getLastRow()<2?[]:sh.getRange(2,1,sh.getLastRow()-1,SHEET_WIDTH).getValues().filter(r=>r.some(v=>v!==''&&v!==null)).map(r=>rowToObject_(r));}
function rowValues_(item, spec){
  const target=spec||layoutSpec_(SHEET_LAYOUT);
  return target.columns.map(k=>k.startsWith('Fecha_')&&InventoryContract.has(item[k])?new Date(InventoryContract.date(item[k])):(item[k]??''));
}
function findRowInSheet_(sh,p,rows){
  const sku=InventoryContract.identity(p.sku||p.SKU),bar=InventoryContract.identity(p.barcode||p.codigoBarras||p.Codigo_Barras);
  const war=InventoryContract.identity(p.almacen||p.warehouse||p.Almacen);
  const loc=InventoryContract.identity(p.originalLocation||(p.isNewLocation?'':p.location||p.ubicacion||p.Ubicacion));
  const data=rows|| (sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,SHEET_WIDTH).getValues():[]);
  const matches=[];
  data.forEach((row,i)=>{
    if(sku?InventoryContract.identity(row[0])!==sku:!bar||InventoryContract.identity(row[1])!==bar)return;
    if(war&&InventoryContract.identity(row[COL.Almacen-1])!==war)return;
    if(loc&&!row.slice(3,6).some(v=>InventoryContract.identity(v)===loc))return;
    matches.push({rowNumber:i+2,row});
  });
  if(matches.length>1)throw new Error('SKU ambiguo: indique almacén y ubicación');
  return matches[0]||null;
}
function validateJustificationStage_(item,p){
  const context=p.workflow,round=Number(p.round||(p.isJustification2?2:1));
  if(!context||context.version!==1||context.round!==round)throw new Error('Falta el contexto de revisión. Actualice la app web antes de justificar.');
  const stage=round===1?0:context.countStage;
  if((round!==1&&round!==2)||(round===1?context.status!=='PENDIENTE_JUSTIFICACION':context.status!=='RECONTEO_COMPLETADO')||![0,1,2].includes(stage)||(round===2&&stage===0))
    throw new Error('Justificación bloqueada: el conteo o reconteo no ha sido finalizado.');
  const fields=InventoryContract.stages[stage];
  if(!InventoryContract.has(item[fields[0]])&&!InventoryContract.has(item[fields[2]]))throw new Error('No se puede justificar sin el conteo de esta etapa.');
  if(round===2&&String(item.Estado||'').replace(/_/g,' ').trim().toUpperCase()!=='NO CUADRA'
    && !(stage>0&&(InventoryContract.has(item[InventoryContract.stages[stage][0]])||InventoryContract.has(item[InventoryContract.stages[stage][2]]))))
    throw new Error('El ítem no fue enviado a reconteo ni tiene un conteo de reconteo confirmado.');
  if(!String(p.comentarioJustificacion||p.justification||'').trim())throw new Error('Explique el resultado CUADRA o NO CUADRA.');
}
function upsertCount_(p,batch){
  if(InventoryContract.isWeeklyLayout(SHEET_LAYOUT)&&p.schemaVersion!==SHEET_LAYOUT)throw new Error('Actualice la appweb para usar el modelo mensual de 44 columnas.');
  if(!p.sku&&!p.SKU&&!p.barcode&&!p.Codigo_Barras)throw new Error('Falta SKU o código de barras');
  const sh=batch?.sheet||getCenterSheet_(p.center||p.centro);
  let found=findRowInSheet_(sh,p,batch?.rows),created=false,original;
  if(!found){
    if(InventoryContract.isWeeklyLayout(SHEET_LAYOUT))throw new Error('El producto debe existir en el maestro; distribuya primero BD_BASE.');
    if(p.action==='saveJustification'||(String(p.type).toUpperCase()!=='BARRIDO'&&p.allowNewItem!==true))throw new Error('Ítem no encontrado');
    if(!p.almacen&&!p.warehouse&&!p.Almacen)throw new Error('Falta almacén');
    original={SKU:p.sku||p.SKU,Codigo_Barras:p.barcode||p.Codigo_Barras||p.sku,Descripcion:p.descripcion||p.Descripcion||'',
      Ubicacion:p.location||p.Ubicacion||'PRINCIPAL',Almacen:p.almacen||p.warehouse||p.Almacen,Clasificacion_ABC:p.clasificacionAbc||'C',
      Unidad:p.unidad||'PZA',Costo_Unitario:p.costoUnitario??0,Stock_Sistema:p.stockSistema??0};
    found={rowNumber:sh.getLastRow()+1};created=true;
  }else original=rowToObject_(found.row);
  if(p.action==='saveJustification'||[p.isCuadra,p.corroboracion,p.corroboration,p.estadoJustificacion,p.estadoJustificacion2].some(InventoryContract.has)){
    validateJustificationStage_(original,p);
    p={...p,originalStockSistema:InventoryContract.isWeeklyLayout(SHEET_LAYOUT)?original.Stock_Sistema:originalStock_(p,original)};
  }
  const item=InventoryContract.update(original,p);
  // Validate/save evidence first. A failed photo must not leave an unconfirmed stock write.
  const photoSaved=p.action==='saveJustification'?null:savePhotoIfAny_(p,p.center,p.type,item.SKU,'malestado');
  const justPhotoSaved=savePhotoIfAny_(p,p.center,p.type,item.SKU,'justificaciones');
  if(found.rowNumber>sh.getMaxRows())sh.insertRowsAfter(sh.getMaxRows(),1);
  if(created)sh.getRange(found.rowNumber,1,1,SHEET_WIDTH).setValues([rowValues_(item)]);
  else {sh.getRange(found.rowNumber,5,1,2).setValues([[item.Ubicacion_1||'',item.Ubicacion_2||'']]);
    // G (Sobrestock) is written only when the add-location window sends it.
    if(COL.Sobrestock&&InventoryContract.has(p.sobrestock))sh.getRange(found.rowNumber,COL.Sobrestock,1,1).setValues([[item.Sobrestock]]);
    // Writes start at M (Diferencia Final): L (Stock Sistema) is never rewritten.
    const first=InventoryContract.isWeeklyLayout(SHEET_LAYOUT)?13:11;
    sh.getRange(found.rowNumber,first,1,SHEET_WIDTH-first+1).setValues([rowValues_(item).slice(first-1)]);}
  if(batch){if(created)batch.rows.push(rowValues_(item));else batch.rows[found.rowNumber-2]=rowValues_(item);}
  return {center:p.center,row:found.rowNumber,sku:item.SKU,isNewItem:created,item,stockSistemaReescrito:item.Stock_Sistema,photoSaved,justPhotoSaved};
}
function batchUpsertCounts_(p){
  if(!Array.isArray(p.updates)||p.updates.length>200)throw new Error('Lote inválido (máximo 200)');
  const sheet=getCenterSheet_(p.center),batch={sheet,rows:sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,SHEET_WIDTH).getValues():[]};
  const failedItems=[];let updatedCount=0,createdCount=0;
  p.updates.forEach((it,index)=>{try{const r=upsertCount_({...it,center:p.center,type:p.type,schemaVersion:p.schemaVersion},batch);if(r.isNewItem)createdCount++;else updatedCount++;}catch(e){failedItems.push({index,sku:it.sku||it.SKU,error:e.message});}});
  return {success:failedItems.length===0,total:p.updates.length,updatedCount,createdCount,failedItems};
}
function deleteAdditionalLocation_(p){
  const sh=getCenterSheet_(p.center),found=findRowInSheet_(sh,{...p,location:p.originalLocation||''});
  if(!found)throw new Error('Ítem no encontrado');
  const row=found.row,loc=InventoryContract.identity(p.location),slot=Number(p.slot||p.locationSlot||0);
  if(slot&&! [1,2].includes(slot))throw new Error('Slot inválido');
  const pos=slot?slot+3:[4,5].find(i=>loc&&InventoryContract.identity(row[i])===loc);
  if(pos===undefined||!row[pos]||(loc&&InventoryContract.identity(row[pos])!==loc))throw new Error('Ubicación adicional no encontrada');
  if(pos===4){row[4]=row[5]||'';row[5]='';}else row[5]='';
  sh.getRange(found.rowNumber,5,1,2).setValues([[row[4],row[5]]]);
  return {cleared:true,sku:row[0],ubicacion1:row[4],ubicacion2:row[5]};
}


function type_(value){const t=String(value||'CICLICO').toUpperCase().trim();const aliases={SEMANAL:'CICLICO',SEMANALES:'CICLICO',MENSUAL:'GENERAL',MENSUALES:'GENERAL'};return aliases[t]||t;}
function driveFolderId_(value,label){
  const raw=String(value||'').trim();
  if(!raw)throw new Error('Configure '+label+' con el ID de una carpeta de Google Drive');
  const fromUrl=raw.match(/drive\.google\.com\/(?:drive\/)?folders\/([a-zA-Z0-9_-]+)/i)
    ||raw.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
  const id=fromUrl?fromUrl[1]:raw;
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(id))throw new Error(label+' debe ser un ID de carpeta o enlace de carpeta válido de Drive');
  return id;
}
function getDriveFolder_(value,label){
  const id=driveFolderId_(value,label);
  try{return DriveApp.getFolderById(id);}
  catch(err){throw new Error(label+' ('+id+') no existe o la cuenta que ejecuta Apps Script no tiene acceso. Verifique el ID y comparta la carpeta con esa cuenta.');}
}
function getRootFolderForType_(type){
  const rawType=String(type||'CICLICO').toUpperCase().trim(),normalized=type_(rawType);
  const key='ROOT_'+rawType;
  const id=property_(key)||property_('ROOT_'+normalized);
  if(!id)throw new Error('Falta '+key+' en Propiedades del script. Pegue el ID de la carpeta raíz de fotos/cierres.');
  return getDriveFolder_(id,key);
}
function getOrCreateFolder_(parent,name){if(!String(name).trim())throw new Error('Nombre de carpeta vacío');const it=parent.getFoldersByName(String(name));return it.hasNext()?it.next():parent.createFolder(String(name));}
function manifestFor_(p,sh,items){
  const record=p.driveRecord||{},members=items.map(InventoryContract.member).sort();
  return {version:2,schemaVersion:SHEET_LAYOUT,inventoryId:record.inventoryId||p.inventoryId,operationId:p.operationId,center:String(p.center),type:p.type||'CICLICO',
    gid:sh.getSheetId(),sheetName:sh.getName(),closedAt:record.closedAt||new Date().toISOString(),itemCount:items.length,
    skuCount:new Set(items.map(it=>it.SKU)).size,membershipHash:hash_(JSON.stringify(members)),members};
}
function createFinalFile_(p){
  if(InventoryContract.isWeeklyLayout(SHEET_LAYOUT)&&p.schemaVersion!==SHEET_LAYOUT)throw new Error('El cierre requiere la appweb actualizada al modelo mensual de 44 columnas.');
  const record=p.driveRecord||{},items=(record.items||p.items||[]).map(item=>{
    if(InventoryContract.isWeeklyLayout(SHEET_LAYOUT)&&!InventoryContract.isWeekly(item))throw new Error('Fila de cierre sin esquema confirmado.');
    return InventoryContract.finalItem(item,SHEET_LAYOUT);
  });
  if(!items.length)throw new Error('No se puede crear un cierre vacío');
  getCenterSheet_(p.center);
  const members=items.map(InventoryContract.member);
  if(new Set(members).size!==members.length)throw new Error('Identidades duplicadas en el cierre');
  // Rows already contain both rounds and the confirmed calculations. Do not reinterpret CUADRA during export.
  const folder=getOrCreateFolder_(getOrCreateFolder_(getRootFolderForType_(p.type),String(p.center)),'Archivos Finales');
  const payloadHash=hash_(JSON.stringify({items,inventoryId:record.inventoryId,center:p.center,type:p.type,justifications:record.justifications||[]}));
  const existing=folder.getFiles();
  while(existing.hasNext()){
    const f=existing.next();let m;try{m=JSON.parse(f.getDescription()||'{}');}catch(_){continue;}
    if(m.operationId===p.operationId){
      if(m.payloadHash!==payloadHash)throw new Error('Cierre repetido con contenido diferente');
      if(m.complete)return m.result;
    }
  }
  const target=replaceTarget_(p,folder,record);
  let copy,restore;
  try{
    const stamp=Utilities.formatDate(new Date(),Session.getScriptTimeZone()||'America/La_Paz','yyyyMMdd_HHmmss');
    const fileName='Inventario_'+p.type+'_'+p.center+'_FINAL_'+stamp;
    let ss,sh;
    if(target){
      // Reclosure: rewrite the previous final file of this inventory instead of creating another one.
      copy=target.file;ss=target.ss;sh=target.sh;
      restore=snapshotFinalFile_(copy,ss,sh);
      copy.setName(fileName);
    }else{
      copy=DriveApp.getFileById(spreadsheet_().getId()).makeCopy(fileName,folder);
      ss=SpreadsheetApp.openById(copy.getId());sh=getCenterSheet_(p.center,ss);
      ss.getSheets().forEach(s=>{if(s.getSheetId()!==sh.getSheetId())ss.deleteSheet(s);});
    }
    if(sh.getMaxRows()<items.length+1)sh.insertRowsAfter(sh.getMaxRows(),items.length+1-sh.getMaxRows());
    if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,SHEET_WIDTH).clearContent();
    sh.getRange(1,1,1,SHEET_WIDTH).setValues([DEFAULT_HEADERS]);
    SHEET_COLUMNS.map((key,i)=>/^(Stock_|Cantidad_|Reconteo|Malestado_|Mal_estado|Diferencia|Costo_)/.test(key)?i+1:null).filter(Boolean).forEach(c=>sh.getRange(2,c,items.length,1).setNumberFormat('0.##########'));
    sh.getRange(2,1,items.length,SHEET_WIDTH).setValues(items.map(r=>rowValues_(r)));
    if(sh.getMaxColumns()>SHEET_WIDTH)sh.deleteColumns(SHEET_WIDTH+1,sh.getMaxColumns()-SHEET_WIDTH);
    const manifest=manifestFor_(p,sh,items),summary={...manifest};delete summary.members;
    const meta=ss.insertSheet('__INVENTORY_MANIFEST');
    if(meta.getMaxRows()<members.length+1)meta.insertRowsAfter(meta.getMaxRows(),members.length+1-meta.getMaxRows());
    meta.getRange(1,1).setValue(JSON.stringify(summary));meta.getRange(2,1,members.length,1).setValues(manifest.members.map(m=>[m]));meta.hideSheet();
    // Preserve complete evidence metadata, including round and exact item identity.
    const justifications=record.justifications||[];
    if(justifications.length){
      const evidence=ss.insertSheet('__JUSTIFICATIONS');
      if(evidence.getMaxRows()<justifications.length+1)evidence.insertRowsAfter(evidence.getMaxRows(),justifications.length+1-evidence.getMaxRows());
      evidence.getRange(1,1).setValue('Justificaciones y evidencia');
      const entries=justifications.map(j=>{
        const saved=savePhotoIfAny_({...j,action:'saveJustification',photoJustificacion:j.photoBase64||j.photoUrl||j.driveUrl},p.center,p.type,j.sku||j.SKU,'justificaciones');
        const cleaned={...j};delete cleaned.photoBase64;
        if(saved)cleaned.driveFileId=saved.id;
        const text=JSON.stringify(cleaned);if(text.length>45000)throw new Error('Justificación demasiado extensa');
        return [text];
      });
      evidence.getRange(2,1,entries.length,1).setValues(entries);evidence.hideSheet();
    }
    SpreadsheetApp.flush();
    const revisions=closureRevisions_(target,summary,p.operationId);
    const result={fileId:copy.getId(),fileName:copy.getName(),spreadsheetUrl:copy.getUrl()+'#gid='+sh.getSheetId(),
      folderId:folder.getId(),center:p.center,type:p.type,itemsSynced:items.length,manifest:summary,
      replaced:!!target,revision:revisions.length};
    copy.setDescription(JSON.stringify({complete:true,operationId:p.operationId,payloadHash,inventoryManifest:summary,result,revisions}));
    if(restore)restore.commit();
    return result;
  }catch(e){
    // A failed reclosure restores the previous closure; the inventory's file is never trashed.
    if(target){if(restore)restore.rollback();}else if(copy)copy.setTrashed(true);
    throw e;
  }
}
// Only a complete final file of the same inventory and center, in this center's
// "Archivos Finales" folder, is rewritten. Otherwise a new file is created as before.
function replaceTarget_(p,folder,record){
  if(!p.replaceFileId)return null;
  let file;try{file=DriveApp.getFileById(String(p.replaceFileId));}catch(_){return null;}
  if(!file||file.isTrashed())return null;
  let inFolder=false;const parents=file.getParents();
  while(parents.hasNext())if(parents.next().getId()===folder.getId())inFolder=true;
  if(!inFolder)return null;
  let metadata;try{metadata=JSON.parse(file.getDescription()||'{}')||{};}catch(_){return null;}
  const previous=metadata.inventoryManifest;
  if(!previous||metadata.complete===false||String(previous.inventoryId)!==String(record.inventoryId)
    ||String(previous.center)!==String(p.center)||(previous.schemaVersion&&previous.schemaVersion!==SHEET_LAYOUT))return null;
  const ss=SpreadsheetApp.openById(file.getId());
  const sh=ss.getSheets().find(s=>String(s.getSheetId())===String(previous.gid));
  if(!sh||sh.getName()!==String(p.center))return null;
  try{validateHeaders_(sh);}catch(_){return null;}
  return {file,ss,sh,metadata};
}
// Keeps the previous rows, name, description and hidden sheets until the new closure is complete.
function snapshotFinalFile_(file,ss,sh){
  const name=file.getName(),description=file.getDescription(),lastRow=sh.getLastRow();
  const rows=lastRow>1?sh.getRange(2,1,lastRow-1,SHEET_WIDTH).getValues():[];
  const hiddenNames=['__INVENTORY_MANIFEST','__JUSTIFICATIONS'];
  hiddenNames.forEach(n=>{const stale=ss.getSheetByName(n+'_ANTERIOR');if(stale)ss.deleteSheet(stale);});
  const previous=hiddenNames.map(n=>ss.getSheetByName(n)).filter(Boolean);
  previous.forEach(s=>s.setName(s.getName()+'_ANTERIOR'));
  return {
    commit(){previous.forEach(s=>ss.deleteSheet(s));},
    rollback(){
      hiddenNames.forEach(n=>{const created=ss.getSheetByName(n);if(created)ss.deleteSheet(created);});
      previous.forEach(s=>s.setName(s.getName().replace(/_ANTERIOR$/,'')));
      if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,SHEET_WIDTH).clearContent();
      if(rows.length)sh.getRange(2,1,rows.length,SHEET_WIDTH).setValues(rows);
      file.setName(name);file.setDescription(description);SpreadsheetApp.flush();
    }
  };
}
// Audit trail of every closure written to this file (latest 20).
function closureRevisions_(target,manifest,operationId){
  const prior=target?(target.metadata.revisions||[{closedAt:target.metadata.inventoryManifest.closedAt,
    operationId:target.metadata.operationId,itemCount:target.metadata.inventoryManifest.itemCount}]):[];
  return prior.concat([{closedAt:manifest.closedAt,operationId,itemCount:manifest.itemCount,membershipHash:manifest.membershipHash}]).slice(-20);
}
function allowedRoots_(){
  const props=PropertiesService.getScriptProperties().getProperties();
  const configured=Object.entries(props).filter(([k])=>k.startsWith('ROOT_')).map(([k,v])=>driveFolderId_(v,k));
  return [...new Set([...configured,...Object.values(CFG.driveRoots).filter(Boolean).map(v=>driveFolderId_(v,'CFG.driveRoots'))])];
}
function belongsToRoot_(file,rootIds){
  const queue=[],parents=file.getParents(),seen=new Set();while(parents.hasNext())queue.push(parents.next());
  while(queue.length){const f=queue.shift();if(rootIds.includes(f.getId()))return true;if(seen.has(f.getId()))continue;seen.add(f.getId());
    const pp=f.getParents();while(pp.hasNext())queue.push(pp.next());}return false;
}
function readFinalInventory_(p){
  const id=String(p.spreadsheetId||'');if(!/^[a-zA-Z0-9_-]+$/.test(id))throw new Error('Identificador inválido');
  const file=DriveApp.getFileById(id),parents=file.getParents();let final=false;
  while(parents.hasNext())if(parents.next().getName()==='Archivos Finales')final=true;
  if(!final||!belongsToRoot_(file,allowedRoots_()))throw new Error('Archivo fuera de las carpetas de cierres autorizadas');
  const ss=SpreadsheetApp.openById(id),meta=ss.getSheetByName('__INVENTORY_MANIFEST');
  if(!meta){
    if(!/^\d{4}$/.test(String(p.center||'')))throw new Error('Cierre antiguo: indique el centro exacto');
    const legacy=p.gid!==undefined?ss.getSheets().find(s=>String(s.getSheetId())===String(p.gid)):ss.getSheetByName(String(p.center));
    if(!legacy||legacy.getName()!==String(p.center))throw new Error('La pestaña no corresponde al centro');
    const legacySpec=layoutSpec_(null);
    validateHeaders_(legacy,legacySpec);
    return {schemaVersion:null,headers:legacySpec.headers,rows:legacy.getLastRow()>1?legacy.getRange(2,1,legacy.getLastRow()-1,legacySpec.width).getValues():[],
      manifest:null,legacy:true,sheetName:legacy.getName(),gid:legacy.getSheetId(),spreadsheetId:id,
      spreadsheetTimeZone:ss.getSpreadsheetTimeZone(),modifiedAt:file.getLastUpdated().toISOString()};
  }
  const manifest=JSON.parse(meta.getRange(1,1).getValue());
  if(p.center&&String(p.center)!==String(manifest.center))throw new Error('Centro incorrecto');
  if(p.gid!==undefined&&String(p.gid)!==String(manifest.gid))throw new Error('Pestaña incorrecta');
  const sh=ss.getSheets().find(s=>s.getSheetId()===Number(manifest.gid));if(!sh)throw new Error('Pestaña del cierre ausente');
  const spec=layoutSpec_(manifest.schemaVersion);
  validateHeaders_(sh,spec);
  const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,spec.width).getValues():[];
  manifest.members=meta.getLastRow()>1?meta.getRange(2,1,meta.getLastRow()-1,1).getValues().map(r=>r[0]):[];
  const actual=rows.map(r=>rowToObject_(r,spec)).map(InventoryContract.member).sort();
  if(actual.length!==manifest.itemCount||JSON.stringify(actual)!==JSON.stringify(manifest.members.slice().sort()))throw new Error('El contenido del cierre no coincide con su manifiesto');
  return {schemaVersion:spec.version||manifest.schemaVersion||null,headers:spec.headers,rows,manifest,sheetName:sh.getName(),gid:sh.getSheetId(),spreadsheetId:id,spreadsheetTimeZone:ss.getSpreadsheetTimeZone(),modifiedAt:file.getLastUpdated().toISOString()};
}
function getHistory_(type,center){
  const root=getRootFolderForType_(type),centers=[];
  if(center)centers.push(String(center));else{const it=root.getFolders();while(it.hasNext()){const f=it.next();if(/^\d{4}$/.test(f.getName()))centers.push(f.getName());}}
  const history=[];
  centers.forEach(c=>{const cs=root.getFoldersByName(c);while(cs.hasNext()){const fs=cs.next().getFoldersByName('Archivos Finales');while(fs.hasNext()){const files=fs.next().getFiles();while(files.hasNext()){
    const f=files.next();let metadata;try{metadata=JSON.parse(f.getDescription()||'{}');}catch(_){continue;}
    const m=metadata.inventoryManifest;if(!m||metadata.complete===false)continue;
    if(type&&String(m.type)!==String(type))continue;
    history.push({fileId:f.getId(),fileName:f.getName(),driveUrl:f.getUrl(),spreadsheetUrl:f.getUrl()+'#gid='+m.gid,
      inventoryId:m.inventoryId,center:c,type:m.type,closedAt:m.closedAt,modifiedAt:f.getLastUpdated().toISOString(),manifest:m,totalItems:m.itemCount,source:'GOOGLE_DRIVE'});
  }}}});
  return history;
}


function photoDateTag_(value){
  const tz=Session.getScriptTimeZone()||'America/La_Paz';
  if(!value)return Utilities.formatDate(new Date(),tz,'yyyy-MM-dd');
  const raw=String(value).trim();
  // A date-only value represents a calendar day, not midnight UTC.
  const dateOnly=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(dateOnly)return dateOnly[1]+'-'+dateOnly[2]+'-'+dateOnly[3];
  const parsed=new Date(value);
  if(!Number.isFinite(parsed.getTime()))throw new Error('Fecha de foto inválida');
  return Utilities.formatDate(parsed,tz,'yyyy-MM-dd');
}
function savePhotoDirectly_(p){
  const category=String(p.category||p.photoType||'malestado').toLowerCase().includes('just')?'justificaciones':'malestado';
  const photo=savePhotoIfAny_(p,p.center,p.type,p.sku||p.SKU||p.barcode,category);
  if(!photo)throw new Error('Falta una imagen válida');
  return {photo,category,sku:p.sku,center:p.center};
}
function savePhotoIfAny_(p,center,type,sku,category){
  const isJust=p.action==='saveJustification'||String(p.category||p.photoType||'').toLowerCase().includes('just');
  let value;
  if(category==='justificaciones')value=p.photoJustificacion||p.justificationPhoto||(isJust?(p.photoBase64||p.photoUrl||p.photo):null);
  else if(!isJust)value=p.photoBase64||p.foto_mal_estado||p.photoUrl||p.photo;
  if(!value)return null;
  if(typeof value!=='string')throw new Error('Imagen inválida');
  const specificPhotoKey=category==='justificaciones'?'PHOTOS_JUSTIFICATIONS_ROOT_ID':'PHOTOS_MALESTADO_ROOT_ID';
  const specificPhotoRoot=property_(specificPhotoKey)||CFG.photoRoots[category];
  const photoRoot=property_('PHOTOS_ROOT_ID');
  const roots=allowedRoots_().concat(
    Object.entries(CFG.photoRoots).map(([kind,id])=>driveFolderId_(property_(kind==='justificaciones'?'PHOTOS_JUSTIFICATIONS_ROOT_ID':'PHOTOS_MALESTADO_ROOT_ID')||id,'PHOTOS_'+kind.toUpperCase()+'_ROOT_ID')),
    specificPhotoRoot?[driveFolderId_(specificPhotoRoot,specificPhotoKey)]:[],
    photoRoot?[driveFolderId_(photoRoot,'PHOTOS_ROOT_ID')]:[]
  );
  if(value.startsWith('https://')){
    const match=value.match(/^https:\/\/(?:drive\.google\.com|lh3\.googleusercontent\.com)\/(?:file\/d\/|d\/|.*[?&]id=)([-\w]+)/);
    if(!match)throw new Error('La foto debe ser base64 o una referencia válida de Drive');
    const f=DriveApp.getFileById(match[1]);
    if(!f.getMimeType().startsWith('image/')||!belongsToRoot_(f,roots))throw new Error('Foto fuera de la carpeta autorizada');
    return {id:f.getId(),name:f.getName(),url:f.getUrl(),mimeType:f.getMimeType()};
  }
  const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(value);
  if(!match)throw new Error('Formato inválido: use JPEG, PNG o WebP base64');
  const bytes=Utilities.base64Decode(match[2]);if(!bytes.length||bytes.length>10*1024*1024)throw new Error('Tamaño inválido (máximo 10 MB)');
  if(!/^\d{4}$/.test(String(center||'')))throw new Error('Centro inválido para foto');
  const tag=photoDateTag_(p.date||p.fecha);
  const categoryPhotoKey=category==='justificaciones'?'PHOTOS_JUSTIFICATIONS_ROOT_ID':'PHOTOS_MALESTADO_ROOT_ID';
  const categoryPhotoRoot=property_(categoryPhotoKey)||CFG.photoRoots[category];
  const photosRoot=property_('PHOTOS_ROOT_ID');
  const categoryRoot=Boolean(categoryPhotoRoot);
  let folder=categoryRoot
    ?getDriveFolder_(categoryPhotoRoot,categoryPhotoKey)
    :(photosRoot?getDriveFolder_(photosRoot,'PHOTOS_ROOT_ID'):getRootFolderForType_(type));
  const pathSegments=categoryRoot
    ?[tag,String(center)+' '+String(type||'CICLICO')]
    :['fotos',category,tag,String(center)+' '+String(type||'CICLICO')];
  pathSegments.forEach(seg=>{folder=getOrCreateFolder_(folder,seg);});
  const ext=match[1]==='image/png'?'.png':match[1]==='image/webp'?'.webp':'.jpg';
  const cleanPhotoNamePart=value=>String(value||'').trim().replace(/[\\/:*?"<>|]/g,'_').slice(0,100);
  const cleanSku=cleanPhotoNamePart(sku)||'SKU';
  const cleanWarehouse=cleanPhotoNamePart(p.almacen||p.warehouse)||'ALMACEN';
  const name=(category==='justificaciones'?'JUST-':'')+cleanSku+'-'+cleanWarehouse+ext;
  // Drive permits duplicate names; preserve each distinct evidence image.
  const file=folder.createFile(Utilities.newBlob(bytes,match[1],name));
  if(property_('PHOTO_LINK_SHARING')==='true')file.setSharing(DriveApp.Access.ANYONE_WITH_LINK,DriveApp.Permission.VIEW);
  return {id:file.getId(),name:file.getName(),url:file.getUrl(),mimeType:file.getMimeType(),folderId:folder.getId(),folderName:folder.getName()};
}
function getReferencePhotoBySku_(sku){
  const root=property_('REFERENCE_PHOTOS_FOLDER_ID');if(!root||!sku)return null;
  const files=DriveApp.getFolderById(root).getFiles(),key=InventoryContract.identity(sku);
  while(files.hasNext()){
    const f=files.next();if(!f.getMimeType().startsWith('image/'))continue;
    const basename=InventoryContract.identity(f.getName().replace(/\.[^.]+$/,''));
    if(basename!==key)continue;
    return {id:f.getId(),name:f.getName(),mimeType:f.getMimeType(),viewUrl:f.getUrl(),
      downloadUrl:'https://drive.google.com/uc?export=view&id='+f.getId(),thumbnailUrl:'https://drive.google.com/thumbnail?id='+f.getId()+'&sz=w800'};
  }
  return null;
}
function asegurarTodasLasColumnas(){
  const lock=LockService.getScriptLock();lock.waitLock(25000);
  try{spreadsheet_().getSheets().filter(s=>/^\d{4}$/.test(s.getName())).forEach(ensureColumns_);SpreadsheetApp.flush();}
  finally{lock.releaseLock();}
  SpreadsheetApp.getUi().alert('Columnas verificadas. No se reordenaron ni sobrescribieron datos.');
}
// Only center tabs (four digits) qualify, so BD_BASE and the hidden tabs can never be selected.
function centerSheetsToClean_(ss,answer){
  const choice=String(answer||'').trim().toUpperCase();
  const centers=ss.getSheets().filter(s=>/^\d{4}$/.test(s.getName()));
  if(choice==='TODOS'){if(!centers.length)throw new Error('No hay pestañas de centro para limpiar');return centers;}
  if(!/^\d{4}$/.test(choice))throw new Error('Escriba un código de centro de cuatro dígitos o TODOS');
  const selected=centers.filter(s=>s.getName()===choice);
  if(!selected.length)throw new Error('No existe la pestaña del centro '+choice);
  return selected;
}
function limpiarHojasCentros(){
  const ui=SpreadsheetApp.getUi(),ss=spreadsheet_();
  const asked=ui.prompt('Limpiar hojas de centros','Escriba el código del centro (ej. 1120) o TODOS.',ui.ButtonSet.OK_CANCEL);
  if(asked.getSelectedButton()!==ui.Button.OK)return;
  const sheets=centerSheetsToClean_(ss,asked.getResponseText());
  // Validate every tab before any write: a tab with other headers stops the cleanup untouched.
  sheets.forEach(s=>validateHeaders_(s));
  const confirmed=ui.alert('Confirmar limpieza','Se borrarán todas las filas desde la fila 2 de: '+sheets.map(s=>s.getName()).join(', ')+'.\n'
    +'Se conservan encabezados y formato. BD_BASE y las pestañas ocultas no se tocan.\n'
    +'Hágalo solo si esos centros no tienen un inventario abierto: los conteos pendientes de llegar a la hoja ya no encontrarían su producto.\n\n¿Continuar?',ui.ButtonSet.YES_NO);
  if(confirmed!==ui.Button.YES)return;
  const lock=LockService.getScriptLock();lock.waitLock(25000);
  let cleared=0;
  try{
    sheets.forEach(sh=>{
      const rows=sh.getLastRow()-1;
      if(rows>0){sh.getRange(2,1,rows,SHEET_WIDTH).clearContent();cleared+=rows;}
    });
    SpreadsheetApp.flush();
  }finally{lock.releaseLock();}
  ui.alert('Limpieza terminada. Filas borradas: '+cleared+'. Cargue el maestro con "Actualizar maestros desde BD_BASE".');
}
function distribuirBaseACentros(){
  const lock=LockService.getScriptLock();lock.waitLock(25000);
  try{
    const ss=spreadsheet_(),base=ss.getSheetByName('BD_BASE');if(!base||base.getLastRow()<2)throw new Error('BD_BASE no existe o está vacía');
    const all=base.getDataRange().getValues(),headers=all.shift().map(headerKey_);
    const centerIndex=headers.findIndex(h=>['centro','center','codigocentro'].includes(h));
    if(centerIndex<0)throw new Error('Falta columna en BD_BASE: centro (determina la hoja de destino)');
    // Source headers in BD_BASE map, by name, to the master columns of each center sheet.
    const sourceHeaders=[
      ['SKU',['codigo','sku'],true], ['Codigo_Barras',['codigobarras']], ['Descripcion',['descripcion','descipcion'],true],
      ['Ubicacion',['ubic','ubicacion'],true], ['Ubicacion_1',['ubicacion1']], ['Ubicacion_2',['ubicacion2']],
      ['Sobrestock',['sobrestock','ubicsobrestock','ubicacionsobrestock']], ['Almacen',['almacen'],true],
      ['Clasificacion_ABC',['clasificacioncentro','clasificacioncen','clasificacionabc'],true], ['Unidad',['unidad']],
      ['Costo_Unitario',['valor','costounitario'],true], ['Stock_Sistema',['stock','stocksistema'],true]
    ].filter(([key])=>COL[key]);
    const indexes=sourceHeaders.map(([key,aliases,required])=>{
      const matches=headers.map((h,i)=>aliases.includes(h)?i:-1).filter(i=>i>=0);
      if(matches.length>1)throw new Error('Columnas ambiguas en BD_BASE: '+aliases.join(' / '));
      if(required&&!matches.length)throw new Error('Falta columna en BD_BASE: '+aliases[0]);
      return [COL[key]-1,matches.length?matches[0]:-1];
    });
    // Columns BD_BASE does not bring keep what the center sheet already has.
    const keptTargets=indexes.filter(([,idx])=>idx<0).map(([target])=>target);
    const groups={};
    all.filter(r=>r.some(InventoryContract.has)).forEach(r=>{
      const center=String(r[centerIndex]).trim();
      if(!/^\d{4}$/.test(center))throw new Error('Centro inválido en BD_BASE: '+center+' (se requiere un código de cuatro dígitos)');
      const row=Array(SHEET_WIDTH).fill('');indexes.forEach(([target,idx])=>{if(idx>=0)row[target]=r[idx]??'';});
      const item=rowToObject_(row);if(!item.SKU)throw new Error('SKU vacío en BD_BASE');
      if (!groups[center]) groups[center] = [];
      groups[center].push(rowValues_(item));
    });
    // Validate all existing sheets and all incoming identities before any write.
    Object.entries(groups).forEach(([center,rows])=>{
      const keys=rows.map(r=>InventoryContract.member(rowToObject_(r)));
      const repeated=[...new Set(keys.filter((key,i)=>keys.indexOf(key)!==i))];
      if(repeated.length)throw new Error('Duplicados en BD_BASE, centro '+center+' (código, almacén y ubicación): '+repeated.slice(0,10).join(' '));
      const sh=ss.getSheetByName(center);if(!sh)return;
      validateHeaders_(sh);
      if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,SHEET_WIDTH).getValues().forEach(r=>rowToObject_(r));
    });
    let skipped=0;
    Object.entries(groups).forEach(([center,incoming])=>{
      const sh=ss.getSheetByName(center)||ss.insertSheet(center);ensureColumns_(sh);
      const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,SHEET_WIDTH).getValues():[];
      const map=new Map(rows.map((r,i)=>[InventoryContract.member(rowToObject_(r)),i]));
      incoming.forEach(row=>{
        const key=InventoryContract.member(rowToObject_(row));
        if(map.has(key)){const i=map.get(key);if(InventoryContract.has(rows[i][COL.Stock_Total-1])){skipped++;return;}
          keptTargets.forEach(target=>{row[target]=rows[i][target];});
          rows[i]=row;
        }else{map.set(key,rows.length);rows.push(row);}
      });
      if(sh.getMaxRows()<rows.length+1)sh.insertRowsAfter(sh.getMaxRows(),rows.length+1-sh.getMaxRows());
      if(rows.length)sh.getRange(2,1,rows.length,SHEET_WIDTH).setValues(rows);
    });
    SpreadsheetApp.flush();
    SpreadsheetApp.getUi().alert('Maestros actualizados. Filas contadas conservadas: '+skipped);
  }finally{lock.releaseLock();}
}

// One time per spreadsheet: takes the center tabs from the previous order (M = Cantidad Física Final)
// to this model. Columns are moved, not rewritten, so each value and format travels with its column.
function reordenarColumnasModeloMensual(){
  const ui=SpreadsheetApp.getUi(),ss=spreadsheet_(),previous=layoutSpec_(InventoryContract.weeklyVersion);
  // Validate every tab before any change: a tab with other headers stops everything untouched.
  const pending=ss.getSheets().filter(s=>/^\d{4}$/.test(s.getName())).filter(sh=>{
    try{validateHeaders_(sh);return false;}catch(_){validateHeaders_(sh,previous);return true;}
  });
  if(!pending.length){ui.alert('Las hojas de centros ya tienen el modelo mensual. No se cambió nada.');return;}
  const confirmed=ui.alert('Reordenar columnas','Se reordenarán las columnas de: '+pending.map(s=>s.getName()).join(', ')+'.\n'
    +'Antes se guarda una copia de respaldo de todo el archivo en Drive. Los conteos y justificaciones se conservan.\n'
    +'Nadie debe estar contando mientras se ejecuta.\n\n¿Continuar?',ui.ButtonSet.YES_NO);
  if(confirmed!==ui.Button.YES)return;
  const lock=LockService.getScriptLock();lock.waitLock(25000);
  let backup;
  try{
    const before=key=>previous.columns.indexOf(key);
    // M changes meaning (final quantity -> final difference); every value is computed before moving anything.
    const plans=pending.map(sh=>{
      const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,SHEET_WIDTH).getValues():[];
      return {sh,differences:rows.map(r=>{
        const final=r[before('Cantidad_Fisica_Final')];
        return [InventoryContract.has(final)?InventoryContract.number(final,'Cantidad Fisica Final en '+sh.getName())
          -InventoryContract.number(r[before('Stock_Sistema')],'Stock Sistema en '+sh.getName()):''];
      })};
    });
    const stamp=Utilities.formatDate(new Date(),Session.getScriptTimeZone()||'America/La_Paz','yyyyMMdd_HHmmss');
    const source=DriveApp.getFileById(ss.getId());
    backup=source.makeCopy(source.getName()+' - respaldo antes de reordenar '+stamp).getName();
    plans.forEach(({sh,differences})=>{
      const order=previous.columns.map(key=>key==='Cantidad_Fisica_Final'?'Diferencia_Neta_Final':key);
      SHEET_COLUMNS.forEach((key,target)=>{
        const current=order.indexOf(key);
        if(current===target)return;
        sh.moveColumns(sh.getRange(1,current+1,sh.getMaxRows(),1),target+1);
        order.splice(target,0,order.splice(current,1)[0]);
      });
      sh.getRange(1,1,1,SHEET_WIDTH).setValues([DEFAULT_HEADERS]);
      if(differences.length){
        const m=sh.getRange(2,COL.Diferencia_Neta_Final,differences.length,1);
        m.setNumberFormat('0.##########');m.setValues(differences);
      }
      validateHeaders_(sh);
    });
    SpreadsheetApp.flush();
  }finally{lock.releaseLock();}
  ui.alert('Columnas reordenadas en '+pending.length+' hojas. Respaldo en Drive: '+backup);
}

function originalStock_(p,item){
  const ss=spreadsheet_();let sh=ss.getSheetByName('_INVENTORY_ORIGINAL_STOCK');
  if(!sh){sh=ss.insertSheet('_INVENTORY_ORIGINAL_STOCK');sh.appendRow(['Identity','OriginalStock','Fecha']);sh.hideSheet();}
  const key=hash_(JSON.stringify([p.inventoryId||'',p.center,InventoryContract.member(item)]));
  if(sh.getLastRow()>1){const found=sh.getRange(2,1,sh.getLastRow()-1,1).createTextFinder(key).matchEntireCell(true).useRegularExpression(false).findNext();
    if(found)return sh.getRange(found.getRow(),2).getValue();}
  const original=InventoryContract.number(item.Stock_Sistema,'Stock_Sistema');
  sh.appendRow([key,original,new Date()]);return original;
}
