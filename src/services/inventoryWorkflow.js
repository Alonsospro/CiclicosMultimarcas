const contract = require('./inventoryContract');

const state = value => contract.identity(value).replace(/_/g, ' ');
function time(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : 0;
  if (typeof value !== 'string') return 0;
  const text = value.trim();
  if (!text) return 0;

  // Sheets returns dates in the spreadsheet locale (es_BO: d/M/yyyy).
  // Date.parse interprets slash dates as US month/day and rejects dates such
  // as 13/10/2026, making valid counts appear older than countNotBefore.
  const localDate = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (localDate) {
    const [, dayText, monthText, yearText, hourText = '0', minuteText = '0', secondText = '0'] = localDate;
    const day = Number(dayText), month = Number(monthText), year = Number(yearText);
    const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
    const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day ||
        hour > 23 || minute > 59 || second > 59) return 0;
    return parsed.getTime();
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : 0;
}
const hasQuantity = value => contract.has(value) && typeof value !== 'boolean' && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
const isFinalized = inv => inv.isFinalized === true || ['REVISADO', 'CERRADO', 'ARCHIVADO'].includes(inv.status);
const countStage = inv => inv.phase === 'RECONTEO_2' || inv.recountRound === 2 ? 2
  : inv.isReconteo || inv.phase === 'RECONTEO' || String(inv.id).startsWith('REC-') ? 1 : 0;

function hasCount(item, stage = 0, since = null) {
  const [good, , total, , , date] = contract.stages[stage];
  const alias = stage === 0 ? item.Stock_Fisico : stage === 1 ? item.Reconteo_Fisico : undefined;
  const itemDate = item[date] || (stage > 0 ? (item.Fecha_Ultimo_Conteo || item.modificationHistory?.slice(-1)[0]?.timestamp) : null);
  const hasQty = [item[good], item[total], alias].some(hasQuantity) || (stage === 1 && item.Estado_Reconteo === 'Recontado');
  if (!hasQty) return false;
  if (!since) return true;
  const t = time(itemDate);
  return t > 0 && t >= time(since);
}

function review(item, round, records = [], since = null) {
  const second = round === 2;
  const row = {
    round,
    corroboracion: item[second ? 'Estado_Justificacion_2' : 'Estado'],
    justification: item[second ? 'Comentario_Justificacion_2' : 'Comentario_Justificacion'],
    reasonType: item[second ? 'Razon_Justificacion_2' : 'Razon'],
    reviewedBy: item[second ? 'Responsable_Justificacion_2' : 'Responsable_Justificacion'],
    reviewedAt: item[second ? 'Fecha_Justificacion_2' : 'Fecha_Primera_Justificacion'],
    photoUrl: item[second ? 'foto_justificacion_2' : 'foto_justificacion'],
    photoUrls: item[second ? 'fotos_justificacion_2' : 'fotos_justificacion'] || [],
    justifiedQuantity: item[second ? 'Cantidad_Justificada_2' : 'Cantidad_Justificada_1']
  };
  const matches = records.filter(j => !j.superseded && Number(j.round || 1) === round && contract.member(j) === contract.member(item));
  const latest = [row, ...matches].sort((a, b) => time(b.reviewedAt) - time(a.reviewedAt))[0];
  const decision = state(latest.corroboracion || latest.corroboration);
  const countDate = item[contract.stages[second ? (hasCount(item, 2) ? 2 : 1) : 0][5]];
  let complete = ['CUADRA', 'NO CUADRA'].includes(decision) && !!String(latest.justification || '').trim()
    && time(latest.reviewedAt) > 0 && time(latest.reviewedAt) >= Math.max(time(since), time(countDate) - 3600000);
  if (contract.isWeekly(item) && decision === 'CUADRA') {
    // Validate this review against its own physical stage, including when a later stage exists.
    const stage = second ? (hasCount(item, 2) ? 2 : 1) : 0;
    const physical = item[contract.stages[stage][2]];
    complete = complete && contract.has(latest.justifiedQuantity)
      && Number.isSafeInteger(Number(latest.justifiedQuantity))
      && contract.has(physical) && Number(physical) + Number(latest.justifiedQuantity) === Number(item.Stock_Sistema);
  }
  return {...latest, round, corroboracion: decision, complete};
}

