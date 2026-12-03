const express = require('express');
const router = express.Router();
const metricsService = require('../services/metricsService');
const inventoryTrackingService = require('../services/inventoryTrackingService');
const justificationPhotoReport = require('../services/justificationPhotoReport');
const auditService = require('../services/auditService');
const { authenticate, requireRole, requireSuperadminAlonso, requireProgressAccess } = require('../middlewares/authMiddleware');
const firebaseSyncService = require('../services/firebaseSyncService');

// Aggregate scores may be visible to auxiliaries; signed quantities remain private during blind counts.
router.use((req, res, next) => {
  const json = res.json.bind(res);
  res.json = body => {
    if (req.user?.role === 'AUXILIAR' && body?.counterReliability) {
      return json({...body, counterReliability: {...body.counterReliability,
        workers: body.counterReliability.workers.map(worker => ({...worker, records: []}))}});
    }
    return json(body);
  };
  next();
});

// GET /api/dashboard/usage — estimated daily Firestore consumption (Exclusivo Superadmin Alonso)
router.get('/usage', authenticate, requireSuperadminAlonso, (req, res) => {
  res.json({success:true, usage:firebaseSyncService.usage.snapshot()});
});

// GET /api/dashboard/tracking — status and active workflow stage per inventory launch (Alonso y Juan Carlos)
router.get('/tracking', authenticate, requireProgressAccess, async (req, res) => {
  try {
    const type = req.query.type || 'TODOS';
    const center = (req.user.role === 'ADMIN' || req.user.isSuperadmin) ? (req.query.center || 'TODOS') : req.user.center;
    const data = await inventoryTrackingService.getTracking({type, center, refresh:req.query.refresh === 'true' || req.query.refresh === '1'});
    res.json({success:true, ...data});
  } catch (err) {
    console.error('[dashboardRoutes] Error in /tracking:', err);
    res.status(500).json({success:false, message:err.message});
  }
});

// GET /api/dashboard/justification-photos — photo backing of each justification (Alonso y Juan Carlos)
router.get('/justification-photos', authenticate, requireProgressAccess, async (req, res) => {
  try {
    const { type, center, suffix } = req.query;
    res.json({success:true, ...await justificationPhotoReport.getReport({type, center, suffix})});
  } catch (err) {
    console.error('[dashboardRoutes] Error in /justification-photos:', err);
    res.status(500).json({success:false, message:err.message});
  }
});

