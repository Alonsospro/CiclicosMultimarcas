const storagePath = require('./storagePath');
const config = require('../config');
const auditService = require('./auditService');
const counterReliability = require('./counterReliability');
const contract = require('./inventoryContract');
const metricsSources = require('./metricsSourceService');
const reportBreakdown = require('./reportBreakdown');
// Centers where several people hold the role but only one signs the report.
const REPORT_WAREHOUSE_MANAGER = {'1120': 'Ignacio Suarez Justiniano'};
const getInventoryIdentifier = metricsSources.getInventoryIdentifier || (value => {
  const str = typeof value === 'string'
    ? value
    : (value?.id || value?.inventoryId || value?.fileName || value?.name || '');
  const clean = String(str).replace(/\.json$/i, '').replace(/_FINAL_.*$/i, '').trim();
  const match = clean.match(/-(\d+(?:\.\d+)?)$/);
  if (match) return match[1];
  const parts = clean.split('-');
  if (parts.length > 1) {
    const last = parts[parts.length - 1].trim();
    if (last && !isNaN(Number(last))) return last;
  }
  return '';
});

// Calendar month in Bolivia: an inventory created on the night of day 31 belongs to that month, not to the next UTC one.
const monthFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit' });
function monthOf(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return String(value).slice(0, 7);
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? monthFormat.format(date) : '';
}

// Same order as the source service; test doubles of that service may not provide it.
const closureOrder = metricsSources.closureOrder || ((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

function parseDateParam(val, isEndOfDay = false) {
  if (!val || val === 'undefined' || val === 'null' || val === '') return null;
  const d = new Date(val);
  if (isNaN(d.getTime())) return null;
  if (isEndOfDay && typeof val === 'string' && val.length <= 10) {
    d.setHours(23, 59, 59, 999);
  }
  return d;
}

function isValidDate(d) {
  return d instanceof Date && !isNaN(d.getTime());
}

// Sheets returns dates in the spreadsheet locale (d/M/yyyy), which Date.parse reads as month/day.
function reviewTime(value) {
  const local = String(value ?? '').trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (local) return Date.UTC(+local[3], local[2] - 1, +local[1], +(local[4] || 0), +(local[5] || 0), +(local[6] || 0));
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// The latest explanation actually written, whichever round it belongs to: a recounted
// item can have only its first or only its second justification.
function latestJustification(item) {
  const latest = [
    { text: item.Comentario_Justificacion, at: reviewTime(item.Fecha_Primera_Justificacion) },
    { text: item.Comentario_Justificacion_2, at: reviewTime(item.Fecha_Justificacion_2) }
  ].filter(review => String(review.text ?? '').trim())
    .reduce((current, review) => !current || review.at >= current.at ? review : current, null);
  return latest ? latest.text : (item.Razon_Justificacion_2 || item.Razon || item.Comentario || item.Justificacion || '');
}

function parseCurrencyOrNumber(val, fallback = 0) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : val;
  let str = String(val).trim();
  let isNegative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    isNegative = true;
    str = str.slice(1, -1).trim();
  }
  // Clean currency symbols, letters, spaces
  str = str.replace(/[^0-9.,+-]/g, '');
  if (!str) return fallback;

  if (str.includes('.') && str.includes(',')) {
    const lastDot = str.lastIndexOf('.');
    const lastComma = str.lastIndexOf(',');
    if (lastDot > lastComma) {
      // 1,234.56 -> dot is decimal
      str = str.replace(/,/g, '');
    } else {
      // 1.234,56 -> comma is decimal
      str = str.replace(/\./g, '').replace(',', '.');
    }
  } else if (str.includes(',')) {
    const parts = str.split(',');
    if (parts.length > 2) {
      // 1,000,000 -> multiple commas are thousands
      str = str.replace(/,/g, '');
    } else if (parts.length === 2) {
      // Single comma in Spanish locales (Bolivia): comma is decimal separator (e.g. 15,50 or 136,397 or 3073,5711072)
      str = str.replace(',', '.');
    }
  }
  let n = parseFloat(str);
  if (isNaN(n)) return fallback;
  if (isNegative) n = -Math.abs(n);
  return n;
}

function isCountPending(item) {
  return [item.Estado_Conteo, item.Estado_Conteo_Fisico, item.Estado, item.estado, item.status]
    .some(value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase().replace(/[_-]+/g, ' ').trim() === 'FALTA CONTEO');
}

// Cache for calculated metrics responses (TTL 30 seconds, keyed by query params)
const metricsCalculationCache = new Map();
const METRICS_CALCULATION_CACHE_TTL = 30000; // 30s TTL

function invalidateMetricsCache({sources = false} = {}) {
  metricsCalculationCache.clear();
  if (sources) metricsSources.invalidate();
}

// Count day in Bolivia. Sheets writes d/M/yyyy, which Date.parse would read as month/day.
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit' });
function countDay(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '').trim())) return String(value).trim();
  const local = String(value ?? '').trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (local) return `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}`;
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dayFormat.format(date) : '';
}

// How the month advanced: every line of the selected inventories (open ones too) by the day of its
// first count, and the result of each closed inventory in date order.
function monthTimeline(inventories, closures, isClosed) {
  const centers = {};
  inventories.forEach(inv => {
    const code = inv.center || 'GENERAL';
    const found = config.findCenter(code);
    const entry = centers[code] = centers[code] || { name: found ? `${found.code} - ${found.name}` : code, lines: 0, counted: 0, inventories: 0, closed: 0, byDay: {} };
    entry.inventories += 1;
    if (isClosed(inv)) entry.closed += 1;
    (inv.items || []).forEach(item => {
      entry.lines += 1;
      const physical = item.Stock_Fisico !== undefined ? item.Stock_Fisico : item.stock_fisico;
      if (!contract.has(physical) && !contract.has(item.Fecha_Ultimo_Conteo)) return;
      entry.counted += 1;
      const day = countDay(item.Fecha_Ultimo_Conteo) || countDay(inv.closedAt) || countDay(inv.createdAt);
      if (day) entry.byDay[day] = (entry.byDay[day] || 0) + 1;
    });
  });
  return {
    centers,
    closures: closures.map(closure => ({ id: closure.id, name: closure.name, type: closure.type || '', center: closure.center || 'GENERAL', number: closure.number || '', date: closure.date, eri: closure.eri,
      totalUnits: closure.totalUnits, exactUnits: closure.exactUnits, totalCodes: closure.totalCodes, exactCodes: closure.exactCodes,
      totalValue: closure.totalValue, exactValue: closure.exactValue }))
  };
}

class MetricsService {
  constructor() {
    this.invDir = storagePath.getInventoriesDirectory();
    this.historyDir = storagePath.getHistoryDirectory();
  }

  async getAllInventoriesData(filters = {}) {
    return metricsSources.load(filters);
  }