function initialDiscrepancy(item) {
  if (!hasCount(item)) return false;
  const total = contract.has(item.Stock_Total) ? Number(item.Stock_Total)
    : Number(item.Stock_Buen_Estado ?? item.Stock_Fisico) + Number(item.Mal_estado || 0);
  const system = Number(contract.isWeekly(item) ? item.Stock_Sistema : (item.Stock_Sistema_Original ?? item.Stock_Sistema));
  if (!contract.isWeekly(item) && system < 0 && total === 0 && Number(item.Mal_estado || 0) === 0) return false;
  return total !== system || Number(item.Mal_estado || 0) > 0;
}

// Membership is recorded when recount is enabled; a zero difference never removes a member.
function recountKeys(inv, child) {
  // The linked recount inventory is the concrete membership list. A restored
  // parent can contain stale keys for the whole inventory, so prefer the child
  // whenever it exists and is populated.
  if (child?.items?.length) return new Set(child.items.map(contract.member));
  if (Array.isArray(inv.recountItemKeys) && inv.recountItemKeys.length) return new Set(inv.recountItemKeys);
  if (!(inv.hasRecount || inv.isReconteo || inv.status === 'RECONTEO_COMPLETADO' || countStage(inv))) return new Set();
  // Count fields describe observations, not recount membership. Inferring membership
  // from them can incorrectly pull every counted item into second justification.
  return new Set((inv.items || []).filter(item => item.isReconteoItem || item.requiereReconteo)
    .map(contract.member));
}

// The second recount covers only the items left NO CUADRA by the review of the first one.
function activeCountKeys(inv) {
  return countStage(inv) === 2 && inv.recount2ItemKeys?.length ? new Set(inv.recount2ItemKeys) : recountKeys(inv);
}

// Without a recorded second list (reopened inventories) the whole membership shares one stage.
function recountStageOf(inv, item) {
  if (inv.recount2ItemKeys?.length) return inv.recount2ItemKeys.includes(contract.member(item)) ? 2 : 1;
  return inv.hasRecount2 || inv.recountRound === 2 ? 2 : 1;
}