// Hand-picked inventories to consolidate: a JSON list, or already an array in a request body.
function parseInventoryIds(value) {
  if (Array.isArray(value)) return value.map(String);
  try {
    const parsed = JSON.parse(String(value || '[]'));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (_) { return []; }
}

// GET /api/dashboard/metrics
router.get('/metrics', authenticate, async (req, res) => {
  try {
    let { type, center, inventoryId, period, month, startDate, endDate, week, refresh, recalculate, listOnly } = req.query;

    if (type === 'undefined' || type === 'null') type = 'TODOS';
    if (center === 'undefined' || center === 'null') center = 'TODOS';
    if (inventoryId === 'undefined' || inventoryId === 'null') inventoryId = 'TODOS';
    if (period === 'undefined' || period === 'null') period = 'TODO';
    if (startDate === 'undefined' || startDate === 'null' || startDate === '') startDate = null;
    if (endDate === 'undefined' || endDate === 'null' || endDate === '') endDate = null;
    if (week === 'undefined' || week === 'null' || week === '') week = null;

    const targetCenter = (req.user.role === 'ADMIN' || req.user.isSuperadmin) ? center : req.user.center;

    if (recalculate === 'true' || recalculate === '1') {
      const data = await metricsService.recalculateMetrics({
        type: type || 'TODOS',
        center: targetCenter || 'TODOS',
        inventoryId: inventoryId || 'TODOS',
        inventoryIds: parseInventoryIds(req.query.inventoryIds),
        period: period || 'TODO',
        month,
        startDate,
        endDate,
        week,
        user: req.user
      });
      return res.json({ success: true, ...data });
    }

    if (refresh === 'true' || refresh === '1') {
      metricsService.invalidateCache();
    }

    const data = await metricsService.getDashboardMetrics({
      type: type || 'TODOS',
      center: targetCenter || 'TODOS',
      inventoryId: inventoryId || 'TODOS',
      inventoryIds: parseInventoryIds(req.query.inventoryIds),
      period: period || 'TODO',
      month,
      startDate,
      endDate,
      week,
      forceRefresh: (refresh === 'true' || refresh === '1'),
      listOnly: (listOnly === 'true' || listOnly === '1')
    });

    res.json({ success: true, ...data });
  } catch (err) {
    console.error('[dashboardRoutes] Error in /metrics:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/dashboard/monthly-report — how the selected inventories of one creation month advanced
router.get('/monthly-report', authenticate, async (req, res) => {
  try {
    const { type, center, month, inventoryId } = req.query;
    const clean = value => (!value || value === 'undefined' || value === 'null') ? 'TODOS' : value;
    const targetCenter = (req.user.role === 'ADMIN' || req.user.isSuperadmin) ? clean(center) : req.user.center;
    const data = await metricsService.getMonthlyReport({ type: clean(type), center: targetCenter || 'TODOS', inventoryId: clean(inventoryId), month,
      inventoryIds: parseInventoryIds(req.query.inventoryIds),
      includeExcluded: String(req.query.includeExcluded || '').toLowerCase() === 'true',
      listOnly: String(req.query.listOnly || '').toLowerCase() === 'true' });
    res.json({ success: true, ...data });
  } catch (err) {
    console.error('[dashboardRoutes] Error in /monthly-report:', err);
    res.status(/Mes inválido/.test(err.message) ? 400 : 500).json({ success: false, message: err.message });
  }
});

// POST /api/dashboard/recalculate (Recalculate metrics directly from Database & Google Sheets)
router.post('/recalculate', authenticate, async (req, res) => {
  try {
    let { type, center, inventoryId, period, month, startDate, endDate, week } = req.body || {};

    if (type === 'undefined' || type === 'null') type = 'TODOS';
    if (center === 'undefined' || center === 'null') center = 'TODOS';
    if (inventoryId === 'undefined' || inventoryId === 'null') inventoryId = 'TODOS';
    if (period === 'undefined' || period === 'null') period = 'TODO';
    if (startDate === 'undefined' || startDate === 'null' || startDate === '') startDate = null;
    if (endDate === 'undefined' || endDate === 'null' || endDate === '') endDate = null;
    if (week === 'undefined' || week === 'null' || week === '') week = null;

    const targetCenter = (req.user.role === 'ADMIN' || req.user.isSuperadmin) ? center : req.user.center;

    const data = await metricsService.recalculateMetrics({
      type: type || 'TODOS',
      center: targetCenter || 'TODOS',
      inventoryId: inventoryId || 'TODOS',
      inventoryIds: parseInventoryIds(req.body?.inventoryIds),
      period: period || 'TODO',
      month,
      startDate,
      endDate,
      week,
      user: req.user
    });

    res.json({ success: true, message: data.metricsComplete ? 'Archivos leídos y métricas validadas' : 'Lectura terminada con archivos pendientes de validación', ...data });
  } catch (err) {
    console.error('[dashboardRoutes] Error in /recalculate:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/dashboard/audit (Audit trail logs)
router.get('/audit', authenticate, (req, res) => {
  try {
    let { inventoryId, center, startDate, endDate, limit } = req.query;

    if (inventoryId === 'undefined' || inventoryId === 'null' || inventoryId === 'TODOS') inventoryId = null;
    if (center === 'undefined' || center === 'null') center = 'TODOS';
    if (startDate === 'undefined' || startDate === 'null' || startDate === '') startDate = null;
    if (endDate === 'undefined' || endDate === 'null' || endDate === '') endDate = null;

    const targetCenter = (req.user.role === 'ADMIN' || req.user.isSuperadmin) ? center : req.user.center;

    const logs = auditService.getAuditLogs({
      inventoryId: inventoryId || undefined,
      center: targetCenter,
      startDate,
      endDate,
      limit: limit ? parseInt(limit, 10) : 200
    });

    res.json({ success: true, logs });
  } catch (err) {
    console.error('[dashboardRoutes] Error in /audit:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