  async getDashboardMetrics({ type = 'TODOS', center = 'TODOS', inventoryId = 'TODOS', inventoryIds = [], period = 'TODO', month = null, startDate = null, endDate = null, forceRefresh = false, includeExcluded = false, listOnly = false }) {
    if (forceRefresh) {
      this.invalidateCache({sources:true});
    }

    // Sanitize input values
    const cleanType = (!type || type === 'undefined' || type === 'null') ? 'TODOS' : type;
    const cleanCenter = (!center || center === 'undefined' || center === 'null') ? 'TODOS' : center;
    const cleanInventoryId = (!inventoryId || inventoryId === 'undefined' || inventoryId === 'null') ? 'TODOS' : inventoryId;
    const cleanInventoryIds = [...new Set((Array.isArray(inventoryIds) ? inventoryIds : [])
      .map(id => String(id || '').trim()).filter(Boolean))].sort();
    const cleanPeriod = (!period || period === 'undefined' || period === 'null') ? 'TODO' : period;

    // Month periods follow the month the inventory was created in, whenever it was closed.
    const nowMonth = monthOf(new Date());
    const [nowYear, nowMonthNumber] = nowMonth.split('-').map(Number);
    const creationMonth = cleanPeriod === 'ESTE_MES' ? nowMonth
      : cleanPeriod === 'MES_ANTERIOR' ? (nowMonthNumber === 1 ? `${nowYear - 1}-12` : `${nowYear}-${String(nowMonthNumber - 1).padStart(2, '0')}`)
      : cleanPeriod === 'MES_ESPECIFICO' && /^\d{4}-\d{2}$/.test(String(month || '')) ? month : null;

    // Check calculation cache
    const cacheKey = `${cleanType}_${cleanCenter}_${cleanInventoryId}_${JSON.stringify(cleanInventoryIds)}_${cleanPeriod}_${creationMonth || ''}_${startDate || ''}_${endDate || ''}_${includeExcluded ? 'include-excluded' : 'default-exclusions'}`;
    const nowTs = Date.now();
    const cachedItem = metricsCalculationCache.get(cacheKey);
    if (!listOnly && !forceRefresh && cachedItem && (nowTs - cachedItem.timestamp < METRICS_CALCULATION_CACHE_TTL)) {
      return cachedItem.data;
    }

    // Compute start and end dates based on period preset if provided
    let effectiveStartDate = parseDateParam(startDate, false);
    let effectiveEndDate = parseDateParam(endDate, true);

    // A selected inventory week is identified by its inventory number suffix,
    // while createdAt/closedAt remain available as recorded metadata.
    if (cleanPeriod === 'SEMANA_ESPECIFICA') {
      effectiveStartDate = null;
      effectiveEndDate = null;
    }

    const now = new Date();
    if (cleanPeriod === 'HOY') {
      effectiveStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      effectiveEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (cleanPeriod === 'ESTA_SEMANA') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Monday
      const monday = new Date(now);
      monday.setDate(diff);
      monday.setHours(0, 0, 0, 0);
      effectiveStartDate = monday;
      effectiveEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (creationMonth) {
      effectiveStartDate = null;
      effectiveEndDate = null;
    }

    const checkDateRange = (dateVal) => {
      if (!isValidDate(effectiveStartDate) && !isValidDate(effectiveEndDate)) return true;
      const d = dateVal ? new Date(dateVal) : null;
      if (!isValidDate(d)) return true; // Keep record if date is unknown to avoid missing items
      if (isValidDate(effectiveStartDate) && d < effectiveStartDate) return false;
      if (isValidDate(effectiveEndDate) && d > effectiveEndDate) return false;
      return true;
    };

    const inventories = await this.getAllInventoriesData({type:cleanType, center:cleanCenter, inventoryId:cleanInventoryId, month:creationMonth,
      startDate:isValidDate(effectiveStartDate) ? effectiveStartDate.toISOString() : null,
      endDate:isValidDate(effectiveEndDate) ? effectiveEndDate.toISOString() : null,
      refresh: forceRefresh, includeExcluded, listOnly, inventoryIds: cleanInventoryIds});
    // The selector, consolidation and reports share the same set of parent inventories.
    const eligible = inventories.filter(inv => {
      if (inv.parentInventoryId || String(inv.inventoryId || inv.id || '').startsWith('REC-')) return false;
      if (cleanType !== 'TODOS' && inv.type !== cleanType) return false;
      if (!['TODOS','GLOBAL'].includes(cleanCenter) && !config.isSameCenter(inv.center, cleanCenter)) return false;
      if (creationMonth) return monthOf(inv.creationDate || inv.launchedAt || inv.createdAt || inv.closedAt) === creationMonth;
      return checkDateRange(inv.closedAt || inv.createdAt);
    });
    const isGroupFilter = String(cleanInventoryId || '').startsWith('GRUPO:');
    const groupSuffix = isGroupFilter ? String(cleanInventoryId).slice(6) : null;
    const matching = cleanInventoryIds.length
      ? eligible.filter(inv => cleanInventoryIds.some(id => metricsSources.matchesId(inv, id)))
      : cleanInventoryId === 'TODOS'
        ? eligible
        : (isGroupFilter
            ? eligible.filter(inv => getInventoryIdentifier(inv) === groupSuffix)
            : eligible.filter(inv => metricsSources.matchesId(inv, cleanInventoryId)));
    // Consolidated figures must match the final files: an inventory still in
    // progress only appears when it is selected on its own.
    const isClosedInventory = inv => !!inv.isHistory || String(inv.status || '').toUpperCase() === 'REVISADO';
    const explicitSelection = cleanInventoryIds.length > 0 || (cleanInventoryId !== 'TODOS' && !isGroupFilter);
    const selected = explicitSelection ? matching : matching.filter(isClosedInventory);
    const excludedInProgress = explicitSelection ? [] : matching.filter(inv => !isClosedInventory(inv))
      .map(inv => ({id:inv.id, name:inv.name, center:inv.center, status:inv.status, totalItems:inv.totalItems ?? (inv.items || []).length}));
    const sourceDiagnostics = selected.map(inv => ({id:inv.id, name:inv.name, center:inv.center,
      spreadsheetUrl:inv.spreadsheetUrl || inv.driveUrl, ...inv.sourceValidation}));
    if (cleanInventoryIds.length) {
      const matchedIds = new Set(selected.flatMap(inv => [inv.id, inv.inventoryId, inv.fileId].filter(Boolean).map(String)));
      cleanInventoryIds.filter(id => !matchedIds.has(id)).forEach(id => sourceDiagnostics.push({id,
        center:cleanCenter, status:'unavailable', issues:['El inventario no está disponible para los filtros seleccionados.']}));
    } else if (cleanInventoryId !== 'TODOS' && !selected.length) sourceDiagnostics.push({id:cleanInventoryId,
      center:cleanCenter, status:'unavailable', issues:[isGroupFilter ? `No se encontraron inventarios para el Grupo ${groupSuffix}.` : 'El inventario no está disponible para los filtros seleccionados.']});
    const discoveryIssues = inventories.discoveryIssues || [];
    if (cleanInventoryId === 'TODOS') sourceDiagnostics.push(...discoveryIssues);
    const filtered = selected.filter(inv => !inv.sourceValidation || inv.sourceValidation.status === 'valid');
    const metricsValid = filtered.length > 0;
    const metricsComplete = metricsValid && selected.length === filtered.length &&
      sourceDiagnostics.every(row => !row.status || ['valid', 'not_requested'].includes(row.status)) &&
      (cleanInventoryId !== 'TODOS' || discoveryIssues.length === 0);
    const option = inv => ({id:inv.id, inventoryId:inv.inventoryId, name:inv.name, inventoryName:inv.inventoryName || null, type:inv.type,
      center:inv.center, status:inv.status, createdAt:inv.closedAt || inv.createdAt,
      totalItems:inv.totalItems ?? (inv.items || []).length, isHistory:!!inv.isHistory,
      aliases:inv.aliases || [], driveFileId:inv.driveFileId,
      groupId: getInventoryIdentifier(inv),
      closureFiles: inv.closureFiles, membershipHash: inv.manifest?.membershipHash,
      spreadsheetUrl:inv.spreadsheetUrl || inv.driveUrl, previousSpreadsheetUrl:inv.previousSpreadsheetUrl, sourceValidation:inv.sourceValidation});
    const availableInventories = eligible.map(option).sort((a,b) => (Date.parse(b.createdAt)||0) - (Date.parse(a.createdAt)||0));
    if (listOnly) return {listOnly:true, availableInventories, discoveryIssues};

    function calculateGroupSummary(groupInvs) {
      let totalUnits = 0;
      let totalSysUnits = 0;
      let totalSysValue = 0;
      let totalSkus = 0;
      let totalSkusExact1er = 0;
      let totalSkusExactFinal = 0;
      let totalLocs = 0;
      let exactLocs = 0;
      let itemsCuadrados1erUnits = 0;
      let itemsCuadradosFinalUnits = 0;
      let itemsCuadradosFinalCount = 0;
      let discrepanciasFinalCount = 0;
      let initialDiffCost = 0;
      let finalDiffCost = 0;
      let exactValueFinal = 0;
      let sobrantesCost = 0;
      let faltantesCost = 0;
      let eriPieceSystemUnits = 0;
      let eriPieceAbsDiffInitial = 0;
      let eriPieceAbsDiffFinal = 0;
      let eriPieceRows = 0;
      let eriPieceExactInitial = 0;
      let eriPieceExactFinal = 0;

      (groupInvs || []).forEach(inv => {
        (inv.items || []).forEach(item => {
          let it = item;
          try {
            if (contract.isWeekly(item)) it = contract.normalize(item);
          } catch (_) {}

          const rawCost = it.Costo_Unitario !== undefined ? it.Costo_Unitario : (it.costo_unitario || 0);
          const unitCost = parseCurrencyOrNumber(rawCost, 0);
          // Final results are reconciled against the file's K (rewritten by a cyclic CUADRA);
          // the first count and the system totals use the original system stock when known.
          const fileSysStock = parseCurrencyOrNumber(it.Stock_Sistema !== undefined ? it.Stock_Sistema : (it.stock_sistema || 0), 0);
          const originalSys = contract.isWeekly(it) || !contract.has(it.Stock_Sistema_Original) ? null
            : parseCurrencyOrNumber(it.Stock_Sistema_Original, null);
          const sysStock = Number.isFinite(originalSys) ? originalSys : fileSysStock;
          const rawPhys = it.Stock_Fisico !== undefined ? it.Stock_Fisico : it.stock_fisico;
          const isAudited = rawPhys !== null && rawPhys !== undefined && rawPhys !== '';
          const physStock = isAudited ? parseCurrencyOrNumber(rawPhys, 0) : 0;
          const damaged = parseCurrencyOrNumber(it.Mal_estado !== undefined ? it.Mal_estado : 0, 0);
          const total1er = physStock + damaged;

          totalUnits += total1er;
          totalSysUnits += sysStock;
          totalSysValue += (sysStock * unitCost);
          totalSkus++;

          if (isAudited) {
            totalLocs++;
            if (contract.locationScore(it) === 1) exactLocs++;
          }

          let finQty = null;
          try {
            finQty = contract.finalQuantity(it);
          } catch (_) {}
          const finalPhysical = finQty !== null && finQty !== undefined ? finQty : total1er;
          const finalDiff = finalPhysical - fileSysStock;
          const pendingCount = isCountPending(it);
          const finalCost = Math.abs(finalDiff * unitCost);

          const initDiff = total1er - sysStock;
          if (isAudited && !pendingCount) {
            eriPieceSystemUnits += sysStock;
            eriPieceAbsDiffInitial += Math.abs(initDiff);
            eriPieceAbsDiffFinal += Math.abs(finalDiff);
            eriPieceRows++;
            if (initDiff === 0) eriPieceExactInitial++;
            if (finalDiff === 0) eriPieceExactFinal++;
          }
          const initCost = Math.abs(initDiff * unitCost);
          initialDiffCost += initCost;
          finalDiffCost += finalCost;
          exactValueFinal += Math.max(0, sysStock - Math.abs(finalDiff)) * unitCost;

          if (initDiff === 0) {
            totalSkusExact1er++;
            itemsCuadrados1erUnits += sysStock;
          }

          if (finalDiff === 0) {
            totalSkusExactFinal++;
            itemsCuadradosFinalUnits += sysStock;
            itemsCuadradosFinalCount++;
          } else {
            discrepanciasFinalCount++;
            if (finalDiff > 0) sobrantesCost += finalCost;
            else faltantesCost += finalCost;
          }
        });
      });

      const eriItemFinal = eriPieceSystemUnits > 0
        ? parseFloat((Math.max(0, 1 - eriPieceAbsDiffFinal / eriPieceSystemUnits) * 100).toFixed(1))
        : (eriPieceRows > 0 ? parseFloat(((eriPieceExactFinal / eriPieceRows) * 100).toFixed(1)) : 100.0);
      const eriItemInicial = eriPieceSystemUnits > 0
        ? parseFloat((Math.max(0, 1 - eriPieceAbsDiffInitial / eriPieceSystemUnits) * 100).toFixed(1))
        : (eriPieceRows > 0 ? parseFloat(((eriPieceExactInitial / eriPieceRows) * 100).toFixed(1)) : 100.0);
      const eriMonetarioFinal = totalSysValue > 0
        ? parseFloat((Math.max(0, Math.min(100, (exactValueFinal / totalSysValue) * 100))).toFixed(1))
        : 100.0;
      const eruPercent = totalLocs > 0
        ? parseFloat(((exactLocs / totalLocs) * 100).toFixed(1))
        : 100.0;

      return {
        eriItemFinal,
        eriItemInicial,
        eriMonetarioFinal,
        eruPercent,
        totalUnits: totalSysUnits || totalUnits,
        totalSkus,
        totalExactSkus: totalSkusExactFinal,
        itemsCuadradosFinal: itemsCuadradosFinalCount,
        discrepanciasFinal: discrepanciasFinalCount,
        totalFinalDiffCost: Math.round(finalDiffCost * 100) / 100,
        sobrantesCost: Math.round(sobrantesCost * 100) / 100,
        faltantesCost: Math.round(faltantesCost * 100) / 100
      };
    }

    // Grouping by inventory suffix identifier
    const groupsMap = new Map();
    availableInventories.forEach(inv => {
      const suffix = inv.groupId || getInventoryIdentifier(inv);
      const key = suffix || 'otros';
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          groupId: key,
          suffix,
          label: suffix ? `Semana ${Number(suffix) || suffix}` : 'Inventarios sin numeración',
          inventories: [],
          rawInventories: [],
          totalItems: 0,
          centers: new Set()
        });
      }
      const grp = groupsMap.get(key);
      grp.inventories.push(inv);
      const raw = eligible.find(e => e.id === inv.id);
      if (raw) grp.rawInventories.push(raw);
      grp.totalItems += (inv.totalItems || 0);
      if (inv.center) grp.centers.add(inv.center);
    });

    const inventoryGroups = Array.from(groupsMap.values()).map(g => ({
      groupId: g.groupId,
      suffix: g.suffix,
      label: g.label,
      totalItems: g.totalItems,
      inventoryCount: g.inventories.length,
      centers: Array.from(g.centers).sort(),
      inventories: g.inventories,
      metrics: calculateGroupSummary(g.rawInventories)
    })).sort((a, b) => {
      const numA = Number(a.groupId);
      const numB = Number(b.groupId);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.groupId.localeCompare(b.groupId);
    });

    const allDates = eligible.map(inv => inv.closedAt || inv.createdAt).filter(Boolean);
    const earliestInventoryDate = allDates.length
      ? allDates.map(d => new Date(d)).filter(d => !isNaN(d.getTime())).sort((a,b) => a - b)[0]?.toISOString() || '2026-10-12T00:00:00.000Z'
      : '2026-10-12T00:00:00.000Z';

    const selectedInventory = (cleanInventoryId !== 'TODOS' || cleanInventoryIds.length > 0) && selected.length === 1
      ? option(selected[0])
      : (cleanInventoryIds.length > 1 && selected.length > 0
          ? {
              id: `SELECCION:${cleanInventoryIds.length}`,
              name: `Selección ${creationMonth ? 'mensual ' : ''}(${selected.length} inventarios)`,
              center: cleanCenter !== 'TODOS' ? cleanCenter : 'Todos los centros',
              type: cleanType !== 'TODOS' ? cleanType : 'Cíclico',
              totalItems: selected.reduce((sum, inv) => sum + (inv.totalItems ?? (inv.items || []).length ?? 0), 0),
              isGroup: true,
              inventoryCount: selected.length,
              inventories: selected.map(option)
            }
          : (isGroupFilter && selected.length > 0
          ? {
              id: cleanInventoryId,
              name: `Consolidado Semana ${Number(groupSuffix) || groupSuffix}`,
              center: cleanCenter !== 'TODOS' ? cleanCenter : 'Todos los centros',
              type: cleanType !== 'TODOS' ? cleanType : 'Cíclico',
              totalItems: selected.reduce((sum, inv) => sum + (inv.totalItems ?? (inv.items || []).length ?? 0), 0),
              isGroup: true,
              groupId: groupSuffix,
              inventoryCount: selected.length,
              inventories: selected.map(option)
            }
          : null));

    // Retrieve audit logs for tracking worker edit counts on items
    const auditLogs = auditService.getAuditLogs({
      center: (cleanCenter && cleanCenter !== 'TODOS') ? cleanCenter : 'GLOBAL',
      startDate: isValidDate(effectiveStartDate) ? effectiveStartDate.toISOString() : null,
      endDate: isValidDate(effectiveEndDate) ? effectiveEndDate.toISOString() : null,
      limit: 10000
    });

    // Map worker edits: track how many times each worker re-edited the same item or requested unlocks
    const workerEditsMap = {};
    auditLogs.forEach(log => {
      const isEditAction = log.action === 'COUNT_MODIFIED' || log.action === 'COUNT_UNLOCK_REQUESTED' || (log.action === 'COUNT_REGISTERED' && log.previousQty !== null && log.previousQty !== undefined);
      if (isEditAction && log.user) {
        const u = log.user;
        if (!workerEditsMap[u]) {
          workerEditsMap[u] = {
            totalReEdits: 0,
            reEditedItemsMap: {},
            reEditHistory: []
          };
        }

        workerEditsMap[u].totalReEdits++;
        const itemKey = log.sku || log.itemId || log.targetId || 'UNKNOWN';
        if (!workerEditsMap[u].reEditedItemsMap[itemKey]) {
          workerEditsMap[u].reEditedItemsMap[itemKey] = 0;
        }
        workerEditsMap[u].reEditedItemsMap[itemKey]++;

        workerEditsMap[u].reEditHistory.push({
          inventoryId: log.inventoryId,
          sku: log.sku,
          location: log.location || '-',
          previousQty: log.previousQty,
          newQty: log.newQty !== undefined ? log.newQty : log.previousQty,
          timestamp: log.timestamp,
          reason: log.reason || (log.action === 'COUNT_UNLOCK_REQUESTED' ? 'Solicitud de desbloqueo para rectificación' : 'Modificación de conteo previo'),
          action: log.action,
          malEstado: log.malEstado || 0
        });
      }
    });

    let totalItemsPlanned = 0;
    let totalItemsAudited = 0;
    let totalExactItems = 0; // Ubicaciones cuadradas individuales
    let totalDiscrepantItems = 0; // Discrepancias por ubicación o daño
    
    // ERI (Exactitud de Registro de Inventario por SKU sumando todas las ubicaciones físicas)
    let totalSkusPlanned = 0;
    let totalSkusAudited = 0;
    let totalSkusExact = 0;

    // Ítems cuadrados stats
    let exactItemsTotalUnits = 0;
    let exactItemsTotalValue = 0;

    // Sobrantes y Faltantes
    let sobrantesItemsCount = 0;
    let sobrantesUnits = 0;
    let sobrantesCost = 0;

    let faltantesItemsCount = 0;
    let faltantesUnits = 0;
    let faltantesCost = 0;

    // Impacto Financiero
    let totalAuditedSystemValue = 0;
    let totalAuditedSystemUnits = 0;
    let eriPieceSystemUnits = 0;
    let eriPieceAbsDiffInitial = 0;
    let eriPieceAbsDiffFinal = 0;
    let eriPieceAuditedRows = 0;
    let eriPieceExactInitialRows = 0;
    let eriPieceExactFinalRows = 0;
    let totalFinalPhysicalUnits = 0;
    let totalAbsoluteDiffCost = 0;
    let totalInitialDiffCost = 0;
    let totalInitialNetDiffCost = 0;
    let totalFinalDiffCost = 0;
    let totalFinalNetDiffCost = 0;
    let initialSobrantesCost = 0;
    let initialFaltantesCost = 0;
    let finalSobrantesCost = 0;
    let finalFaltantesCost = 0;
    let finalDamagedCost = 0;
    let finalDamagedItems = 0;
    let reconciledCount = 0;
    let totalDamagedItems = 0;
    let finalDamagedRows = 0;
    let totalDamagedCost = 0;

    // Multi-location ERU tracking (Evaluando cada estante/ubicación individual)
    const weeklyMetrics = filtered.some(inv => inv.items?.some(contract.isWeekly));
    let totalLocationsEvaluated = 0;
    let exactMatchingLocations = 0;

    // ERI 1er Conteo y ERI Final
    let totalSkusExactFirstCount = 0;
    let totalSkusExactFinal = 0;
    let totalRecountsDone = 0;

    // Métricas Pareadas: Primer Conteo (Columna O: Diferencia)
    let itemsCuadrados1erCount = 0;
    let itemsCuadrados1erUnits = 0;
    let itemsCuadrados1erValue = 0;
    let discrepancias1erCount = 0;
    let sobrantes1erCount = 0;
    let sobrantes1erUnits = 0;
    let sobrantes1erCost = 0;
    let faltantes1erCount = 0;
    let faltantes1erUnits = 0;
    let faltantes1erCost = 0;

    // Métricas Pareadas: Estado Final (Última diferencia completada entre Columna AM, AB y O)
    let itemsCuadradosFinalCount = 0;
    let itemsCuadradosFinalUnits = 0;
    let itemsCuadradosFinalValue = 0;
    let discrepanciasFinalCount = 0;
    let sobrantesFinalCount = 0;
    let sobrantesFinalUnits = 0;
    let sobrantesFinalCost = 0;
    let faltantesFinalCount = 0;
    let faltantesFinalUnits = 0;
    let faltantesFinalCost = 0;
    let subsanadosCount = 0;

    // Breakdown maps
    const abcBreakdown = {
      A: { total: 0, exact: 0, diffCost: 0, surplusCost: 0, deficitCost: 0, damagedCost: 0 },
      B: { total: 0, exact: 0, diffCost: 0, surplusCost: 0, deficitCost: 0, damagedCost: 0 },
      C: { total: 0, exact: 0, diffCost: 0, surplusCost: 0, deficitCost: 0, damagedCost: 0 }
    };

    const centerBreakdown = {};
    const workerStatsMap = {};
    const discrepanciesList = [];
    const multiLocationSkusList = [];
    const reportCollector = reportBreakdown.createCollector();

    filtered.forEach(inv => {
      const invCenter = inv.center || 'GENERAL';
      const centerObj = config.findCenter(invCenter);
      const centerDisplayName = centerObj ? `${centerObj.code} - ${centerObj.name}` : invCenter;

      if (!centerBreakdown[invCenter]) {
        centerBreakdown[invCenter] = {
          center: invCenter,
          centerName: centerDisplayName,
          totalPlanned: 0,
          totalAudited: 0,
          exact: 0,
          discrepancies: 0,
          sobrantesCount: 0,
          faltantesCount: 0,
          sobrantesUnits: 0,
          faltantesUnits: 0,
          diffCost: 0,
          surplusCost: 0,
          deficitCost: 0,
          // ERI: por SKU sumando todo el stock físico de sus ubicaciones
          skusAudited: 0,
          skusExact: 0,
          // ERU: por estante/ubicación individual
          locationsEvaluated: 0,
          locationsExact: 0
        };
      }

      reportCollector.addInventory({ center: invCenter, centerName: centerDisplayName, id: inv.id, closedAt: inv.closedAt || inv.createdAt,
        duration: reportBreakdown.inventoryDuration(inv, { centerName: centerDisplayName,
          finished: !!inv.isHistory || !!inv.isFinalized || ['REVISADO', 'FINALIZADO', 'COMPLETO', 'CERRADO', 'ARCHIVADO'].includes(String(inv.status || '').toUpperCase()) }) });

      // Track multi-locations per inventory & SKU
      const invSkuMap = {};

      inv.items.forEach(item => {
        const weekly = contract.isWeekly(item) || contract.isWeeklyType(inv.type);
        if (weekly) item = contract.normalize(contract.isWeekly(item) ? item : { ...item, Schema_Version: contract.weeklyVersion });
        totalItemsPlanned++;
        centerBreakdown[invCenter].totalPlanned++;

        const rawUnitCost = item.Costo_Unitario !== undefined ? item.Costo_Unitario :
          (item.costo_unitario !== undefined ? item.costo_unitario :
          (item.costo !== undefined ? item.costo :
          (item.Costo !== undefined ? item.Costo :
          (item.unit_cost !== undefined ? item.unit_cost : 0))));
        const unitCost = parseCurrencyOrNumber(rawUnitCost, 0);

        const rawSys = item.Stock_Sistema !== undefined ? item.Stock_Sistema : (item.stock_sistema || item.stockSistema || 0);
        let stockSistema = parseCurrencyOrNumber(rawSys, 0);
        // Cyclic CUADRA overwrites column K with the counted quantity and zeroes the
        // differences. The original system stock, kept by the app when justifying, is
        // the real starting point for the first count.
        const rawOriginalSystem = weekly ? null : item.Stock_Sistema_Original;
        const originalSystem = rawOriginalSystem !== undefined && rawOriginalSystem !== null && String(rawOriginalSystem).trim() !== ''
          ? parseCurrencyOrNumber(rawOriginalSystem, null) : null;
        const hasOriginalSystem = Number.isFinite(originalSystem);
        if (hasOriginalSystem) stockSistema = originalSystem;

        const rawDamaged = item.Mal_estado !== undefined ? item.Mal_estado : (item.mal_estado || item.malEstado || 0);
        const damaged = parseCurrencyOrNumber(rawDamaged, 0);
        const damagedCost = damaged * unitCost;

        const rawPhys = item.Stock_Fisico !== undefined ? item.Stock_Fisico : (item.stock_fisico || item.stockFisico);
        const isAudited = rawPhys !== null && rawPhys !== undefined && rawPhys !== '';
        let stockFisico = isAudited ? parseCurrencyOrNumber(rawPhys, 0) : null;

        const isCuadra = !weekly && (String(item.corroboracion || '').toUpperCase().trim() === 'CUADRA' || String(item.corroborationStatus || '').toUpperCase().trim() === 'CUADRA');
        if (isCuadra && isAudited && !hasOriginalSystem) {
          stockSistema = stockFisico;
        }

        let diff = 0;
        const rawDiff = item.Diferencia !== undefined ? item.Diferencia : (item.diferencia || null);
        if (isCuadra) {
          diff = 0;
        } else if (rawDiff !== null && rawDiff !== undefined && rawDiff !== '') {
          diff = parseCurrencyOrNumber(rawDiff, isAudited ? (stockFisico - stockSistema) : 0);
        } else if (isAudited) {
          diff = stockFisico - stockSistema;
        }

        // Multi-location grouping by SKU & distinct locations across columns D, E, F
        const skuKey = weekly ? JSON.stringify([item.SKU || item.id, item.Almacen]) : (item.SKU || item.id);
        if (!invSkuMap[skuKey]) {
          invSkuMap[skuKey] = {
            sku: item.SKU || item.id,
            weekly,
            descripcion: item.Descripcion || '',
            categoria: item.Categoria || 'GENERAL',
            abc: (item.Clasificacion_ABC || 'C').toUpperCase(),
            unitCost,
            center: invCenter,
            inventoryId: inv.id,
            inventoryName: inv.name,
            locations: []
          };
        }

        // 1er Conteo: Stock Total (Columna L)
        let stockTotal1 = null;
        if (item.Stock_Total !== undefined && item.Stock_Total !== null && String(item.Stock_Total).trim() !== '') {
          stockTotal1 = parseCurrencyOrNumber(item.Stock_Total, 0);
        } else if (isAudited) {
          stockTotal1 = (stockFisico !== null ? stockFisico : 0) + damaged;
        }

        // Reconteo 1: Stock Total Reconteo 1 (Columna Y)
        const rawStockTotalRec1 = (item.Stock_Total_Reconteo !== undefined && item.Stock_Total_Reconteo !== null && String(item.Stock_Total_Reconteo).trim() !== '') ? item.Stock_Total_Reconteo : null;
        const rawRecPhys1 = (item.Reconteo_Fisico !== undefined && item.Reconteo_Fisico !== null && String(item.Reconteo_Fisico).trim() !== '') ? item.Reconteo_Fisico : ((item.Reconteo !== undefined && item.Reconteo !== null && String(item.Reconteo).trim() !== '') ? item.Reconteo : null);
        const rawRecDam1 = (item.Reconteo_Mal_Estado !== undefined && item.Reconteo_Mal_Estado !== null && String(item.Reconteo_Mal_Estado).trim() !== '') ? item.Reconteo_Mal_Estado : ((item.Malestado_Reconteo !== undefined && item.Malestado_Reconteo !== null && String(item.Malestado_Reconteo).trim() !== '') ? item.Malestado_Reconteo : null);
        const hasDateRec1 = !!(item.Fecha_Reconteo && String(item.Fecha_Reconteo).trim() !== '');

        const hasRec1 = (rawStockTotalRec1 !== null) || (rawRecPhys1 !== null) || hasDateRec1;
        let stockTotalRec1 = null;
        if (rawStockTotalRec1 !== null) {
          stockTotalRec1 = parseCurrencyOrNumber(rawStockTotalRec1, 0);
        } else if (rawRecPhys1 !== null || hasDateRec1) {
          stockTotalRec1 = parseCurrencyOrNumber(rawRecPhys1, 0) + parseCurrencyOrNumber(rawRecDam1, 0);
        }

        // Reconteo 2: Stock Total Reconteo 2 (Columna AJ)
        const rawStockTotalRec2 = (item.Stock_Total_Reconteo_2 !== undefined && item.Stock_Total_Reconteo_2 !== null && String(item.Stock_Total_Reconteo_2).trim() !== '') ? item.Stock_Total_Reconteo_2 : null;
        const rawRecPhys2 = (item.Reconteo_2 !== undefined && item.Reconteo_2 !== null && String(item.Reconteo_2).trim() !== '') ? item.Reconteo_2 : ((item.Reconteo_Fisico_2 !== undefined && item.Reconteo_Fisico_2 !== null && String(item.Reconteo_Fisico_2).trim() !== '') ? item.Reconteo_Fisico_2 : null);
        const rawRecDam2 = (item.Malestado_Reconteo_2 !== undefined && item.Malestado_Reconteo_2 !== null && String(item.Malestado_Reconteo_2).trim() !== '') ? item.Malestado_Reconteo_2 : ((item.Reconteo_Mal_Estado_2 !== undefined && item.Reconteo_Mal_Estado_2 !== null && String(item.Reconteo_Mal_Estado_2).trim() !== '') ? item.Reconteo_Mal_Estado_2 : null);
        const hasDateRec2 = !!(item.Fecha_Reconteo_2 && String(item.Fecha_Reconteo_2).trim() !== '');

        const hasRec2 = (rawStockTotalRec2 !== null) || (rawRecPhys2 !== null) || hasDateRec2;
        let stockTotalRec2 = null;
        if (rawStockTotalRec2 !== null) {
          stockTotalRec2 = parseCurrencyOrNumber(rawStockTotalRec2, 0);
        } else if (rawRecPhys2 !== null || hasDateRec2) {
          stockTotalRec2 = parseCurrencyOrNumber(rawRecPhys2, 0) + parseCurrencyOrNumber(rawRecDam2, 0);
        }

        if (hasRec1 || hasRec2) totalRecountsDone++;

        // Determinación de los últimos datos según los conteos realizados:
        // 1. Si hubo 2do reconteo: Stock Total Reconteo 2 (Columna AJ)
        // 2. Si hubo 1er reconteo: Stock Total Reconteo 1 (Columna Y)
        // 3. Si no hubo reconteo: Stock Total 1er Conteo (Columna L)
        let stockFinal = null;
        let conteoStage = 0; // 0 = 1er conteo, 1 = reconteo 1, 2 = reconteo 2

        if (hasRec2 && stockTotalRec2 !== null) {
          stockFinal = stockTotalRec2;
          conteoStage = 2;
        } else if (hasRec1 && stockTotalRec1 !== null) {
          stockFinal = stockTotalRec1;
          conteoStage = 1;
        } else {
          stockFinal = stockTotal1;
          conteoStage = 0;
        }

        const reconteoMalEstado = hasRec1 ? (rawRecDam1 !== null ? parseCurrencyOrNumber(rawRecDam1, 0) : 0) : 0;
        let reconteoFisico = hasRec1 ? (rawRecPhys1 !== null ? parseCurrencyOrNumber(rawRecPhys1, null) : null) : null;

        // Collect all distinct locations for this item across columns D (Ubicacion), E (Ubicacion_1), F (Ubicacion_2)
        const distinctItemLocations = [];
        const locNameSet = new Set();
        const registerLoc = (lName, isAdd = false) => {
          const cleanLoc = String(lName || '').trim();
          if (cleanLoc && !locNameSet.has(cleanLoc.toUpperCase())) {
            locNameSet.add(cleanLoc.toUpperCase());
            distinctItemLocations.push({ name: cleanLoc, isAdd });
          }
        };

        registerLoc(item.Ubicacion || item.ubicacion, false);
        registerLoc(item.Ubicacion_1 || item.ubicacion1 || item.Ubicacion1, true);
        registerLoc(item.Ubicacion_2 || item.ubicacion2 || item.Ubicacion2, true);
        if (Array.isArray(item.additionalLocations)) {
          item.additionalLocations.forEach(al => {
            const strLoc = (typeof al === 'string' ? al : (al && al.location ? al.location : '')).trim();
            if (strLoc) registerLoc(strLoc, true);
          });
        }
        if (distinctItemLocations.length === 0) {
          distinctItemLocations.push({ name: 'SIN_UBICACION', isAdd: false });
        }

        // 1. PRIMER CONTEO (Columna O: Diferencia)
        // Regla del usuario: cruce entre stock del sistema (Col K) con la diferencia del primer conteo (Col O).
        // Si en Col O el valor == 0 -> se considera que no hay diferencia (exacto / cuadra).
        // Si en Col O es > 0 -> sobrante. Si < 0 -> faltante.
        // A cyclic partial justification leaves only what remains in its latest difference column;
        // the system stock stays the original, so the counted difference is still known.
        let settled = null;
        try { settled = contract.differenceDetail(item); } catch (_) { /* Unreadable rows use their columns below. */ }
        const isPartialCyclic = !weekly && !!settled && settled.justified !== 0 && settled.remaining !== 0;
        const firstCountPartial = isPartialCyclic && conteoStage === 0 && stockTotal1 !== null;
        let diff1 = 0;
        const firstCountAgainstOriginal = hasOriginalSystem && stockTotal1 !== null;
        if (firstCountAgainstOriginal) {
          diff1 = stockTotal1 - originalSystem;
        } else if (firstCountPartial) {
          diff1 = stockTotal1 - stockSistema;
        } else if (item.Diferencia !== undefined && item.Diferencia !== null && String(item.Diferencia).trim() !== '') {
          diff1 = Number(item.Diferencia);
        } else if (stockTotal1 !== null) {
          diff1 = stockTotal1 - stockSistema;
        } else if (stockFisico !== null) {
          diff1 = (stockFisico + damaged) - stockSistema;
        }

        const rawDiffCost1 = item.Costo_Diferencia !== undefined ? item.Costo_Diferencia :
          (item.costo_diferencia !== undefined ? item.costo_diferencia :
          (item.Diferencia_Costo !== undefined ? item.Diferencia_Costo : null));
        let diffCost1 = firstCountAgainstOriginal || firstCountPartial ? diff1 * unitCost : (rawDiffCost1 !== null && rawDiffCost1 !== '' && rawDiffCost1 !== undefined)
          ? parseCurrencyOrNumber(rawDiffCost1, diff1 * unitCost)
          : (diff1 * unitCost);
        if (diffCost1 === 0 && diff1 !== 0 && unitCost > 0) {
          diffCost1 = diff1 * unitCost;
        }
        const absDiffCost1 = Math.abs(diffCost1);
        const isExact1 = (diff1 === 0);

        // 2. ESTADO FINAL (Dinámico según Reconteo 2 [Col AM], Reconteo 1 [Col AB] o 1er Conteo [Col O])
        // Regla del usuario: cruce con la diferencia final de Col AB o Col AM (si hay segundo reconteo).
        // Si el valor == 0 -> no hay diferencia. Si > 0 -> sobrante. Si < 0 -> faltante.
        let diffFinal = null;
        let diffCostFinal = null;
        let finalStage = 0; // 0 = 1er conteo, 1 = reconteo 1, 2 = reconteo 2

        const hasColAM = item.Diferencia_Final_2 !== undefined && item.Diferencia_Final_2 !== null && String(item.Diferencia_Final_2).trim() !== '';
        const hasColAB = item.Diferencia_Final !== undefined && item.Diferencia_Final !== null && String(item.Diferencia_Final).trim() !== '';

        if (hasColAM) {
          diffFinal = Number(item.Diferencia_Final_2);
          finalStage = 2;
          const rawC2 = item.Costo_Diferencia_Final_2;
          diffCostFinal = (rawC2 !== undefined && rawC2 !== null && String(rawC2).trim() !== '')
            ? parseCurrencyOrNumber(rawC2, diffFinal * unitCost)
            : (diffFinal * unitCost);
        } else if (hasRec2 && stockTotalRec2 !== null) {
          diffFinal = stockTotalRec2 - stockSistema;
          finalStage = 2;
          diffCostFinal = diffFinal * unitCost;
        } else if (hasColAB) {
          diffFinal = Number(item.Diferencia_Final);
          finalStage = 1;
          const rawC1 = item.Costo_Diferencia_Final;
          diffCostFinal = (rawC1 !== undefined && rawC1 !== null && String(rawC1).trim() !== '')
            ? parseCurrencyOrNumber(rawC1, diffFinal * unitCost)
            : (diffFinal * unitCost);
        } else if (hasRec1 && stockTotalRec1 !== null) {
          diffFinal = stockTotalRec1 - stockSistema;
          finalStage = 1;
          diffCostFinal = diffFinal * unitCost;
        } else {
          diffFinal = diff1;
          diffCostFinal = diffCost1;
          finalStage = 0;
        }

        const latestDecision = String(contract.has(item.Estado_Justificacion_2) ? item.Estado_Justificacion_2 : (item.Estado || ''))
          .toUpperCase().replace(/_/g, ' ').trim();
        if (!weekly && (isCuadra || item.corroboracion === 'CUADRA' || latestDecision === 'CUADRA' || latestDecision === 'JUSTIFICADO')) {
          diffFinal = 0;
          diffCostFinal = 0;
        }
        if (isPartialCyclic) {
          stockFinal = settled.physical + settled.justified;
          diffFinal = settled.remaining;
          diffCostFinal = diffFinal * unitCost;
        }

        if (weekly) {
          stockFinal = contract.finalQuantity(item);
          finalStage = contract.latestStage(item);
          diffFinal = isAudited ? stockFinal - stockSistema : null;
          diffCostFinal = isAudited ? diffFinal * unitCost : null;
        }
        if (diffCostFinal === 0 && diffFinal !== 0 && unitCost > 0) {
          diffCostFinal = diffFinal * unitCost;
        }
        const absDiffCostFinal = Math.abs(diffCostFinal);
        const isExactFinal = (diffFinal === 0);

        distinctItemLocations.forEach(locInfo => {
          invSkuMap[skuKey].locations.push({
            id: `${item.id}-${locInfo.name}`,
            memberKey: contract.member(item),
            ubicacion: locInfo.name,
            almacen: item.Almacen || item.almacen || '',
            isAdditionalLocation: locInfo.isAdd,
            stockSistema,
            stockFisico,
            reconteoFisico,
            reconteoMalEstado,
            stockTotal1,
            hasRec1,
            stockTotalRec1,
            hasRec2,
            stockTotalRec2,
            stockFinal,
            conteoStage,
            diferencia: isAudited ? diff : null,
            diff1: isAudited ? diff1 : null,
            diffFinal: isAudited ? diffFinal : null,
            isExact1,
            isExactFinal,
            malEstado: damaged,
            responsable: item.Responsable || 'Sin Asignar',
            estado: item.Estado || 'Pendiente',
            modificationCount: item.modificationCount || 0,
            isCuadra,
            corroboracion: item.corroboracion || null
          });
        });

        if (!isAudited) return;

        const pendingCount = isCountPending(item);
        if (!pendingCount) {
          eriPieceSystemUnits += stockSistema;
          eriPieceAbsDiffInitial += Math.abs(diff1);
          eriPieceAbsDiffFinal += Math.abs(diffFinal);
          eriPieceAuditedRows++;
          if (isExact1) eriPieceExactInitialRows++;
          if (isExactFinal) eriPieceExactFinalRows++;
        }

        totalItemsAudited++;
        totalAuditedSystemUnits += stockSistema;
        totalAuditedSystemValue += (stockSistema * unitCost);
        const finalPhysicalUnits = weekly
          ? contract.finalQuantity(item)
          : (stockFinal ?? stockTotal1 ?? stockFisico ?? 0);
        totalFinalPhysicalUnits += Number(finalPhysicalUnits) || 0;
        centerBreakdown[invCenter].totalAudited++;
        centerBreakdown[invCenter].auditedSystemValue = (centerBreakdown[invCenter].auditedSystemValue || 0) + (stockSistema * unitCost);
        centerBreakdown[invCenter].auditedSystemUnits = (centerBreakdown[invCenter].auditedSystemUnits || 0) + stockSistema;

        let matchedUnits1 = 0;
        if (isExact1) {
          itemsCuadrados1erCount++;
          centerBreakdown[invCenter].itemsExactFirstCount = (centerBreakdown[invCenter].itemsExactFirstCount || 0) + 1;
          const stockVal1 = stockTotal1 !== null ? stockTotal1 : (stockFisico || 0);
          matchedUnits1 = stockSistema > 0 ? stockSistema : stockVal1;
          itemsCuadrados1erUnits += matchedUnits1;
          itemsCuadrados1erValue += (matchedUnits1 * unitCost);
          centerBreakdown[invCenter].itemsExactFirstUnits = (centerBreakdown[invCenter].itemsExactFirstUnits || 0) + matchedUnits1;
        } else {
          discrepancias1erCount++;
          if (diff1 > 0) {
            sobrantes1erCount++;
            sobrantes1erUnits += diff1;
            sobrantes1erCost += absDiffCost1;
            initialSobrantesCost += absDiffCost1;
            matchedUnits1 = Math.max(0, stockSistema - diff1);
          } else {
            faltantes1erCount++;
            faltantes1erUnits += Math.abs(diff1);
            faltantes1erCost += absDiffCost1;
            initialFaltantesCost += absDiffCost1;
            matchedUnits1 = Math.max(0, stockSistema - Math.abs(diff1));
          }
          itemsCuadrados1erUnits += matchedUnits1;
          itemsCuadrados1erValue += (matchedUnits1 * unitCost);
          centerBreakdown[invCenter].itemsExactFirstUnits = (centerBreakdown[invCenter].itemsExactFirstUnits || 0) + matchedUnits1;
        }
        totalInitialDiffCost += absDiffCost1;
        centerBreakdown[invCenter].initialDiffCost = (centerBreakdown[invCenter].initialDiffCost || 0) + absDiffCost1;
        totalInitialNetDiffCost += Number(diffCost1) || 0;

        let matchedUnitsFinal = 0;
        if (isExactFinal) {
          itemsCuadradosFinalCount++;
          centerBreakdown[invCenter].itemsExactFinal = (centerBreakdown[invCenter].itemsExactFinal || 0) + 1;
          const stockFinalVal = (finalStage === 2 ? stockTotalRec2 : (finalStage === 1 ? stockTotalRec1 : stockTotal1)) || stockFisico || 0;
          matchedUnitsFinal = stockSistema > 0 ? stockSistema : stockFinalVal;
          itemsCuadradosFinalUnits += matchedUnitsFinal;
          itemsCuadradosFinalValue += (matchedUnitsFinal * unitCost);
          centerBreakdown[invCenter].itemsExactFinalUnits = (centerBreakdown[invCenter].itemsExactFinalUnits || 0) + matchedUnitsFinal;
          centerBreakdown[invCenter].exact++;
          if (!isExact1) {
            subsanadosCount++;
          }
        } else {
          discrepanciasFinalCount++;
          centerBreakdown[invCenter].discrepancies++;
          if (diffFinal > 0) {
            sobrantesFinalCount++;
            sobrantesFinalUnits += diffFinal;
            sobrantesFinalCost += absDiffCostFinal;
            finalSobrantesCost += absDiffCostFinal;
            centerBreakdown[invCenter].sobrantesCount++;
            centerBreakdown[invCenter].sobrantesUnits += diffFinal;
            centerBreakdown[invCenter].surplusCost += absDiffCostFinal;
            matchedUnitsFinal = Math.max(0, stockSistema - diffFinal);
          } else {
            faltantesFinalCount++;
            faltantesFinalUnits += Math.abs(diffFinal);
            faltantesFinalCost += absDiffCostFinal;
            finalFaltantesCost += absDiffCostFinal;
            centerBreakdown[invCenter].faltantesCount++;
            centerBreakdown[invCenter].faltantesUnits += Math.abs(diffFinal);
            centerBreakdown[invCenter].deficitCost += absDiffCostFinal;
            matchedUnitsFinal = Math.max(0, stockSistema - Math.abs(diffFinal));
          }
          itemsCuadradosFinalUnits += matchedUnitsFinal;
          itemsCuadradosFinalValue += (matchedUnitsFinal * unitCost);
          centerBreakdown[invCenter].itemsExactFinalUnits = (centerBreakdown[invCenter].itemsExactFinalUnits || 0) + matchedUnitsFinal;
        }
        totalFinalDiffCost += absDiffCostFinal;
        totalFinalNetDiffCost += Number(diffCostFinal) || 0;

        const isAdditionalLoc = !!item.isAdditionalLocation;
        const hasRec = (hasRec1 || hasRec2);
        const finalPhys = weekly || isPartialCyclic ? stockFinal : (finalStage === 2 ? stockTotalRec2 : (finalStage === 1 ? stockTotalRec1 : stockFisico));
        const finalDamaged = (finalStage === 2 ? (rawRecDam2 !== null ? Number(rawRecDam2) : 0) : (finalStage === 1 ? reconteoMalEstado : damaged));

        if (damaged > 0) {
          totalDamagedItems += damaged;
          totalDamagedCost += damagedCost;
        }
        finalDamagedItems += finalDamaged;
        finalDamagedCost += (finalDamaged * unitCost);
        if (finalDamaged > 0) finalDamagedRows++;

        centerBreakdown[invCenter].valueExactFirst = (centerBreakdown[invCenter].valueExactFirst || 0) + matchedUnits1 * unitCost;
        centerBreakdown[invCenter].valueExactFinal = (centerBreakdown[invCenter].valueExactFinal || 0) + matchedUnitsFinal * unitCost;

        reportCollector.addLine({
          center: invCenter,
          centerName: centerDisplayName,
          warehouse: item.Almacen || item.almacen || '',
          abc: (item.Clasificacion_ABC || 'C').toUpperCase(),
          systemUnits: stockSistema,
          value: stockSistema * unitCost,
          unitsExact1: matchedUnits1,
          unitsExact: matchedUnitsFinal,
          valueExact1: matchedUnits1 * unitCost,
          valueExact: matchedUnitsFinal * unitCost,
          diff1,
          diffFinal,
          cost1: absDiffCost1,
          costFinal: absDiffCostFinal,
          damageUnits: finalDamaged,
          damageCost: finalDamaged * unitCost
        });

        if ((hasRec || weekly) && isExactFinal && !isExact1) {
          reconciledCount++;
        }

        // Registrar en la lista de discrepancias si hubo discrepancia en 1er conteo o en final
        if (!isExact1 || !isExactFinal || damaged > 0 || finalDamaged > 0) {
          let tipoDiscrepancia = 'CUADRADO';
          if (diffFinal > 0) tipoDiscrepancia = 'SOBRANTE';
          else if (diffFinal < 0) tipoDiscrepancia = 'FALTANTE';
          else if (!isExact1 && isExactFinal) tipoDiscrepancia = 'SUBSANADO';
          else if (damaged > 0) tipoDiscrepancia = 'AVERIA_DANADO';

          discrepanciesList.push({
            id: item.id,
            inventoryId: inv.id,
            inventoryName: inv.name,
            center: invCenter,
            centerName: centerDisplayName,
            sku: item.SKU,
            descripcion: item.Descripcion,
            ubicacion: item.Ubicacion || '-',
            isAdditionalLocation: isAdditionalLoc,
            stockSistema,
            stockFisico,
            reconteoFisico,
            reconteoMalEstado,
            diferencia: diffFinal,
            diferencia1erConteo: diff1,
            diferenciaFinal: diffFinal,
            costoUnitario: unitCost,
            costoDiferencia: diffCostFinal,
            absCostoDiferencia: absDiffCostFinal,
            costoDiferencia1erConteo: diffCost1,
            absCostoDiferencia1erConteo: absDiffCost1,
            costoDiferenciaFinal: diffCostFinal,
            absCostoDiferenciaFinal: absDiffCostFinal,
            estaSubsanado: (!isExact1 && isExactFinal),
            esDiscrepancia1erConteo: !isExact1,
            esDiscrepanciaFinal: !isExactFinal,
            finalStage,
            stockFisicoFinal: finalPhys,
            ...(weekly ? {physicalQuantityFinal: contract.latestPhysical(item),
              justifiedQuantity1: item.Cantidad_Justificada_1, justifiedQuantity2: item.Cantidad_Justificada_2} : {}),
            // Units covered by a justification and the difference they came from; diferenciaFinal is what remains.
            cantidadJustificada: settled ? Math.abs(settled.justified) : 0,
            diferenciaContada: settled && settled.difference !== null ? settled.difference : diffFinal,
            malEstadoFinal: finalDamaged,
            costoMalEstadoFinal: finalDamaged * unitCost,
            malEstado: damaged,
            costoMalEstado: damagedCost,
            tipoDiscrepancia,
            abc: (item.Clasificacion_ABC || 'C').toUpperCase(),
            responsable: item.Responsable || 'Sin Asignar',
            fechaConteo: item.Fecha_Ultimo_Conteo,
            almacen: item.Almacen || '',
            justificacion: latestJustification(item)
          });
        }

        totalAbsoluteDiffCost += absDiffCostFinal;
        centerBreakdown[invCenter].diffCost += absDiffCostFinal;

        const isExact = isExactFinal;
        const diffCost = diffCostFinal;
        const absDiffCost = absDiffCostFinal;
        const finalDiff = diffFinal;

        // ABC breakdown
        const abc = (item.Clasificacion_ABC || 'C').toUpperCase();
        if (abcBreakdown[abc]) {
          abcBreakdown[abc].total++;
          if (isExact) abcBreakdown[abc].exact++;
          abcBreakdown[abc].diffCost += absDiffCost;
          if (finalDiff > 0) abcBreakdown[abc].surplusCost += diffCost;
          if (finalDiff < 0) abcBreakdown[abc].deficitCost += absDiffCost;
          if (damaged > 0) abcBreakdown[abc].damagedCost += damagedCost;
        }

        // Worker stats tracking
        if (!counterReliability.enabled(inv)) {
        const workerName = item.Responsable || 'Sin Asignar';
        if (!workerStatsMap[workerName]) {
          const normWorker = workerName.toLowerCase().trim();
          let workerEditData = workerEditsMap[workerName];
          if (!workerEditData) {
            for (const [key, val] of Object.entries(workerEditsMap)) {
              const k = key.toLowerCase().trim();
              if (k === normWorker || normWorker.includes(k) || k.includes(normWorker)) {
                workerEditData = val;
                break;
              }
            }
          }
          if (!workerEditData) {
            workerEditData = { totalReEdits: 0, reEditedItemsMap: {}, reEditHistory: [] };
          }

          workerStatsMap[workerName] = {
            worker: workerName,
            center: invCenter,
            totalCounted: 0,
            exactCounted: 0,
            sobrantesCounted: 0,
            faltantesCounted: 0,
            discrepanciesCounted: 0,
            damagedFound: 0,
            totalDiffCost: 0,
            reEditCount: workerEditData.totalReEdits,
            reEditedItemsCount: Object.keys(workerEditData.reEditedItemsMap).length,
            reEditHistory: workerEditData.reEditHistory
          };
        }

        // Multi-location worker tracking item
        const rawRecPhys = (item.Reconteo_Fisico !== undefined && item.Reconteo_Fisico !== null && item.Reconteo_Fisico !== '') ? parseCurrencyOrNumber(item.Reconteo_Fisico, null) : null;
        const rawRecDamaged = (item.Reconteo_Mal_Estado !== undefined && item.Reconteo_Mal_Estado !== null && item.Reconteo_Mal_Estado !== '') ? parseCurrencyOrNumber(item.Reconteo_Mal_Estado, 0) : 0;

        workerStatsMap[workerName].itemsEvaluated = workerStatsMap[workerName].itemsEvaluated || [];
        workerStatsMap[workerName].itemsEvaluated.push({
          sku: item.SKU,
          skuKey,
          ubicacion: item.Ubicacion,
          stockSistema,
          stockFisico,
          reconteoFisico: rawRecPhys,
          reconteoMalEstado: rawRecDamaged,
          damaged,
          diff: finalDiff,
          diff1,
          diffFinal,
          isExact,
          modificationCount: item.modificationCount || 0
        });

        workerStatsMap[workerName].totalCounted++;
        if (isExact) {
          workerStatsMap[workerName].exactCounted++;
        } else {
          workerStatsMap[workerName].discrepanciesCounted++;
          if (finalDiff > 0) workerStatsMap[workerName].sobrantesCounted++;
          if (finalDiff < 0) workerStatsMap[workerName].faltantesCounted++;
        }
        workerStatsMap[workerName].damagedFound += damaged;
        workerStatsMap[workerName].totalDiffCost += absDiffCost;
        }
      });

      // Grouping and ERI Analysis per unique SKU in this inventory
      Object.values(invSkuMap).forEach(skuObj => {
        totalSkusPlanned++;
        const distinctLocations = new Map();
        skuObj.locations.forEach(location => {
          const name = contract.identity(location.ubicacion);
          const key = JSON.stringify([contract.identity(location.almacen), name]);
          const existing = distinctLocations.get(key);
          distinctLocations.set(key, {
            ubicacion: location.ubicacion,
            almacen: location.almacen,
            isPrimary: Boolean(location.isAdditionalLocation === false || existing?.isPrimary)
          });
        });
        const locationsCount = distinctLocations.size;
        const quantityRows = skuObj.weekly ? [...new Map(skuObj.locations.map(l => [l.memberKey, l])).values()] : skuObj.locations;
        const auditedLocations = quantityRows.filter(l => l.stockFisico !== null && l.stockFisico !== undefined);
        const isSkuAudited = auditedLocations.length > 0;

        if (isSkuAudited) {
          totalSkusAudited++;
          centerBreakdown[invCenter].skusAudited++;
          // ERU: cada almacén del código se evalúa por separado; tener stock en
          // dos almacenes no baja el indicador si cada uno tiene una ubicación válida.
          const warehouseLocations = new Map();
          distinctLocations.forEach(location => {
            const key = contract.identity(location.almacen);
            if (!warehouseLocations.has(key)) warehouseLocations.set(key, []);
            warehouseLocations.get(key).push(location);
          });
          const auditedWarehouses = new Set(auditedLocations.map(location => contract.identity(location.almacen)));
          const evaluatedWarehouses = [...warehouseLocations.entries()].filter(([key]) => auditedWarehouses.has(key));
          let exactWarehouses = 0;
          evaluatedWarehouses.forEach(([key, locations]) => {
            const only = locations.length === 1 ? locations[0] : null;
            const locationScore = only?.isPrimary && contract.isValidLocation(only.ubicacion) ? 1 : 0;
            exactWarehouses += locationScore;
            totalLocationsEvaluated++;
            exactMatchingLocations += locationScore;
            centerBreakdown[invCenter].locationsEvaluated++;
            centerBreakdown[invCenter].locationsExact += locationScore;
            const rows = [...new Map(skuObj.locations.filter(location => contract.identity(location.almacen) === key).map(location => [location.memberKey, location])).values()];
            const units = rows.reduce((acc, location) => acc + (location.stockSistema || 0), 0);
            reportCollector.addLocationResult({
              center: invCenter,
              centerName: centerDisplayName,
              warehouse: locations[0].almacen,
              abc: skuObj.abc,
              cause: locationScore === 1 ? null : (reportBreakdown.eruCause(locations, contract.isValidLocation) || 'format'),
              sku: skuObj.sku,
              descripcion: skuObj.descripcion,
              locations,
              units,
              value: units * (skuObj.unitCost || 0)
            });
          });
          skuObj.eruPercent = evaluatedWarehouses.length > 0 ? (exactWarehouses / evaluatedWarehouses.length) * 100 : 0;
          const severalInWarehouse = [...warehouseLocations.values()].some(locations => locations.length > 1);

          const totalStockSistema = quantityRows.reduce((acc, l) => acc + (l.stockSistema || 0), 0);
          const totalStockTotal1 = auditedLocations.reduce((acc, l) => {
            const val = l.stockTotal1 !== null && l.stockTotal1 !== undefined ? l.stockTotal1 : ((l.stockFisico !== null ? l.stockFisico : 0) + (l.malEstado || 0));
            return acc + val;
          }, 0);
          
          // ERI 1er Conteo: Cruce entre Stock Sistema (Col K) y Diferencia Primer Conteo (Col O)
          // Si en la columna O el valor es igual a 0, entonces se considera que no hay diferencia.
          // Pero si es menor o mayor a 0, se considera que la diferencia sí existe (sobrante > 0, faltante < 0).
          const totalDiff1 = auditedLocations.reduce((acc, l) => {
            return acc + (l.diff1 !== undefined && l.diff1 !== null ? Number(l.diff1) : (Number(l.diferencia || 0)));
          }, 0);
          const isSkuExact1 = skuObj.weekly ? auditedLocations.length === quantityRows.length && auditedLocations.every(l => l.diff1 === 0) : ((totalDiff1 === 0) || skuObj.locations.some(l => l.isCuadra || l.corroboracion === 'CUADRA'));

          if (isSkuExact1) {
            totalSkusExactFirstCount++;
            centerBreakdown[invCenter].skusExactFirstCount = (centerBreakdown[invCenter].skusExactFirstCount || 0) + 1;
          }

          // ERI Final: Dinámico según datos del bloque del primer reconteo (Col AB) o segundo reconteo (Col AM)
          // Si hay segundo reconteo, se toma la columna AM. Si hay primer reconteo, se toma la columna AB.
          // Si no hubo reconteo, se toma la diferencia inicial de Col O.
          // Si el valor es igual a 0, entonces no hay diferencia. Si es menor o mayor a 0, la diferencia sí existe.
          const totalDiffFinal = auditedLocations.reduce((acc, l) => {
            return acc + (l.diffFinal !== undefined && l.diffFinal !== null ? Number(l.diffFinal) : 0);
          }, 0);
          const isSkuJustifiedCuadra = skuObj.locations.some(l => l.isCuadra || l.corroboracion === 'CUADRA' || String(l.estado || '').toLowerCase() === 'justificado');
          const isSkuExactFinal = skuObj.weekly ? auditedLocations.length === quantityRows.length && auditedLocations.every(l => l.diffFinal === 0) : (totalDiffFinal === 0) || isSkuJustifiedCuadra;

          if (isSkuExactFinal) {
            totalSkusExactFinal++;
            totalSkusExact++;
            centerBreakdown[invCenter].skusExact++;
            centerBreakdown[invCenter].skusExactFinal = (centerBreakdown[invCenter].skusExactFinal || 0) + 1;
          }

          reportCollector.addSku({
            center: invCenter,
            centerName: centerDisplayName,
            warehouse: skuObj.locations[0]?.almacen || '',
            abc: skuObj.abc,
            exact1: isSkuExact1,
            exactFinal: isSkuExactFinal
          });

          // Multi-location tracking
          if (locationsCount > 1) {
            const isFullyAudited = auditedLocations.length === quantityRows.length;
            const allLocationsExact = isFullyAudited && skuObj.locations.every(l => (l.diferencia === 0 && l.malEstado === 0));

            multiLocationSkusList.push({
              sku: skuObj.sku,
              descripcion: skuObj.descripcion,
              categoria: skuObj.categoria,
              abc: skuObj.abc,
              center: skuObj.center,
              inventoryName: skuObj.inventoryName,
              locationsCount,
              locations: skuObj.locations,
              totalStockSistema,
              totalStockFisico: isFullyAudited ? totalStockTotal1 : null,
              totalDiferencia: isFullyAudited ? totalDiff1 : null,
              allLocationsExact,
              eruPercent: skuObj.eruPercent,
              severalInWarehouse,
              isSkuExact: isSkuExact1,
              isSkuExactFinal,
              status: isSkuExactFinal ? 'EXACTO_ERI_FINAL' : (isSkuExact1 ? 'EXACTO_ERI' : (allLocationsExact ? 'EXACTO' : (isFullyAudited ? 'CON_DIFERENCIAS' : 'EN_PROGRESO')))
            });
          }
        }
      });
    });

    // =========================================================================
    // LOS 3 ERIs OFICIALES DE INVENTARIO:
    // 1. ERI de Cantidad de Items (PRINCIPAL): % de registros/ítems físicos exactos sin diferencia
    // 2. ERI de SKU: % de códigos únicos exactos consolidando todas sus ubicaciones
    // 3. ERI Monetario: % de exactitud financiera en valor (100 - % desviación monetaria)
    // =========================================================================

    // 1. ERI de Cantidad de Ítems (Principal)
    // Se calcula sobre la cantidad total de existencias/unidades físicas auditadas que debían haberse contado (totalAuditedSystemUnits, ej: 299 ítems)
    // considerando que 1 SKU puede contener más de 1 ítem/existencia física.
    const eriItemInicial = eriPieceSystemUnits > 0
      ? parseFloat((Math.max(0, 1 - eriPieceAbsDiffInitial / eriPieceSystemUnits) * 100).toFixed(2))
      : (eriPieceAuditedRows > 0 ? parseFloat(((eriPieceExactInitialRows / eriPieceAuditedRows) * 100).toFixed(2)) : 0.0);
    const eriItemFinal = eriPieceSystemUnits > 0
      ? parseFloat((Math.max(0, 1 - eriPieceAbsDiffFinal / eriPieceSystemUnits) * 100).toFixed(2))
      : (eriPieceAuditedRows > 0 ? parseFloat(((eriPieceExactFinalRows / eriPieceAuditedRows) * 100).toFixed(2)) : 0.0);

    // 2. ERI de SKU
    const eriSkuInicial = totalSkusAudited > 0
      ? parseFloat(((totalSkusExactFirstCount / totalSkusAudited) * 100).toFixed(2))
      : 0.0;
    const eriSkuFinal = totalSkusAudited > 0
      ? parseFloat(((totalSkusExactFinal / totalSkusAudited) * 100).toFixed(2))
      : 0.0;

    // 3. ERI Monetario: the value of each line without its difference, never below zero, so a surplus
    // larger than its own line does not take value away from the lines that matched.
    let eriMonetarioInicial = 100.0;
    let eriMonetarioFinal = 100.0;
    if (totalAuditedSystemValue > 0) {
      eriMonetarioInicial = parseFloat((Math.max(0, Math.min(100, (itemsCuadrados1erValue / totalAuditedSystemValue) * 100))).toFixed(2));
      eriMonetarioFinal = parseFloat((Math.max(0, Math.min(100, (itemsCuadradosFinalValue / totalAuditedSystemValue) * 100))).toFixed(2));
    } else {
      eriMonetarioInicial = totalInitialDiffCost === 0 ? 100.0 : 0.0;
      eriMonetarioFinal = totalFinalDiffCost === 0 ? 100.0 : 0.0;
    }

    const eriFirstCountPercent = eriItemInicial.toFixed(2);
    const eriFinalPercent = eriItemFinal.toFixed(2);
    const isReconteoPending = (itemsCuadrados1erUnits < totalAuditedSystemUnits || itemsCuadrados1erCount < totalItemsAudited) && (totalRecountsDone === 0) && selectedInventory && (selectedInventory.status === 'EN_RECONTEO');
    const eriPercent = eriFinalPercent; // El principal es el ERI de Cantidad de Ítems

    // 2. ERU (Exactitud de Registro de Ubicación %) - Evaluando cada estante/ubicación individual y adicional
    const eruPercent = totalLocationsEvaluated > 0
      ? ((exactMatchingLocations / totalLocationsEvaluated) * 100).toFixed(2)
      : '0.00';

    // Multi-location accuracy
    const multiLocCount = multiLocationSkusList.length;
    const multiLocExactCount = multiLocationSkusList.filter(m => m.eruPercent === 100).length;
    const multiLocAccuracy = multiLocCount > 0 ? ((multiLocExactCount / multiLocCount) * 100).toFixed(1) : '100.0';

    // 3. Center Stats with los 3 ERIs & ERU
    const centerStats = Object.values(centerBreakdown).map(cb => {
      const cSysUnits = cb.auditedSystemUnits || 0;
      const cItem1 = cSysUnits > 0
        ? (((cb.itemsExactFirstUnits || 0) / cSysUnits) * 100).toFixed(1)
        : (cb.totalAudited > 0 ? (((cb.itemsExactFirstCount || 0) / cb.totalAudited) * 100).toFixed(1) : '0.0');
      const cItemF = cSysUnits > 0
        ? (((cb.itemsExactFinalUnits || 0) / cSysUnits) * 100).toFixed(1)
        : (cb.totalAudited > 0 ? (((cb.itemsExactFinal || cb.exact || 0) / cb.totalAudited) * 100).toFixed(1) : '0.0');
      const cSku1 = cb.skusAudited > 0 ? (((cb.skusExactFirstCount || cb.skusExact || 0) / cb.skusAudited) * 100).toFixed(1) : '0.0';
      const cSkuF = cb.skusAudited > 0 ? (((cb.skusExactFinal || cb.skusExact || 0) / cb.skusAudited) * 100).toFixed(1) : '0.0';
      const cSysVal = cb.auditedSystemValue || 0;
      const cMoney1 = cSysVal > 0 ? Math.max(0, Math.min(100, ((cb.valueExactFirst || 0) / cSysVal) * 100)).toFixed(1) : '100.0';
      const cMoneyF = cSysVal > 0 ? Math.max(0, Math.min(100, ((cb.valueExactFinal || 0) / cSysVal) * 100)).toFixed(1) : '100.0';
      const eru = cb.locationsEvaluated > 0 ? ((cb.locationsExact / cb.locationsEvaluated) * 100).toFixed(1) : '0.0';

      return {
        ...cb,
        eri: parseFloat(cItemF), // Principal: ERI Cantidad de Ítems
        eriFirstCount: parseFloat(cItem1),
        eriFinal: parseFloat(cItemF),
        eriItemInicial: parseFloat(cItem1),
        eriItemFinal: parseFloat(cItemF),
        eriSkuInicial: parseFloat(cSku1),
        eriSkuFinal: parseFloat(cSkuF),
        eriMonetarioInicial: parseFloat(cMoney1),
        eriMonetarioFinal: parseFloat(cMoneyF),
        eru: parseFloat(eru),
        accuracy: cItemF,
        diffCost: Math.round(cb.diffCost * 100) / 100,
        surplusCost: Math.round(cb.surplusCost * 100) / 100,
        deficitCost: Math.round(cb.deficitCost * 100) / 100
      };
    }).sort((a, b) => b.totalAudited - a.totalAudited);

    // 4. Exactitud y Confiabilidad del Contador (Lógica solicitada por el usuario: Col D Ubicación, Col J Stock Físico y Col U Reconteo)
    // "si un item tiene mas de 1 ubicacion y tiene modificacion un valor mayor a 0 esto no tendrá un valor negativo en su calificacion de exactitud,
    // pero si no tiene mas de 1 una ubicacion y el valor en el reconteo es mayor a 0 entonces tendrá un valor negativo en su calificacion.
    // La medición se hace en % y según el total del inventario a contar esto se vuelve un porcentaje dinámico."
    const workerStats = Object.values(workerStatsMap).map(ws => {
      let penalizedErrors = 0;
      let forgivenMultiLoc = 0;

      (ws.itemsEvaluated || []).forEach(it => {
        // Find how many locations this SKU has across the analyzed dataset
        const matchingMulti = multiLocationSkusList.find(m => m.sku === it.sku);
        const hasMultipleLocations = matchingMulti ? matchingMulti.locationsCount > 1 : false;

        const hasRecountValue = it.reconteoFisico !== null && it.reconteoFisico !== undefined && it.reconteoFisico > 0;
        const hasModification = (it.modificationCount > 0) || hasRecountValue;
        const hasDiscrepancy = !it.isExact || (it.reconteoFisico !== null && it.reconteoFisico !== it.stockSistema);

        if (hasMultipleLocations) {
          // Rule: Si tiene más de 1 ubicación y tiene modificación / reconteo > 0, NO tiene valor negativo en su calificación
          if (hasModification || hasDiscrepancy) {
            forgivenMultiLoc++;
          }
        } else {
          // Rule: Si NO tiene más de 1 ubicación y el valor en reconteo es > 0 o tuvo discrepancia, SÍ tendrá un valor negativo
          if (hasRecountValue || (hasModification && hasDiscrepancy)) {
            penalizedErrors++;
          } else if (!it.isExact && it.reconteoFisico === null) {
            penalizedErrors++;
          }
        }
      });

      const totalLines = ws.totalCounted;
      const accurateLines = Math.max(0, totalLines - penalizedErrors);
      // Dynamic percentage: each counted line/location is (100 / totalLines)%
      const calculatedAccuracy = totalLines > 0
        ? parseFloat(((accurateLines / totalLines) * 100).toFixed(1))
        : 100.0;

      const rawAcc = ws.totalCounted > 0 ? (ws.exactCounted / ws.totalCounted) * 100 : 0;
      const firstPassCounted = Math.max(0, ws.totalCounted - ws.reEditedItemsCount);
      const firstPassRate = ws.totalCounted > 0 ? parseFloat(((firstPassCounted / ws.totalCounted) * 100).toFixed(1)) : 0.0;
      const reEditRate = ws.totalCounted > 0 ? parseFloat(((ws.reEditCount / ws.totalCounted) * 100).toFixed(1)) : 0.0;

      let rating = '🏆 Sobresaliente';
      let ratingClass = 'badge-success';
      let ratingDescription = 'Alta confiabilidad. Conteo certero sin rectificaciones en ubicaciones únicas.';
      const eff = calculatedAccuracy;

      if (ws.totalCounted === 0) {
        rating = '⚪ Sin Conteos';
        ratingClass = 'badge-neutral';
        ratingDescription = 'No registra conteos en este periodo o filtro.';
      } else if (eff < 75) {
        rating = '🚨 Requiere Supervisión';
        ratingClass = 'badge-danger';
        ratingDescription = 'Baja confiabilidad. Discrepancias detectadas en ubicaciones únicas.';
      } else if (eff < 90) {
        rating = '⚠️ Conteo Inestable';
        ratingClass = 'badge-warning';
        ratingDescription = 'Conteo variable o rectificaciones en ítems de ubicación única.';
      } else if (eff < 98) {
        rating = '✅ Confiable';
        ratingClass = 'badge-info';
        ratingDescription = 'Buen rendimiento y precisión.';
      }

      return {
        ...ws,
        firstPassCounted,
        firstPassRate,
        reEditRate,
        penalizedErrors,
        forgivenMultiLoc,
        rawAccuracy: parseFloat(rawAcc.toFixed(1)),
        accuracyPercent: calculatedAccuracy,
        effectiveAccuracy: calculatedAccuracy,
        reliabilityScore: calculatedAccuracy,
        rating,
        ratingClass,
        ratingDescription,
        totalDiffCost: Math.round(ws.totalDiffCost * 100) / 100
      };
    }).sort((a, b) => b.effectiveAccuracy - a.effectiveAccuracy);

    // =========================================================================
    // TENDENCIA HISTÓRICA DEL ERI DE CANTIDAD DE ÍTEMS (ÚLTIMOS 5 INVENTARIOS CERRADOS)
    // =========================================================================
    const closedInventories = [];
    const seenClosedKeys = new Set();

    inventories.forEach(inv => {
      const isClosed = inv.isHistory || ['FINALIZADO', 'REVISADO', 'COMPLETO'].includes(String(inv.status || '').toUpperCase());
      const invIdStr = String(inv.id || inv.fileId || inv.inventoryId || '');
      if (!isClosed || invIdStr.startsWith('REC-')) return;

      const normKey = (inv.fileId || inv.inventoryId || inv.fileName || inv.id || '').toLowerCase().trim();
      if (seenClosedKeys.has(normKey)) return;
      seenClosedKeys.add(normKey);

      // Calcular ERI de Cantidad de Ítems para este inventario cerrado
      let totalUnits = 0;
      let exactUnits = 0;
      let linesCount = 0;
      let exactLines = 0;
      let absDifferenceUnits = 0;
      let totalValue = 0;
      let exactValue = 0;
      // Same rule as the selected inventory: weekly codes count per warehouse and every row must match;
      // cyclic codes add up their locations and a CUADRA settles the code.
      const closureCodes = new Map();
      const codeOf = (it, weekly) => {
        const key = weekly ? JSON.stringify([it.SKU || it.id, it.Almacen]) : (it.SKU || it.id);
        if (!closureCodes.has(key)) closureCodes.set(key, { weekly, total: 0, allExact: true, justified: false, audited: false });
        return closureCodes.get(key);
      };

      (inv.items || []).forEach(raw => {
        const weekly = contract.isWeekly(raw) || contract.isWeeklyType(inv.type);
        const it = weekly ? contract.normalize(contract.isWeekly(raw) ? raw : { ...raw, Schema_Version: contract.weeklyVersion }) : raw;
        const code = codeOf(it, weekly);
        const rawPhysical = it.Stock_Fisico !== undefined ? it.Stock_Fisico : it.stock_fisico;
        if (rawPhysical === null || rawPhysical === undefined || rawPhysical === '') { code.allExact = false; return; }
        code.audited = true;
        const fileSystem = parseCurrencyOrNumber(it.Stock_Sistema !== undefined ? it.Stock_Sistema : (it.stock_sistema || 0), 0);
        const original = weekly || !contract.has(it.Stock_Sistema_Original) ? null : parseCurrencyOrNumber(it.Stock_Sistema_Original, null);
        const system = Number.isFinite(original) ? original : fileSystem;
        let finalQuantity = null;
        try { finalQuantity = contract.finalQuantity(it); } catch (_) { /* Falls back to the first count below. */ }
        const counted = finalQuantity !== null && finalQuantity !== undefined
          ? finalQuantity
          : parseCurrencyOrNumber(rawPhysical, 0) + parseCurrencyOrNumber(it.Mal_estado, 0);
        const decision = String(contract.has(it.Estado_Justificacion_2) ? it.Estado_Justificacion_2 : (it.Estado || '')).toUpperCase().replace(/_/g, ' ').trim();
        const justified = !weekly && (String(it.corroboracion || '').toUpperCase() === 'CUADRA' || decision === 'CUADRA' || decision === 'JUSTIFICADO');
        const difference = justified ? 0 : counted - fileSystem;
        if (!isCountPending(it)) {
          totalUnits += system;
          absDifferenceUnits += Math.abs(difference);
          linesCount++;
          if (difference === 0) exactLines++;
        }
        exactUnits = Math.max(0, totalUnits - absDifferenceUnits);
        const unitCost = parseCurrencyOrNumber(it.Costo_Unitario !== undefined ? it.Costo_Unitario : it.costo_unitario, 0);
        totalValue += system * unitCost;
        exactValue += Math.max(0, system - Math.abs(difference)) * unitCost;
        code.total += difference;
        if (difference !== 0) code.allExact = false;
        if (justified) code.justified = true;
      });
      const auditedCodes = [...closureCodes.values()].filter(code => code.audited);
      const exactCodes = auditedCodes.filter(code => code.weekly ? code.allExact : code.total === 0 || code.justified).length;

      let eriVal = totalUnits > 0 ? parseFloat(((exactUnits / totalUnits) * 100).toFixed(2)) : (linesCount > 0 ? parseFloat(((exactLines / linesCount) * 100).toFixed(2)) : null);

      const isSelectedInventory = selectedInventory && (normKey === String(selectedInventory.id).toLowerCase().trim() || normKey === String(selectedInventory.fileId || '').toLowerCase().trim());
      if (isSelectedInventory) {
        eriVal = eriItemFinal;
        totalUnits = eriPieceSystemUnits;
        exactUnits = Math.max(0, eriPieceSystemUnits - eriPieceAbsDiffFinal);
      }

      if (eriVal !== null) {
        const closedDate = inv.closedAt || inv.createdAt || new Date().toISOString();
        closedInventories.push({
          id: inv.id || inv.fileId,
          name: inv.name || inv.fileName || inv.id,
          center: inv.center || '',
          type: inv.type,
          number: getInventoryIdentifier(inv),
          date: closedDate,
          eri: eriVal,
          totalUnits,
          exactUnits,
          totalCodes: auditedCodes.length,
          exactCodes,
          totalValue: Math.round(totalValue * 100) / 100,
          exactValue: Math.round(exactValue * 100) / 100
        });
      }
    });

    // Ordenar cronológicamente ascendente (antiguo -> reciente)
    closedInventories.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const selectedKeys = new Set(filtered.flatMap(inv => [inv.id, inv.fileId, inv.inventoryId].filter(Boolean).map(String)));
    const timeline = creationMonth ? monthTimeline(matching, closedInventories.filter(closure => selectedKeys.has(String(closure.id))), isClosedInventory) : null;

    // Solo cierres reales: con menos de 5 inventarios cerrados la serie tiene menos puntos.
    const trendSeries = closedInventories.slice(-5);
    const closureHistory = {};
    closedInventories.forEach(closure => { (closureHistory[closure.center] = closureHistory[closure.center] || []).push(closure); });
    Object.keys(closureHistory).forEach(code => { closureHistory[code] = closureHistory[code].sort(closureOrder).slice(-5); });
    const trendLabels = trendSeries.map(item => {
      const d = new Date(item.date);
      const day = String(d.getUTCDate()).padStart(2, '0');
      const month = d.toLocaleDateString('es-BO', { month: 'short' }).replace('.', '');
      let cleanName = item.name || item.id || 'Cíclico';
      cleanName = cleanName
        .replace(/Inventario_CICLICO_/gi, 'Inv. Cíclico ')
        .replace(/INV-CICLICO-/gi, 'Inv. Cíclico ')
        .replace(/_FINAL_.*$/gi, '')
        .replace(/\.xlsx$/gi, '')
        .trim();
      if (cleanName.length > 22) cleanName = cleanName.substring(0, 20) + '..';
      return `${cleanName} • ${day}/${month}`;
    });

    // Escala de cumplimiento definida por NIBOL Multimarcas:
    // 100% perfecto · 98% o más cumplimiento · 95% a menos de 98% mínimo · menos de 95% no cumple.
    function evaluateCorporateTier(eriVal) {
      const val = Number(eriVal);
      if (val >= 100) {
        return { tier: 'PERFECTO', label: 'Perfecto cumplimiento (100%)', shortLabel: 'Perfecto cumplimiento', color: '#06b6d4', badgeClass: 'badge-cyan', icon: 'fa-gem', meetsTarget: true, description: 'Exactitud del 100% sin discrepancias' };
      }
      if (val >= 98) {
        return { tier: 'CUMPLIMIENTO', label: 'Cumplimiento (≥98%)', shortLabel: 'Cumplimiento', color: '#10b981', badgeClass: 'badge-success', icon: 'fa-star', meetsTarget: true, description: 'Igual o mayor al 98%' };
      }
      if (val >= 95) {
        return { tier: 'MINIMO', label: 'Mínimo de cumplimiento (95% a <98%)', shortLabel: 'Mínimo de cumplimiento', color: '#f59e0b', badgeClass: 'badge-warning', icon: 'fa-check', meetsTarget: true, description: 'Entre el 95% y el 98%' };
      }
      return { tier: 'NO_CUMPLE', label: 'No cumple (<95%)', shortLabel: 'No cumple', color: '#ef4444', badgeClass: 'badge-danger', icon: 'fa-triangle-exclamation', meetsTarget: false, description: 'Menos del 95%' };
    }

    const trendSeriesWithEval = trendSeries.map(item => ({
      ...item,
      evaluation: evaluateCorporateTier(item.eri)
    }));

    const trendValues = trendSeriesWithEval.map(item => Number(item.eri.toFixed(2)));
    const latestEri = trendValues.length > 0 ? trendValues[trendValues.length - 1] : null;
    const previousEri = trendValues.length > 1 ? trendValues[trendValues.length - 2] : null;
    const delta = previousEri === null ? null : parseFloat((latestEri - previousEri).toFixed(2));
    const trendStatus = delta === null ? 'SIN_COMPARACION' : (delta > 0 ? 'MEJORA' : (delta < 0 ? 'RETROCESO' : 'ESTABLE'));

    const historicalEriTrend = {
      labels: trendLabels,
      data: trendValues,
      series: trendSeriesWithEval,
      target: 95.0,
      corporateTargets: {
        minimo: 95.0,
        cumplimiento: 98.0,
        perfecto: 100.0,
        scale: [
          { tier: 'NO_CUMPLE', threshold: '< 95%', label: 'No cumple', color: '#ef4444' },
          { tier: 'MINIMO', threshold: '95% a < 98%', label: 'Mínimo de cumplimiento', color: '#f59e0b' },
          { tier: 'CUMPLIMIENTO', threshold: '≥ 98%', label: 'Cumplimiento', color: '#10b981' },
          { tier: 'PERFECTO', threshold: '100%', label: 'Perfecto cumplimiento', color: '#06b6d4' }
        ]
      },
      latestEri,
      previousEri,
      latestEvaluation: latestEri === null ? null : evaluateCorporateTier(latestEri),
      delta,
      trendStatus,
      average: trendValues.length > 0 ? parseFloat((trendValues.reduce((a, b) => a + b, 0) / trendValues.length).toFixed(2)) : null
    };

    // Report names only: never send user credentials to the browser.
    const reportUsers = storagePath.readJson(storagePath.getUsersFilePath(), []);
    const usersForReport = Array.isArray(reportUsers) ? reportUsers : [];
    const personName = value => {
      const text = String(value || '').trim();
      const matched = usersForReport.find(person => [person.username, person.displayName, person.name].some(name => name && String(name).trim().toLowerCase() === text.toLowerCase()));
      return matched?.displayName || matched?.name || text;
    };
    const uniqueNames = values => [...new Set(values.filter(Boolean))];
    const reportCenters = new Set(filtered.map(inv => config.getCenterCode(inv.center)));
    const reportSignatories = {
      counters: uniqueNames(filtered.flatMap(inv => (inv.items || []).filter(item => item.Fecha_Ultimo_Conteo || item.countedAt).map(item => personName(item.Responsable)))),
      centerManagers: uniqueNames([...reportCenters].flatMap(center => REPORT_WAREHOUSE_MANAGER[center] ? [REPORT_WAREHOUSE_MANAGER[center]]
        : usersForReport.filter(person => person.role === 'ENCARGADO' && config.getCenterCode(person.center) === center).map(person => person.displayName || person.name || person.username)))
    };

    // Legacy summary fields (chart, compatibility aliases) describe the final
    // state; they were declared but never accumulated and always reported 0.
    totalExactItems = itemsCuadradosFinalCount;
    totalDiscrepantItems = discrepanciasFinalCount;
    exactItemsTotalUnits = itemsCuadradosFinalUnits;
    exactItemsTotalValue = itemsCuadradosFinalValue;
    sobrantesItemsCount = sobrantesFinalCount;
    sobrantesUnits = sobrantesFinalUnits;
    sobrantesCost = sobrantesFinalCost;
    faltantesItemsCount = faltantesFinalCount;
    faltantesUnits = faltantesFinalUnits;
    faltantesCost = faltantesFinalCost;

    const result = {
      metricsValid, metricsComplete, sourceDiagnostics, excludedInProgress,
      reportSignatories, monthTimeline: timeline,
      filters: {
        type: cleanType,
        center: cleanCenter,
        inventoryId: cleanInventoryId,
        period: cleanPeriod,
        month: creationMonth,
        startDate: isValidDate(effectiveStartDate) ? effectiveStartDate.toISOString().split('T')[0] : null,
        endDate: isValidDate(effectiveEndDate) ? effectiveEndDate.toISOString().split('T')[0] : null
      },
      availableInventories,
      inventoryGroups,
      earliestInventoryDate,
      selectedInventory,
      isSingleInventory: !!selectedInventory,
      historicalEriTrend,
      summary: {
        totalInventories: filtered.length,
        totalItemsPlanned,
        totalItemsAudited,
        totalSkusPlanned,
        totalSkusAudited,
        totalSkusExact,
        totalAuditedSystemUnits,
        totalAuditedPhysicalUnitsFinal: Math.round(totalFinalPhysicalUnits * 100) / 100,
        totalAuditedSystemValue: Math.round(totalAuditedSystemValue * 100) / 100,

        // =========================================================================
        // LOS 3 ERIs OFICIALES:
        // 1. ERI de Cantidad de Items (PRINCIPAL): Inicial y Final
        // 2. ERI de SKU: Inicial y Final
        // 3. ERI Monetario: Inicial y Final
        // =========================================================================
        // ERI PRINCIPAL (ERI de Cantidad de Ítems)
        eri: eriItemFinal,
        eriPercent: eriItemFinal,
        eriInicial: eriItemInicial,
        eriFinal: eriItemFinal,
        eriFirstCountPercent: eriItemInicial,
        eriFinalPercent: eriItemFinal,

        // 1. ERI de Cantidad de Ítems (Principal)
        eriItems: {
          inicial: eriItemInicial,
          final: eriItemFinal,
          exactInicial: Math.max(0, eriPieceSystemUnits - eriPieceAbsDiffInitial),
          exactFinal: Math.max(0, eriPieceSystemUnits - eriPieceAbsDiffFinal),
          total: eriPieceSystemUnits,
          totalExpected: eriPieceSystemUnits,
          unitsTotal: eriPieceSystemUnits,
          unitsExactInicial: Math.max(0, eriPieceSystemUnits - eriPieceAbsDiffInitial),
          unitsExactFinal: Math.max(0, eriPieceSystemUnits - eriPieceAbsDiffFinal),
          linesExactInicial: eriPieceExactInitialRows,
          linesExactFinal: eriPieceExactFinalRows,
          linesTotal: eriPieceAuditedRows
        },
        eriItemInicial,
        eriItemFinal,

        // 2. ERI de SKU
        eriSku: {
          inicial: eriSkuInicial,
          final: eriSkuFinal,
          exactInicial: totalSkusExactFirstCount,
          exactFinal: totalSkusExactFinal,
          total: totalSkusAudited
        },
        eriSkuInicial,
        eriSkuFinal,

        // 3. ERI Monetario
        eriMonetario: {
          inicial: eriMonetarioInicial,
          final: eriMonetarioFinal,
          totalSystemValue: Math.round(totalAuditedSystemValue * 100) / 100,
          diffCostInicial: Math.round(totalInitialDiffCost * 100) / 100,
          diffCostFinal: Math.round(totalFinalDiffCost * 100) / 100
        },
        eriMonetarioInicial,
        eriMonetarioFinal,

        isReconteoPending,
        totalSkusExactFirstCount,
        totalSkusExactFinal,
        totalItemsAuditedUnits: totalAuditedSystemUnits,
        totalItemsAuditedLines: totalItemsAudited,
        globalAccuracyPercent: eriItemFinal,

        // Métricas Pareadas: Primer Conteo (Columna O: Diferencia)
        itemsCuadrados1er: eriPieceExactInitialRows,
        itemsCuadrados1erConteo: eriPieceExactInitialRows,
        itemsCuadrados1erUnits: Math.max(0, eriPieceSystemUnits - eriPieceAbsDiffInitial),
        itemsCuadrados1erValue: Math.round(itemsCuadrados1erValue * 100) / 100,
        itemsCuadrados1erPercent: eriItemInicial,
        discrepancias1er: discrepancias1erCount,
        discrepancias1erConteo: discrepancias1erCount,
        discrepancias1erPercent: totalAuditedSystemUnits > 0
          ? parseFloat((((sobrantes1erUnits + faltantes1erUnits) / totalAuditedSystemUnits) * 100).toFixed(1))
          : (totalItemsAudited > 0 ? parseFloat(((discrepancias1erCount / totalItemsAudited) * 100).toFixed(1)) : 0.0),
        sobrantes1er: {
          itemsCount: sobrantes1erCount,
          units: sobrantes1erUnits,
          cost: Math.round(sobrantes1erCost * 100) / 100
        },
        faltantes1er: {
          itemsCount: faltantes1erCount,
          units: faltantes1erUnits,
          cost: Math.round(faltantes1erCost * 100) / 100
        },
        impactoFinanciero1er: Math.round(totalInitialNetDiffCost * 100) / 100,
        impactoFinanciero1erNeto: Math.round(totalInitialNetDiffCost * 100) / 100,
        impactoFinanciero1erAbsoluto: Math.round(totalInitialDiffCost * 100) / 100,

        // Métricas Pareadas: Estado Final (Última diferencia entre AM, AB y O)
        itemsCuadradosFinal: eriPieceExactFinalRows,
        itemsCuadradosFinalUnits: Math.max(0, eriPieceSystemUnits - eriPieceAbsDiffFinal),
        itemsCuadradosFinalValue: Math.round(itemsCuadradosFinalValue * 100) / 100,
        itemsCuadradosFinalPercent: eriItemFinal,
        subsanadosCount,
        discrepanciasFinal: discrepanciasFinalCount,
        discrepanciasFinalPercent: totalItemsAudited > 0 ? parseFloat(((discrepanciasFinalCount / totalItemsAudited) * 100).toFixed(1)) : 0.0,
        sobrantesFinal: {
          itemsCount: sobrantesFinalCount,
          units: sobrantesFinalUnits,
          cost: Math.round(sobrantesFinalCost * 100) / 100
        },
        faltantesFinal: {
          itemsCount: faltantesFinalCount,
          units: faltantesFinalUnits,
          cost: Math.round(faltantesFinalCost * 100) / 100
        },
        // Net signed impact matches the signed final-cost column in Sheets.
        // Keep gross absolute exposure separately so opposing differences remain visible.
        impactoFinancieroFinal: Math.round(totalFinalNetDiffCost * 100) / 100,
        impactoFinancieroFinalNeto: Math.round(totalFinalNetDiffCost * 100) / 100,
        impactoFinancieroFinalAbsoluto: Math.round(totalFinalDiffCost * 100) / 100,
        reduccionDiscrepancias: Math.max(0, discrepancias1erCount - discrepanciasFinalCount),
        reduccionErrorPercent: discrepancias1erCount > 0
          ? parseFloat((((discrepancias1erCount - discrepanciasFinalCount) / discrepancias1erCount) * 100).toFixed(1))
          : 0.0,
        
        // 2. ERU: por código y almacén; 100% solo con una ubicación primaria válida de 10 caracteres en ese almacén.
        eruPercent: parseFloat(eruPercent),
        eruModel: 'SKU_LOCATION_VALIDITY',
        totalSkusEvaluatedForEru: totalLocationsEvaluated,
        exactSkusForEru: exactMatchingLocations,
        // Compatibilidad: estos nombres históricos ahora representan SKU evaluados, no ubicaciones físicas.
        totalLocationsEvaluated,
        exactMatchingLocations,
        multiLocationCount: multiLocCount,
        multiLocationExactCount: multiLocExactCount,
        multiLocationAccuracy: parseFloat(multiLocAccuracy),
        multiLocation: {
          totalMultiLocSkus: multiLocCount,
          exactMultiLocSkus: multiLocExactCount,
          accuracyPercent: parseFloat(multiLocAccuracy)
        },

        // 3. Ítems Cuadrados (ERI a nivel SKU y desglose)
        totalExactItems: totalSkusExact,
        exactItemsCount: totalSkusExact,
        exactItemsPercent: totalSkusAudited > 0 ? parseFloat(((totalSkusExact / totalSkusAudited) * 100).toFixed(1)) : 0.0,
        exactLocationsCount: totalExactItems,
        exactItemsTotalUnits,
        exactItemsUnits: exactItemsTotalUnits,
        exactItemsTotalValue: Math.round(exactItemsTotalValue * 100) / 100,
        exactItemsValue: Math.round(exactItemsTotalValue * 100) / 100,

        // 4. Discrepancias Totales (Sobrantes y Faltantes)
        totalDiscrepancies: totalDiscrepantItems,
        discrepantItemsCount: totalDiscrepantItems,
        discrepanciesPercent: totalItemsAudited > 0 ? parseFloat(((totalDiscrepantItems / totalItemsAudited) * 100).toFixed(1)) : 0.0,
        sobrantesItemsCount,
        sobrantesUnits,
        sobrantesCost: Math.round(sobrantesCost * 100) / 100,
        faltantesItemsCount,
        faltantesUnits,
        faltantesCost: Math.round(faltantesCost * 100) / 100,
        discrepancias: {
          totalCount: totalDiscrepantItems,
          sobrantes: {
            itemsCount: sobrantesItemsCount,
            units: sobrantesUnits,
            cost: Math.round(sobrantesCost * 100) / 100
          },
          faltantes: {
            itemsCount: faltantesItemsCount,
            units: faltantesUnits,
            cost: Math.round(faltantesCost * 100) / 100
          },
          danados: {
            itemsCount: finalDamagedRows,
            units: finalDamagedItems,
            cost: Math.round(finalDamagedCost * 100) / 100
          }
        },

        // 5. Impacto Financiero
        impactoFinanciero: {
          totalAbsoluteDiffCost: Math.round(((totalRecountsDone > 0 || weeklyMetrics) ? totalFinalDiffCost : totalAbsoluteDiffCost) * 100) / 100,
          initialAbsoluteDiffCost: Math.round(totalInitialDiffCost * 100) / 100,
          initialNetDiffCost: Math.round(totalInitialNetDiffCost * 100) / 100,
          finalAbsoluteDiffCost: Math.round(totalFinalDiffCost * 100) / 100,
          finalNetDiffCost: Math.round(totalFinalNetDiffCost * 100) / 100,
          finalNetImpact: Math.round(Math.abs(totalFinalNetDiffCost) * 100) / 100,
          clarifiedCost: Math.round(Math.max(0, totalInitialDiffCost - totalFinalDiffCost) * 100) / 100,
          hasRecountData: totalRecountsDone > 0,
          reconciledItemsCount: reconciledCount,
          sobrantesCost: Math.round(((totalRecountsDone > 0 || weeklyMetrics) ? finalSobrantesCost : sobrantesCost) * 100) / 100,
          faltantesCost: Math.round(((totalRecountsDone > 0 || weeklyMetrics) ? finalFaltantesCost : faltantesCost) * 100) / 100,
          initialSobrantesCost: Math.round(initialSobrantesCost * 100) / 100,
          initialFaltantesCost: Math.round(initialFaltantesCost * 100) / 100,
          damagedCost: Math.round(((totalRecountsDone > 0 || weeklyMetrics) ? finalDamagedCost : totalDamagedCost) * 100) / 100,
          damagedItemsCount: (totalRecountsDone > 0 || weeklyMetrics) ? finalDamagedItems : totalDamagedItems
        },

        // Direct compatibility properties
        totalPositiveDiff: sobrantesUnits,
        totalNegativeDiff: faltantesUnits,
        totalAbsoluteDiffCost: Math.round(((totalRecountsDone > 0 || weeklyMetrics) ? totalFinalDiffCost : totalAbsoluteDiffCost) * 100) / 100,
        initialAbsoluteDiffCost: Math.round(totalInitialDiffCost * 100) / 100,
        finalAbsoluteDiffCost: Math.round(totalFinalDiffCost * 100) / 100,
        recountClarifiedAmount: Math.round(Math.max(0, totalInitialDiffCost - totalFinalDiffCost) * 100) / 100,
        hasRecountData: totalRecountsDone > 0,
        totalDamagedItems: (totalRecountsDone > 0 || weeklyMetrics) ? finalDamagedItems : totalDamagedItems,
        damagedItemsCount: (totalRecountsDone > 0 || weeklyMetrics) ? finalDamagedItems : totalDamagedItems,
        totalDamagedCost: Math.round(((totalRecountsDone > 0 || weeklyMetrics) ? finalDamagedCost : totalDamagedCost) * 100) / 100,
        damagedCost: Math.round(((totalRecountsDone > 0 || weeklyMetrics) ? finalDamagedCost : totalDamagedCost) * 100) / 100
      },
      abcBreakdown: {
        A: {
          ...abcBreakdown.A,
          accuracy: abcBreakdown.A.total > 0 ? ((abcBreakdown.A.exact / abcBreakdown.A.total) * 100).toFixed(1) : '100.0',
          diffCost: Math.round(abcBreakdown.A.diffCost * 100) / 100,
          surplusCost: Math.round(abcBreakdown.A.surplusCost * 100) / 100,
          deficitCost: Math.round(abcBreakdown.A.deficitCost * 100) / 100
        },
        B: {
          ...abcBreakdown.B,
          accuracy: abcBreakdown.B.total > 0 ? ((abcBreakdown.B.exact / abcBreakdown.B.total) * 100).toFixed(1) : '100.0',
          diffCost: Math.round(abcBreakdown.B.diffCost * 100) / 100,
          surplusCost: Math.round(abcBreakdown.B.surplusCost * 100) / 100,
          deficitCost: Math.round(abcBreakdown.B.deficitCost * 100) / 100
        },
        C: {
          ...abcBreakdown.C,
          accuracy: abcBreakdown.C.total > 0 ? ((abcBreakdown.C.exact / abcBreakdown.C.total) * 100).toFixed(1) : '100.0',
          diffCost: Math.round(abcBreakdown.C.diffCost * 100) / 100,
          surplusCost: Math.round(abcBreakdown.C.surplusCost * 100) / 100,
          deficitCost: Math.round(abcBreakdown.C.deficitCost * 100) / 100
        }
      },
      centerStats,
      reportData: reportCollector.build({
        history: closureHistory,
        allCenters: ['TODOS', 'GLOBAL'].includes(cleanCenter) ? (config.centersList || []) : []
      }),
      workerStats,
      counterReliability: counterReliability.summarize(filtered),
      multiLocationSkus: multiLocationSkusList,
      discrepanciesList: discrepanciesList.sort((a, b) => b.absCostoDiferencia - a.absCostoDiferencia)
    };

    // Cache calculation result
    metricsCalculationCache.set(cacheKey, {
      data: result,
      timestamp: Date.now()
    });

    return result;
  }

  // Monthly report: only the inventories selected for one creation month, with the same rules as the
  // dashboard's "Creados en un mes" filter so both always show the same figures.
  async getMonthlyReport({ type = 'TODOS', center = 'TODOS', inventoryId = 'TODOS', inventoryIds = [], month, includeExcluded = false, listOnly = false } = {}) {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('Mes inválido: use el formato AAAA-MM.');
    const current = await this.getDashboardMetrics({ type, center, inventoryId, inventoryIds, period: 'MES_ESPECIFICO', month, includeExcluded, listOnly });
    return { month, type, center, inventoryId, inventoryIds, current };
  }

  invalidateCache(options) {
    invalidateMetricsCache(options);
  }

  async recalculateMetrics(params = {}) {
    const opts = typeof params === 'string' ? {inventoryId:params} : (params || {});
    const metrics = await this.getDashboardMetrics({...opts, forceRefresh:true});
    const resyncedCount = (metrics.sourceDiagnostics || []).filter(source => source.status === 'valid' && source.source === 'GOOGLE_SHEETS').length;
    try {
      auditService.logAction({action:'RECALCULATE_METRICS', user:opts.user?.username || 'Administrador',
        center:opts.center || 'GLOBAL',
        details:`Lectura validada de ${resyncedCount} archivos finales; ${metrics.metricsComplete ? 'completa' : 'con fuentes pendientes'}`});
    } catch (auditErr) {
      console.warn('[metricsService] Warning logging recalculate audit:', auditErr.message);
    }
    return {...metrics, recalculated:true, resyncedCount, recalculatedAt:new Date().toISOString()};
  }

}

const metricsServiceInstance = new MetricsService();
metricsServiceInstance.invalidateMetricsCache = invalidateMetricsCache;

module.exports = metricsServiceInstance;