function plan(inv, child, records = []) {
  const keys = recountKeys(inv, child);
  const finalized = isFinalized(inv);
  // Every signed primary count sends discrepancies to recount before review/justification.
  const directRecountRequired = true;
  const countComplete = (inv.items || []).length > 0 && inv.items.every(item => hasCount(item));
  const stageOf = item => recountStageOf(inv, item);
  const hasSecondList = !!inv.recount2ItemKeys?.length;
  // Only items recounted again need a new second review; the others keep the one they have.
  const secondSince = item => hasSecondList && stageOf(item) === 2 ? inv.recount2ReviewNotBefore : inv.secondReviewNotBefore;
  const members = (inv.items || []).filter(item => keys.has(contract.member(item)));
  const childFinished = !child || ['RECONTEO_COMPLETADO', 'REVISADO'].includes(child.status);
  const isReconteoStage = inv.status === 'RECONTEO_COMPLETADO';
  // An oversized membership list (e.g. a restored recount copying the whole
  // inventory) must not demand recounts for items that already matched.
  const recountRequired = members.filter(initialDiscrepancy);
  const recountSince = childFinished ? null : (inv.countNotBefore || inv.recountEnabledAt);
  const recountComplete = !keys.size || (isReconteoStage && members.length === keys.size
    && childFinished
    && recountRequired.every(item => hasCount(item, stageOf(item), recountSince)));
  const reopeningJustification = inv.reopenedPhase === 'JUSTIFICACION';
  // Justification reopened for some codes only: those need a new review of their own round, the others keep
  // the one they closed with. Without a list nothing is invalidated: every code may be reviewed again.
  const reopenKeys = reopeningJustification && Array.isArray(inv.reopenItemKeys) && inv.reopenItemKeys.length
    ? new Set(inv.reopenItemKeys) : null;
  const rows = (inv.items || []).map(item => {
    const reopened = !reopenKeys || reopenKeys.has(contract.member(item));
    const fresh = reopenKeys && reopened ? inv.reopenReviewNotBefore : null;
    const first = review(item, 1, records, fresh || inv.firstReviewNotBefore);
    const second = review(item, 2, records, fresh || secondSince(item));
    const recounted = keys.has(contract.member(item));
    // A code goes to the second justification only through its recount, also when reopened: Sheets refuses
    // a second review of a code whose first one was CUADRA.
    const round = recounted ? 2 : 1;
    const current = round === 2 ? second : first;
    const stage = recounted ? stageOf(item) : 0;
    const countSince = !stage ? inv.countNotBefore
      : hasSecondList && stage === 1 ? null : (inv.countNotBefore || inv.recountEnabledAt);
    // Explanations of the first recount replaced in Sheets by those of the second one.
    const superseded = records.filter(j => j.superseded && contract.member(j) === contract.member(item));
    const canJustify = !finalized && (!directRecountRequired || reopeningJustification || keys.size > 0) && (reopeningJustification
      ? reopened && ['PENDIENTE_JUSTIFICACION', 'RECONTEO_COMPLETADO'].includes(inv.status)
      : countComplete && (round === 1
        ? inv.status === 'PENDIENTE_JUSTIFICACION' && !keys.size
        : inv.status === 'RECONTEO_COMPLETADO' && recountComplete)
        && hasCount(item, stage, countSince));
    // A stale or oversized recount membership list must not pull an item into
    // second justification when its original count already matched the system.
    const requiresSecondJustification = recounted && initialDiscrepancy(item);
    return {...item, justificationRound: round, requiresSecondJustification, reopenLocked: !reopened,
      canJustify, isJustified: current.complete || !reopened, reviewComplete: current.complete || !reopened,
      // Keep imported decisions visible in the review form even when they are
      // incomplete; closure still depends on reviewComplete below.
      reviewStatus: current.corroboracion,
      justificationDetails: current.corroboracion ? current : null,
      justificationHistory: [first, ...superseded,
        ...(superseded.some(r => time(r.reviewedAt) === time(second.reviewedAt)) ? [] : [second])]
        .filter(r => time(r.reviewedAt)),
      // Justification history must not resurrect a balanced initial-count item.
      // A NO CUADRA decision only remains actionable while the current initial
      // count still has a discrepancy; recount members are handled separately
      // through requiresSecondJustification above.
      needsInitialReview: initialDiscrepancy(item)};
  }).filter(item => item.needsInitialReview || item.requiresSecondJustification);
  const initialPending = rows.filter(item => item.needsInitialReview && !review(item, 1, records, inv.firstReviewNotBefore).complete);
  const noCuadra = rows.filter(item => review(item, 1, records, inv.firstReviewNotBefore).corroboracion === 'NO CUADRA');
  const pending = rows.filter(item => !item.reviewComplete);
  const secondNoCuadra = rows.filter(item => keys.has(contract.member(item)) && item.reviewComplete && item.reviewStatus === 'NO CUADRA');
  const mustEnableDirectRecount = !finalized && inv.status === 'PENDIENTE_JUSTIFICACION' && !keys.size
    && inv.reopenedPhase !== 'JUSTIFICACION' && countComplete && rows.some(item => item.needsInitialReview);
  const canClose = !mustEnableDirectRecount && !finalized && ['PENDIENTE_JUSTIFICACION', 'RECONTEO_COMPLETADO'].includes(inv.status)
    && countComplete && recountComplete && !pending.length
    // NO CUADRA at the first review may close without a recount: those differences are settled with administration.
    && (reopeningJustification || isReconteoStage || !initialPending.length);
  const closeBlockers = finalized || canClose ? [] : closeBlockersFor({inv, child, keys, members, recountRequired,
    stageOf, recountSince, childFinished, isReconteoStage, pending, initialPending, noCuadra, reopeningJustification});
  return {items: rows, keys, initialPending, noCuadra, secondNoCuadra, pending, finalized, canClose, closeBlockers,
    canEnableRecount: !directRecountRequired && !finalized && inv.status === 'PENDIENTE_JUSTIFICACION' && !keys.size
      && countComplete && !initialPending.length && noCuadra.length > 0,
    // Recount straight after the first count, before the first justifications are done.
    canEnableDirectRecount: directRecountRequired && mustEnableDirectRecount,
    // Forcing only skips justifications: every signed quantity must already exist.
    canForceClose: !finalized && !mustEnableDirectRecount && ['PENDIENTE_JUSTIFICACION', 'RECONTEO_COMPLETADO'].includes(inv.status) && countComplete && childFinished,
    canEnableRecount2: !finalized && isReconteoStage && !inv.hasRecount2 && countStage(inv) !== 2
      && countComplete && recountComplete && !pending.length && secondNoCuadra.length > 0};
}

function memberLabel(key) {
  try { return JSON.parse(key).filter(Boolean).join(' / '); } catch (_) { return String(key); }
}

// Explains, in the user's terms, which closing condition of plan() is not met.
function closeBlockersFor({inv, child, keys, members, recountRequired, stageOf, recountSince, childFinished,
  isReconteoStage, pending, initialPending, noCuadra, reopeningJustification}) {
  const label = item => `${item.SKU || item.id}${item.Almacen ? ` (${item.Almacen})` : ''}`;
  const list = items => items.slice(0, 5).map(label).join(', ') + (items.length > 5 ? ` y ${items.length - 5} más` : '');
  const blockers = [];
  if (!['PENDIENTE_JUSTIFICACION', 'RECONTEO_COMPLETADO'].includes(inv.status))
    blockers.push(`El inventario está en estado ${inv.status || 'desconocido'}; debe estar en justificación.`);
  const uncounted = (inv.items || []).filter(item => !hasCount(item));
  if (!(inv.items || []).length) blockers.push('El inventario no tiene ítems.');
  else if (uncounted.length) blockers.push(`${uncounted.length} ítem(s) sin primer conteo: ${list(uncounted)}.`);
  if (keys.size) {
    if (!isReconteoStage) blockers.push('Hay ítems marcados para reconteo, pero el reconteo no figura como completado.');
    if (child && !childFinished) blockers.push(`El reconteo ${child.id} está en estado ${child.status || 'desconocido'}; debe terminarse y firmarse.`);
    const memberKeys = new Set(members.map(contract.member));
    const missing = [...keys].filter(key => !memberKeys.has(key));
    if (missing.length) blockers.push(`${missing.length} ítem(s) del reconteo ya no coinciden con el inventario (SKU, almacén o ubicación cambiaron): ${missing.slice(0, 5).map(memberLabel).join(', ')}.`);
    if (isReconteoStage) {
      const unrecounted = recountRequired.filter(item => !hasCount(item, stageOf(item), recountSince));
      if (unrecounted.length) blockers.push(`${unrecounted.length} ítem(s) sin cantidad de reconteo ${stageOf(unrecounted[0])}: ${list(unrecounted)}.`);
    }
  }
  if (pending.length) blockers.push(`${pending.length} justificación(es) pendiente(s): ${list(pending)}.`);
  if (!reopeningJustification && !isReconteoStage) {
    if (initialPending.length) blockers.push(`${initialPending.length} primera(s) justificación(es) pendiente(s): ${list(initialPending)}.`);
  }
  return blockers.length ? blockers : ['Condición de cierre no identificada; revise el inventario.'];
}

function assertJustification(inv, item, round, context, explanation) {
  if (![1, 2].includes(round)) throw new Error('Ronda de justificación inválida');
  const skuMatches = (a, b) => {
    const normA = contract.identity(a);
    const normB = contract.identity(b);
    if (normA === normB) return true;
    return normA.replace(/^JD[_-]?/i, '') === normB.replace(/^JD[_-]?/i, '');
  };
  const entry = context.items.find(it => (item.id && it.id === item.id) ||
    contract.member(it) === contract.member(item) ||
    (skuMatches(it.SKU, item.SKU) && contract.identity(it.Almacen) === contract.identity(item.Almacen)) ||
    skuMatches(it.SKU, item.SKU));
  if (entry?.reopenLocked) throw new Error('Este código no fue habilitado al reabrir el inventario; conserva su justificación.');
  if (!entry || entry.justificationRound !== round || !entry.canJustify)
    throw new Error('La justificación no está habilitada: finalice y firme el conteo o reconteo correspondiente.');
  if (!String(explanation || '').trim()) throw new Error('Es obligatorio explicar el resultado, tanto CUADRA como NO CUADRA.');
}

module.exports = {time, hasCount, countStage, isFinalized, review, recountKeys, activeCountKeys, recountStageOf, plan, assertJustification};
