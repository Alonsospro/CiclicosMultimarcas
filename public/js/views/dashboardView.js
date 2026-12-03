// View: Executive Dashboard & Advanced ERU Metrics
window.DashboardView = {
  chartAccuracyDonut: null,
  chartDiscrepanciesBar: null,
  chartAbc: null,
  chartCenters: null,
  currentData: null,
  currentDiscFilter: 'ALL',
  // Inventories picked by hand to consolidate; null consolidates every closed one of the filters.
  selection: null,
  available: [],

  init() {
    this.initPeriodSelectors();
    this.setupListeners();
  },

  initPeriodSelectors(earliestDateStr) {
    const monthSelect = document.getElementById('dash-filter-month');
    const fullMonthsEs = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

    const today = new Date();

    if (monthSelect) {
      const prevMonth = monthSelect.value;
      monthSelect.replaceChildren();
      const monthsList = [];
      const mDate = new Date(today.getFullYear(), today.getMonth(), 1);

      for (let i = 0; i < 12; i++) {
        const y = mDate.getFullYear();
        const m = mDate.getMonth();
        const val = `${y}-${String(m + 1).padStart(2, '0')}`;
        const isCurrent = i === 0;
        const label = `${fullMonthsEs[m]} ${y}${isCurrent ? ' (Mes Actual)' : ''}`;
        monthsList.push({ value: val, label });
        mDate.setMonth(mDate.getMonth() - 1);
      }

      monthsList.forEach(m => {
        monthSelect.appendChild(new Option(m.label, m.value));
      });

      if (prevMonth && monthsList.some(m => m.value === prevMonth)) {
        monthSelect.value = prevMonth;
      }
    }
  },

  setupListeners() {
    // Filter controls
    document.getElementById('dash-filter-period')?.addEventListener('change', (e) => {
      const isCustom = e.target.value === 'PERSONALIZADO';
      const customBox = document.getElementById('dash-custom-dates-box');
      const specificBox = document.getElementById('dash-specific-period-box');
      const exactWeek = e.target.value === 'SEMANA_ESPECIFICA';
      const exactMonth = e.target.value === 'MES_ESPECIFICO';
      if (customBox) customBox.style.display = isCustom ? 'inline-flex' : 'none';
      if (specificBox) specificBox.style.display = exactWeek || exactMonth ? 'inline-flex' : 'none';
      const week = document.getElementById('dash-filter-week');
      const month = document.getElementById('dash-filter-month');
      const inventory = document.getElementById('dash-filter-inventory');
      if (week) week.style.display = exactWeek ? '' : 'none';
      if (month) month.style.display = exactMonth ? '' : 'none';
      if (inventory) inventory.style.display = exactWeek ? 'none' : '';
      if (exactWeek && inventory) inventory.value = 'TODOS';
      this.onFiltersChanged();
    });

    document.getElementById('dash-filter-start-date')?.addEventListener('change', () => this.onFiltersChanged());
    document.getElementById('dash-filter-end-date')?.addEventListener('change', () => this.onFiltersChanged());
    document.getElementById('dash-filter-week')?.addEventListener('change', () => {
      const inventory = document.getElementById('dash-filter-inventory');
      if (inventory) inventory.value = 'TODOS';
      this.reset();
    });
    document.getElementById('dash-filter-month')?.addEventListener('change', () => this.onFiltersChanged());

    for (const id of ['dash-filter-type', 'dash-filter-center']) {
      document.getElementById(id)?.addEventListener('change', () => {
        const inventory = document.getElementById('dash-filter-inventory');
        if (inventory) inventory.value = 'TODOS';
        this.onFiltersChanged();
      });
    }

    document.getElementById('dash-filter-inventory')?.addEventListener('change', () => this.reset());
    document.getElementById('btn-dash-view-report')?.addEventListener('click', () => this.loadDashboard());
    document.getElementById('btn-dash-pick')?.addEventListener('click', () => this.openPicker());
    document.getElementById('dash-pick-list')?.addEventListener('change', () => this.updatePickerCount());
    document.getElementById('dash-pick-all')?.addEventListener('click', () => this.checkPicker(() => true));
    document.getElementById('dash-pick-none')?.addEventListener('click', () => this.checkPicker(() => false));
    document.getElementById('dash-pick-clean')?.addEventListener('click', () => {
      const suspects = this.duplicateNotes(this.available);
      this.checkPicker(id => this.isClosedOption(this.available.find(inv => inv.id === id)) && !suspects.has(id));
    });
    document.getElementById('btn-dash-pick-apply')?.addEventListener('click', () => this.applyPicker());
    document.getElementById('btn-dash-refresh')?.addEventListener('click', () => {
      const btn = document.getElementById('btn-dash-refresh');
      const icon = btn?.querySelector('i');
      if (icon) icon.classList.add('fa-spin');
      // Without a report on screen there is only the list of choices to update.
      (this.currentData ? this.loadDashboard() : this.loadInventoryList()).finally(() => {
        if (icon) icon.classList.remove('fa-spin');
      });
    });

    document.getElementById('btn-dash-recalculate')?.addEventListener('click', () => {
      this.recalculateMetrics();
    });

    document.getElementById('btn-dash-banner-recalculate')?.addEventListener('click', () => {
      this.recalculateMetrics();
    });
    
    document.getElementById('btn-dash-clear-inventory')?.addEventListener('click', () => {
      const invSelect = document.getElementById('dash-filter-inventory');
      if (invSelect) {
        invSelect.value = 'TODOS';
        this.setSelection(null);
        this.loadDashboard();
      }
    });

    // Dashboard owns these handlers; assigning onclick also keeps rebinding idempotent.
    for (const id of ['btn-dash-print-report', 'btn-dash-banner-print-report']) {
      const button = document.getElementById(id);
      if (button) button.onclick = (event) => {
        event.preventDefault();
        this.printReport();
      };
    }

    const monthlyButton = document.getElementById('btn-dash-monthly-report');
    if (monthlyButton) monthlyButton.onclick = (event) => {
      event.preventDefault();
      window.MetricsReportModal?.generateMonthlyReport();
    };

    // Tabs navigation
    document.querySelectorAll('.dash-tab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const targetTab = btn.getAttribute('data-dash-tab');
        this.switchTab(targetTab);
      });
    });

    // Worker search filter
    document.getElementById('input-search-worker')?.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      this.filterWorkersTable(q);
    });

    // Discrepancy pill filters
    document.querySelectorAll('.pill-btn[data-disc-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pill-btn[data-disc-filter]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.currentDiscFilter = btn.getAttribute('data-disc-filter') || 'ALL';
        this.renderDiscrepancies(this.currentData?.discrepanciesList || [], this.currentDiscFilter);
      });
    });

    // CSV Export
    document.getElementById('btn-export-discrepancies-csv')?.addEventListener('click', () => {
      this.exportDiscrepanciesCSV();
    });

    document.getElementById('btn-trend-mode-history')?.addEventListener('click', () => this.setTrendMode('history'));
    document.getElementById('btn-trend-mode-centers')?.addEventListener('click', () => this.setTrendMode('centers'));

    // Overview Consolidado XLSX Export
    document.getElementById('btn-export-overview-xlsx')?.addEventListener('click', () => {
      this.exportOverviewXLSX();
    });
  },

  switchTab(tabId) {
    document.querySelectorAll('.dash-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-dash-tab') === tabId);
    });

    document.querySelectorAll('.dash-tab-pane').forEach(pane => {
      pane.classList.toggle('active', pane.id === tabId);
    });

    // Trigger chart resize when switching to overview tab
    if (tabId === 'tab-overview') {
      setTimeout(() => {
        this.chartAccuracyDonut?.resize();
        this.chartDiscrepanciesBar?.resize();
        this.chartAbc?.resize();
        this.chartCenters?.resize();
        this.chartEriTrend?.resize();
      }, 50);
    }
  },

  printReport() {
    const data = this.currentData;
    if (this.isLoadingMetrics) {
      return window.Toast?.warning('Espere a que termine la actualización de las métricas.');
    }
    if (this.metricsLoadFailed || !data?.summary) {
      return window.Toast?.warning('Cargue las métricas del dashboard antes de imprimir.');
    }
    if (data.metricsComplete === false || data.metricsValid === false) {
      return window.Toast?.warning('Valide los archivos antes de generar el informe.');
    }
    const report = window.MetricsReportModal;
    if (typeof report?.openReportWithData !== 'function') {
      return window.Toast?.warning('El módulo de reportes se está inicializando.');
    }
    if (report.isGenerating) return;

    // Freeze the displayed data so refreshes cannot change an already open report.
    // Printing never fetches or recalculates metrics.
    const snapshot = JSON.parse(JSON.stringify(data));
    const filters = snapshot.filters || {};
    const inventory = snapshot.selectedInventory || {
      id: 'CONSOLIDADO',
      name: 'Métricas del dashboard · Consolidado',
      center: filters.center || 'TODOS',
      type: filters.type || 'TODOS',
      totalItems: snapshot.summary.totalItemsAudited || 0
    };
    report.openReportWithData(inventory, snapshot);
  },

  async recalculateMetrics() {
    const requestSerial = this.requestSerial = (this.requestSerial || 0) + 1;
    this.isLoadingMetrics = true;
    this.setMetricsPending();
    this.showEmptyState(false);
    this.metricsLoadFailed = false;
    const btnRecalc = document.getElementById('btn-dash-recalculate');
    const btnBanner = document.getElementById('btn-dash-banner-recalculate');
    const iconRecalc = btnRecalc?.querySelector('i');
    const iconBanner = btnBanner?.querySelector('i');

    if (iconRecalc) iconRecalc.className = 'fa-solid fa-spinner fa-spin';
    if (iconBanner) iconBanner.className = 'fa-solid fa-spinner fa-spin';
    const endWait = window.DeerLoader?.show('Leyendo los datos de Google Sheets...');
    if (btnRecalc) btnRecalc.disabled = true;
    if (btnBanner) btnBanner.disabled = true;

    if (window.Toast) {
      window.Toast.info('Leyendo archivos de Google Sheets y validando sus datos...', 4000);
    }

    const user = window.Auth?.currentUser;
    const isAdmin = user && (user.role === 'ADMIN' || user.isSuperadmin);
    const period = document.getElementById('dash-filter-period')?.value || 'TODO';
    const startDate = document.getElementById('dash-filter-start-date')?.value || '';
    const endDate = document.getElementById('dash-filter-end-date')?.value || '';
    const type = document.getElementById('dash-filter-type')?.value || 'TODOS';
    const center = isAdmin
      ? (document.getElementById('dash-filter-center')?.value || 'TODOS')
      : (user?.center || '1120');
    const inventoryId = document.getElementById('dash-filter-inventory')?.value || 'TODOS';

    try {
      const params = {
        type,
        center,
        inventoryId: period === 'SEMANA_ESPECIFICA' && document.getElementById('dash-filter-week')?.value !== 'TODOS'
          ? document.getElementById('dash-filter-week').value
          : inventoryId,
        period
      };
      if (this.selection) {
        params.inventoryId = 'TODOS';
        params.inventoryIds = this.selection;
      }
      if (period === 'PERSONALIZADO') {
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;
      } else if (period === 'MES_ESPECIFICO') {
        params.month = document.getElementById('dash-filter-month')?.value || '';
      }

      const auditParams = {
        center,
        limit: 100
      };
      if (params.inventoryId && params.inventoryId !== 'TODOS') {
        auditParams.inventoryId = params.inventoryId;
      }

      const [recalcRes, auditRes] = await Promise.all([
        window.API.recalculateDashboardMetrics(params),
        window.API.getAuditLogs(auditParams).catch(() => ({logs:[]}))
      ]);

      if (requestSerial !== this.requestSerial) return;
      this.currentData = recalcRes;
      this.currentData.auditLogs = auditRes.logs || [];
      if (recalcRes.earliestInventoryDate) {
        this.initPeriodSelectors(recalcRes.earliestInventoryDate);
      }

      // Update Inventory dropdown options dynamically
      this.available = recalcRes.availableInventories || [];
      this.updateInventoryDropdown(recalcRes.availableInventories || [], recalcRes.filters?.inventoryId);
      this.updateInventoryNumberDropdown(recalcRes.availableInventories || []);

      // Update Context Banner
      this.renderContextBanner(recalcRes.selectedInventory, recalcRes.filters);
      this.renderSourceValidation(this.currentData);
      if (recalcRes.metricsValid !== false) {
        this.renderWeeklyGroups(recalcRes);
        this.renderDuration(recalcRes);
        this.renderKPIs(recalcRes.summary, recalcRes.workerStats || []);
        this.renderCharts(recalcRes);
        this.renderWorkersRanking(recalcRes.workerStats || []);
        this.renderMultiLocations(recalcRes.multiLocationSkus || []);
        this.renderDiscrepancies(recalcRes.discrepanciesList || [], this.currentDiscFilter);
        this.renderAuditLogs(auditRes.logs || []);
      }

      const countMsg = recalcRes.resyncedCount > 0
        ? ` (${recalcRes.resyncedCount} archivos leídos de Google Sheets)`
        : '';
      if (recalcRes.metricsComplete === false) {
        const issue = (recalcRes.sourceDiagnostics || []).find(source => source.status !== 'valid' && source.issues?.length)?.issues[0];
        window.Toast?.warning((recalcRes.metricsValid === false ? 'No se pudieron recalcular las métricas. ' : 'Consolidado parcial. ') +
          (issue || 'Hay archivos pendientes de validación.'), 12000);
      }
      else window.Toast?.success(`Métricas recalculadas exitosamente con la información más reciente${countMsg}.`);
    } catch (err) {
      console.error('[dashboardView] Error recalculating metrics:', err);
      if (requestSerial === this.requestSerial) {
        this.metricsLoadFailed = true;
        this.renderSourceValidation({metricsValid:false, metricsComplete:false, sourceDiagnostics:[{status:'unavailable', issues:[err.message || 'Error al leer las fuentes de métricas']} ]});
        window.Toast?.danger(err.message || 'Error al leer las fuentes de métricas');
      }
    } finally {
      endWait?.();
      if (requestSerial === this.requestSerial) this.isLoadingMetrics = false;
      if (iconRecalc) iconRecalc.className = 'fa-solid fa-calculator';
      if (iconBanner) iconBanner.className = 'fa-solid fa-calculator';
      if (btnRecalc) btnRecalc.disabled = false;
      if (btnBanner) btnBanner.disabled = false;
    }
  },

  // Entering the view reads no inventory: it offers the choices and waits for "Ver informe".
  open() {
    const user = window.Auth?.currentUser;
    const owner = `${user?.username || ''}|${user?.center || ''}|${window.Auth?.sessionVersion || ''}`;
    // A report belongs to the session that asked for it.
    if (this.owner !== owner) {
      this.owner = owner;
      this.reset();
    }
    if (this.currentData || this.isLoadingMetrics) return Promise.resolve();
    this.showEmptyState(true);
    return this.loadInventoryList();
  },

  // Discards the report on screen and any answer still on its way.
  reset() {
    this.setSelection(null);
    this.requestSerial = (this.requestSerial || 0) + 1;
    this.isLoadingMetrics = false;
    this.metricsLoadFailed = false;
    this.setMetricsPending();
    this.showEmptyState(true);
  },

  onFiltersChanged() {
    this.reset();
    this.available = [];
    return this.loadInventoryList();
  },

  showEmptyState(visible, message) {
    const card = document.getElementById('dash-empty-state');
    if (card) card.style.display = visible ? '' : 'none';
    const status = document.getElementById('dash-empty-status');
    if (status) status.textContent = message || '';
  },

  filterParams() {
    const user = window.Auth?.currentUser;
    const isAdmin = user && (user.role === 'ADMIN' || user.isSuperadmin);
    const value = id => document.getElementById(id)?.value || '';
    const period = value('dash-filter-period') || 'TODO';
    const week = value('dash-filter-week');
    const params = {
      type: value('dash-filter-type') || 'TODOS',
      center: isAdmin ? (value('dash-filter-center') || 'TODOS') : (user?.center || '1120'),
      inventoryId: period === 'SEMANA_ESPECIFICA' && week && week !== 'TODOS'
        ? week
        : (value('dash-filter-inventory') || 'TODOS'),
      period
    };
    if (this.selection) {
      params.inventoryId = 'TODOS';
      params.inventoryIds = JSON.stringify(this.selection);
    }
    if (period === 'PERSONALIZADO') {
      if (value('dash-filter-start-date')) params.startDate = value('dash-filter-start-date');
      if (value('dash-filter-end-date')) params.endDate = value('dash-filter-end-date');
    } else if (period === 'MES_ESPECIFICO') {
      params.month = value('dash-filter-month');
    }
    return params;
  },

  // Names of the inventories that match the filters, without reading their spreadsheets.
  async loadInventoryList() {
    const serial = this.listSerial = (this.listSerial || 0) + 1;
    const status = text => {
      const node = document.getElementById('dash-empty-status');
      if (node) node.textContent = text;
    };
    status('Cargando la lista de informes…');
    try {
      const params = { ...this.filterParams(), inventoryId: 'TODOS', listOnly: 'true' };
      delete params.inventoryIds;
      const res = await window.API.getDashboardMetrics(params);
      if (serial !== this.listSerial) return;
      const available = res.availableInventories || [];
      this.available = available;
      this.updateInventoryDropdown(available, document.getElementById('dash-filter-inventory')?.value);
      this.updateInventoryNumberDropdown(available);
      status(!available.length ? 'No hay inventarios para los filtros seleccionados.'
        : (res.discoveryIssues?.length ? 'La lista puede estar incompleta: no se pudo consultar todo el historial de cierres.' : ''));
    } catch (err) {
      if (serial !== this.listSerial) return;
      status('No se pudo cargar la lista de informes. Use el botón de actualizar.');
      window.Toast?.danger(err.message || 'No se pudo cargar la lista de informes');
    }
  },

  async loadDashboard(forceRefresh = false) {
    const requestSerial = this.requestSerial = (this.requestSerial || 0) + 1;
    const endWait = window.DeerLoader?.show('Cargando el dashboard...');
    this.isLoadingMetrics = true;
    this.setMetricsPending();
    this.showEmptyState(false);
    this.metricsLoadFailed = false;

    try {
      const params = this.filterParams();
      const center = params.center;
      if (forceRefresh) {
        params.refresh = 'true';
      }

      const auditParams = {
        center,
        limit: 100
      };
      if (params.inventoryId && params.inventoryId !== 'TODOS') {
        auditParams.inventoryId = params.inventoryId;
      }

      const [metricsRes, auditRes] = await Promise.all([
        window.API.getDashboardMetrics(params),
        window.API.getAuditLogs(auditParams).catch(() => ({logs:[]}))
      ]);

      if (requestSerial !== this.requestSerial) return;
      this.currentData = metricsRes;
      this.currentData.auditLogs = auditRes.logs || [];
      if (metricsRes.earliestInventoryDate) {
        this.initPeriodSelectors(metricsRes.earliestInventoryDate);
      }

      // Update Inventory dropdown options dynamically
      this.available = metricsRes.availableInventories || [];
      this.updateInventoryDropdown(metricsRes.availableInventories || [], metricsRes.filters?.inventoryId);
      this.updateInventoryNumberDropdown(metricsRes.availableInventories || []);

      // Update Context Banner
      this.renderContextBanner(metricsRes.selectedInventory, metricsRes.filters);
      this.renderSourceValidation(this.currentData);
      if (metricsRes.metricsValid === false) {
        this.showEmptyState(true, 'No hay datos verificados para esta selección. Elija otro informe o use Recalcular Métricas.');
      }
      if (metricsRes.metricsValid !== false) {
        this.renderWeeklyGroups(metricsRes);
        this.renderDuration(metricsRes);
        this.renderKPIs(metricsRes.summary, metricsRes.workerStats || []);
        this.renderCharts(metricsRes);
        this.renderWorkersRanking(metricsRes.workerStats || []);
        this.renderMultiLocations(metricsRes.multiLocationSkus || []);
        this.renderDiscrepancies(metricsRes.discrepanciesList || [], this.currentDiscFilter);
        this.renderAuditLogs(auditRes.logs || []);
      }
    } catch (err) {
      if (requestSerial === this.requestSerial) {
        this.metricsLoadFailed = true;
        this.renderSourceValidation({metricsValid:false, metricsComplete:false, sourceDiagnostics:[{status:'unavailable', issues:[err.message || 'Error cargando datos del Dashboard']} ]});
        this.showEmptyState(true, err.message || 'Error cargando datos del Dashboard');
        window.Toast?.danger(err.message || 'Error cargando datos del Dashboard');
      }
    } finally {
      endWait?.();
      if (requestSerial === this.requestSerial) this.isLoadingMetrics = false;
    }
  },

  setSelection(ids) {
    this.selection = ids?.length ? ids : null;
    const label = document.getElementById('dash-pick-label');
    if (label) label.textContent = this.selection ? `Elegidos: ${this.selection.length}` : 'Elegir inventarios';
  },

  isClosedOption(inv) {
    return !!inv && (!!inv.isHistory || String(inv.status || '').toUpperCase() === 'REVISADO');
  },

  // Suspects only: the same count may legitimately repeat, so the user decides what to leave out.
  duplicateNotes(list = []) {
    const notes = new Map();
    const flag = (keyOf, text) => {
      const groups = new Map();
      list.filter(inv => this.isClosedOption(inv)).forEach(inv => {
        const key = keyOf(inv);
        if (key) groups.set(key, [...(groups.get(key) || []), inv]);
      });
      groups.forEach(group => {
        if (group.length < 2) return;
        group.forEach(inv => notes.set(inv.id, [...(notes.get(inv.id) || []),
          `${text} que ${group.filter(other => other !== inv).map(other => other.id).join(', ')}`]));
      });
    };
    flag(inv => inv.groupId && JSON.stringify([inv.center, inv.type, inv.groupId]), 'misma numeración');
    flag(inv => inv.membershipHash && JSON.stringify([inv.center, inv.type, inv.membershipHash]), 'mismos códigos y ubicaciones');
    return notes;
  },

  openPicker() {
    const list = document.getElementById('dash-pick-list');
    if (!list) return;
    if (!this.available.length) return window.Toast?.warning('Todavía no hay una lista de inventarios para estos filtros.');
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
    const date = value => Number.isFinite(Date.parse(value))
      ? new Date(value).toLocaleDateString('es-BO', {timeZone: 'America/La_Paz', day: '2-digit', month: '2-digit', year: 'numeric'}) : 'sin fecha';
    const notes = this.duplicateNotes(this.available);
    const checked = inv => this.selection ? this.selection.includes(inv.id) : this.isClosedOption(inv);
    // Same center and number side by side, so copies are easy to compare.
    const sorted = [...this.available].sort((a, b) => String(a.center).localeCompare(String(b.center)) ||
      String(a.type).localeCompare(String(b.type)) || Number(a.groupId || 0) - Number(b.groupId || 0) ||
      (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
    list.innerHTML = sorted.map(inv => {
      const details = [inv.center, window.InventoryTypeLabel?.title?.(inv.type) || inv.type,
        this.isClosedOption(inv) ? `Cerrado el ${date(inv.createdAt)}` : 'En curso',
        inv.totalItems ? `${inv.totalItems} líneas` : '', inv.closureFiles > 1 ? `${inv.closureFiles} archivos finales` : ''].filter(Boolean).join(' · ');
      const warning = (notes.get(inv.id) || []).map(note => `<small style="display:block; color:#f59e0b; overflow-wrap:anywhere;"><i class="fa-solid fa-triangle-exclamation"></i> Posible duplicado: ${esc(note)}</small>`).join('');
      return `<label style="display:flex; align-items:flex-start; gap:0.65rem; padding:0.55rem 0.25rem; border-bottom:1px solid var(--border-glass); cursor:pointer;">
        <input type="checkbox" value="${esc(inv.id)}"${checked(inv) ? ' checked' : ''} style="margin-top:0.2rem;">
        <span style="min-width:0;"><strong style="display:block; overflow-wrap:anywhere;">${esc(inv.id)}</strong><small style="display:block; color:var(--text-muted);">${esc(details)}</small>${warning}</span>
      </label>`;
    }).join('');
    this.updatePickerCount();
    window.ModalHelper?.open('modal-dash-inventory-select');
  },

  pickerInputs() {
    return [...(document.getElementById('dash-pick-list')?.querySelectorAll('input[type="checkbox"]') || [])];
  },

  checkPicker(wanted) {
    this.pickerInputs().forEach(input => { input.checked = wanted(input.value); });
    this.updatePickerCount();
  },

  updatePickerCount() {
    const inputs = this.pickerInputs();
    const label = document.getElementById('dash-pick-count');
    if (label) label.textContent = `${inputs.filter(input => input.checked).length} de ${inputs.length} marcados`;
  },

  applyPicker() {
    const ids = this.pickerInputs().filter(input => input.checked).map(input => input.value);
    if (!ids.length) return window.Toast?.warning('Marca al menos un inventario.');
    const closed = this.available.filter(inv => this.isClosedOption(inv)).map(inv => inv.id);
    // Every closed inventory and nothing else is the ordinary consolidated.
    const everything = ids.length === closed.length && closed.every(id => ids.includes(id));
    const inventory = document.getElementById('dash-filter-inventory');
    if (inventory) inventory.value = 'TODOS';
    const week = document.getElementById('dash-filter-week');
    if (week) week.value = 'TODOS';
    this.setSelection(everything ? null : ids);
    window.ModalHelper?.close('modal-dash-inventory-select');
    return this.loadDashboard();
  },

  setMetricsPending() {
    this.currentData = null;
    const panel = document.getElementById('dash-source-validation');
    if (panel) panel.textContent = 'Leyendo y validando inventarios…';
    const results = document.getElementById('dash-metrics-results');
    if (results) results.style.display = 'none';
    const groupsCard = document.getElementById('dash-weekly-groups-card');
    if (groupsCard) {
      groupsCard.style.display = 'none';
      groupsCard.replaceChildren();
    }
    const banner = document.getElementById('dash-inventory-context-banner');
    if (banner) banner.style.display = 'none';
    for (const id of ['btn-dash-print-report', 'btn-dash-banner-print-report', 'btn-export-overview-xlsx', 'btn-export-discrepancies-csv']) {
      const button = document.getElementById(id);
      if (button) button.disabled = true;
    }
  },

  getInventoryIdentifier(value) {
    const str = typeof value === 'string' ? value : (value?.id || value?.inventoryId || value?.name || '');
    const clean = String(str).replace(/\.json$/i, '').replace(/_FINAL_.*$/i, '').trim();
    const match = clean.match(/-(\d+(?:\.\d+)?)$/);
    if (match) return match[1];
    const parts = clean.split('-');
    if (parts.length > 1) {
      const last = parts[parts.length - 1].trim();
      if (last && !isNaN(Number(last))) return last;
    }
    return '';
  },

  getInventoryWeekLabel(value) {
    return /^\d+(?:\.\d+)?$/.test(String(value)) ? `Semana ${Number(value)}` : 'Sin numeración';
  },

  updateInventoryNumberDropdown(availableInventories = []) {
    const select = document.getElementById('dash-filter-week');
    if (!select) return;
    const previousValue = select.value;
    const numbers = [...new Set(availableInventories
      .filter(inv => !String(inv.id || '').startsWith('REC-'))
      .map(inv => inv.groupId || this.getInventoryIdentifier(inv.id || inv.name))
      .filter(Boolean))]
      .sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b)));
    select.replaceChildren(new Option('Todas las numeraciones', 'TODOS'));
    numbers.forEach(number => {
      const count = availableInventories.filter(inv => (inv.groupId || this.getInventoryIdentifier(inv.id || inv.name)) === number).length;
      select.appendChild(new Option(`${this.getInventoryWeekLabel(number)} (${count} inventarios)`, `GRUPO:${number}`));
    });
    select.value = [...select.options].some(option => option.value === previousValue) ? previousValue : 'TODOS';
  },

  updateInventoryDropdown(availableInventories = [], selectedId = 'TODOS') {
    const select = document.getElementById('dash-filter-inventory');
    if (!select) return;

    const cleanList = availableInventories.filter(inv => !String(inv.id || '').startsWith('REC-'));
    const period = document.getElementById('dash-filter-period')?.value || 'TODO';
    const targetVal = String(selectedId !== undefined && selectedId !== null && selectedId !== '' ? selectedId : (select.value || 'TODOS')).trim();
    const targetValLower = targetVal.toLowerCase();
    const monthLabels = ['ESTE_MES', 'MES_ESPECIFICO', 'MES_ANTERIOR'].includes(period)
      ? window.InventoryGrouping.monthWeekLabels(cleanList, inv => inv.groupId || this.getInventoryIdentifier(inv.id || inv.name))
      : new Map();
    const weekLabel = suffix => monthLabels.get(String(suffix)) || this.getInventoryWeekLabel(suffix);

    // Group items by suffix identifier
    const groupsMap = new Map();
    cleanList.forEach(inv => {
      const suffix = inv.groupId || this.getInventoryIdentifier(inv.id || inv.name);
      const key = suffix || 'otros';
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          groupId: key,
          suffix,
          label: suffix ? weekLabel(suffix) : 'Otros inventarios',
          items: []
        });
      }
      groupsMap.get(key).items.push(inv);
    });

    const sortedGroups = Array.from(groupsMap.values()).sort((a, b) => {
      const numA = Number(a.groupId);
      const numB = Number(b.groupId);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.groupId.localeCompare(b.groupId);
    });

    select.replaceChildren();

    // Consolidado General
    const consolidadoLabel = period === 'SEMANA_ESPECIFICA'
      ? `📊 Consolidado por numeración (${cleanList.length} inventarios)`
      : `Consolidado (${cleanList.length} inventarios)`;
    select.appendChild(new Option(consolidadoLabel, 'TODOS'));

    const hasGroups = sortedGroups.some(g => g.suffix);

    if (hasGroups) {
      sortedGroups.forEach(group => {
        const optgroup = document.createElement('optgroup');
        optgroup.label = `📁 ${group.label} · ${group.items.length} centros`;

        if (group.suffix) {
          const groupOption = new Option(
            `📊 Consolidado ${weekLabel(group.suffix)} (${group.items.length} inventarios)`,
            `GRUPO:${group.suffix}`
          );
          groupOption.style.fontWeight = 'bold';
          optgroup.appendChild(groupOption);
        }

        group.items.forEach(inv => {
          const state = ['valid', 'not_requested'].includes(inv.sourceValidation?.status) ? '' : ' ⚠ Revisar fuente';
          optgroup.appendChild(new Option(`${inv.id || inv.name}${state}`, inv.id));
        });

        select.appendChild(optgroup);
      });
    } else {
      cleanList.forEach(inv => {
        const state = ['valid', 'not_requested'].includes(inv.sourceValidation?.status) ? '' : ' ⚠ Revisar fuente';
        select.appendChild(new Option(`${inv.id || inv.name}${state}`, inv.id));
      });
    }

    if (targetVal.startsWith('GRUPO:')) {
      const groupExists = sortedGroups.some(g => `GRUPO:${g.suffix}` === targetVal);
      select.value = groupExists ? targetVal : 'TODOS';
    } else {
      const match = cleanList.find(inv => [inv.id, ...(inv.aliases || [])].some(id => String(id).toLowerCase().replace(/\.json$/, '') === targetValLower.replace(/\.json$/, '')));
      select.value = match ? match.id : 'TODOS';
    }
  },

  renderContextBanner(selectedInventory, filters) {
    const banner = document.getElementById('dash-inventory-context-banner');
    const titleEl = document.getElementById('dash-banner-inventory-title');
    const metaEl = document.getElementById('dash-banner-inventory-meta');
    if (!banner) return;

    if (selectedInventory) {
      banner.style.display = 'flex';
      const badge = document.getElementById('dash-banner-badge');
      if (badge) badge.textContent = selectedInventory.isGroup ? 'Consolidado' : 'Inventario Individual';
      if (selectedInventory.isGroup && String(selectedInventory.id).startsWith('SELECCION:')) {
        if (titleEl) titleEl.textContent = `Selección de ${selectedInventory.inventoryCount} inventarios`;
        if (metaEl) {
          metaEl.style.display = 'block';
          metaEl.textContent = `Solo los inventarios marcados | Total Ítems: ${selectedInventory.totalItems || 0}`;
        }
      } else if (selectedInventory.isGroup) {
        if (titleEl) {
          const weekLabel = this.getInventoryWeekLabel(selectedInventory.groupId);
          titleEl.innerHTML = `<i class="fa-solid fa-layer-group" style="color: #38bdf8;"></i> Consolidado ${weekLabel} (${selectedInventory.inventoryCount} inventarios)`;
        }
        if (metaEl) {
          metaEl.style.display = 'block';
          metaEl.textContent = `Alcance: ${selectedInventory.inventoryCount} inventarios | Total Ítems: ${selectedInventory.totalItems || 0} | Agrupado por numeración de inventario`;
        }
      } else {
        const dateStr = selectedInventory.createdAt ? new Date(selectedInventory.createdAt).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        if (titleEl) {
          titleEl.textContent = `[${selectedInventory.center}] ${selectedInventory.name || selectedInventory.id}`;
        }
        if (metaEl) {
          metaEl.style.display = 'block';
          const isFinalSource = !!selectedInventory.isHistory || selectedInventory.status === 'REVISADO';
          const sourceText = isFinalSource
            ? `Fuente de datos: archivo final ${selectedInventory.name || selectedInventory.id}`
            : 'Fuente de datos: inventario en curso (datos de la app, aún sin archivo final)';
          metaEl.textContent = `Tipo: ${window.InventoryTypeLabel?.label(selectedInventory.type) ?? selectedInventory.type} | Creado: ${dateStr} | Total Ítems: ${selectedInventory.totalItems || 0} | Estado: ${selectedInventory.status || 'En Proceso'} | ${sourceText}`;
          // Only administrators receive the link from the server.
          const sheetUrl = selectedInventory.spreadsheetUrl || selectedInventory.previousSpreadsheetUrl;
          if (/^https:\/\/docs\.google\.com\/spreadsheets\//.test(sheetUrl || '')) {
            const link = document.createElement('a');
            link.href = sheetUrl;
            link.target = '_blank'; link.rel = 'noopener'; link.textContent = selectedInventory.spreadsheetUrl ? ' · Abrir archivo final' : ' · Abrir cierre anterior';
            metaEl.appendChild(link);
          }
        }
      }
    } else {
      banner.style.display = 'none';
    }
  },

  renderWeeklyGroups(data) {
    const card = document.getElementById('dash-weekly-groups-card');
    if (!card) return;

    const period = document.getElementById('dash-filter-period')?.value || 'TODO';
    const currentInvSelect = document.getElementById('dash-filter-inventory');
    const selectedInvVal = currentInvSelect ? currentInvSelect.value : 'TODOS';

    // Only display when period is SEMANA_ESPECIFICA and groups exist
    const isWeekly = period === 'SEMANA_ESPECIFICA';
    const groups = data?.inventoryGroups || [];

    if (!isWeekly || groups.length === 0) {
      card.style.display = 'none';
      card.replaceChildren();
      return;
    }

    card.style.display = 'block';
    card.replaceChildren();

    // Horizontal ribbon: forward scrolling moves later weeks from right to left.
    const grid = document.createElement('div');
    grid.className = 'weekly-groups__ribbon';
    grid.setAttribute('role', 'region');
    grid.setAttribute('aria-label', 'Consolidados semanales');

    const accents = ['#1f9a8f', '#2f86c4', '#6b4f9e', '#7a6cf0', '#e5352f', '#b94277'];
    groups.forEach((g, index) => {
      const isCurrentGroupActive = selectedInvVal === `GRUPO:${g.groupId}`;
      const weekLabel = this.getInventoryWeekLabel(g.groupId);
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `weekly-groups__tile${isCurrentGroupActive ? ' is-active' : ''}`;
      tile.setAttribute('aria-pressed', String(isCurrentGroupActive));
      tile.setAttribute('aria-label', `Ver consolidado ${weekLabel}, ${g.inventoryCount} inventarios`);
      tile.style.setProperty('--week-accent', accents[index % accents.length]);
      tile.innerHTML = `
        <span class="weekly-groups__tile-content">
          <span class="weekly-groups__tile-icon"><i class="fa-solid fa-calendar-week"></i></span>
          <span class="weekly-groups__tile-name">${weekLabel}</span>
          <span class="weekly-groups__tile-count">${g.inventoryCount} inventarios</span>
        </span>
        <span class="weekly-groups__tile-check" aria-hidden="true"><i class="fa-solid fa-check"></i></span>
      `;
      tile.onclick = () => {
        if (currentInvSelect) currentInvSelect.value = 'TODOS';
        this.setSelection(null);
        const numberSelect = document.getElementById('dash-filter-week');
        if (numberSelect) numberSelect.value = `GRUPO:${g.groupId}`;
        this.loadDashboard();
      };
      grid.appendChild(tile);
    });

    grid.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const tiles = [...grid.querySelectorAll('.weekly-groups__tile')];
      const currentIndex = tiles.indexOf(document.activeElement);
      if (currentIndex < 0) return;
      const nextIndex = event.key === 'ArrowRight'
        ? Math.min(currentIndex + 1, tiles.length - 1)
        : Math.max(currentIndex - 1, 0);
      if (nextIndex === currentIndex) return;
      event.preventDefault();
      tiles[nextIndex].focus();
      tiles[nextIndex].scrollIntoView({inline: 'center', block: 'nearest', behavior: 'smooth'});
    });
    grid.addEventListener('wheel', event => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      grid.scrollLeft += event.deltaY;
      event.preventDefault();
    }, {passive: false});

    card.appendChild(grid);
  },

  // Same rows and labels as the PDF report; the server words them.
  renderDuration(data) {
    const card = document.getElementById('dash-duration-card');
    if (!card) return;
    const rows = (data?.reportData?.centers || []).flatMap(center => center.durations || []);
    card.style.display = rows.length ? '' : 'none';
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
    card.innerHTML = `
      <h3 style="margin: 0 0 0.25rem; font-size: 1rem;"><i class="fa-solid fa-stopwatch"></i> Tiempo para terminar el inventario</h3>
      <p style="margin: 0 0 0.6rem; font-size: 0.8rem; color: var(--text-muted);">Tiempo desde el primer registro hasta el último ingresado: conteo, reconteo o justificación. Los días son de calendario, en hora de Bolivia.</p>
      <div class="table-responsive" style="max-height: 280px; overflow-y: auto;">
        <table class="data-table">
          <thead><tr><th>Centro</th><th>Inventario</th><th>Primer registro</th><th>Último registro</th><th>Tiempo</th><th>Días</th></tr></thead>
          <tbody>${rows.map(row => `<tr><td>${esc(row.centerName || row.center)}</td><td>${esc(row.inventoryName)}${row.forcedLabel ? `<br><small><i class="fa-solid fa-flag"></i> ${esc(row.forcedLabel)}</small>` : ''}</td><td>${esc(row.startLabel)}</td><td>${esc(row.endLabel)}${row.lastEntry ? ` · ${esc(row.lastEntry)}` : ''}</td><td><strong>${esc(row.timeLabel)}</strong></td><td>${esc(row.dayLabel)}</td></tr>`).join('')}</tbody>
        </table>
      </div>`;
  },

  renderSourceValidation(data) {
    const panel = document.getElementById('dash-source-validation');
    const results = document.getElementById('dash-metrics-results');
    if (results) results.style.display = data.metricsValid === false ? 'none' : '';
    for (const id of ['btn-dash-print-report', 'btn-dash-banner-print-report', 'btn-export-overview-xlsx', 'btn-export-discrepancies-csv']) {
      const button = document.getElementById(id);
      if (button) button.disabled = data.metricsComplete === false;
    }
    if (!panel) return;
    panel.replaceChildren();
    const sources = data.sourceDiagnostics || [];
    const inventories = sources.filter(source => source.kind !== 'discovery');
    const valid = inventories.filter(source => source.status === 'valid').length;
    const pending = inventories.length - valid;
    const discovery = sources.filter(source => source.kind === 'discovery').length;
    const label = document.createElement('strong');
    label.className = 'dashboard-sources__summary';
    label.textContent = sources.length ? ((data.metricsValid === false ? 'Sin métricas verificadas' : (pending || discovery ? 'Consolidado parcial' : 'Fuentes verificadas')) +
      ' · ' + valid + (valid === 1 ? ' inventario disponible' : ' inventarios disponibles') + (pending ? ' · ' + pending + ' por revisar' : '') +
      (discovery ? ' · ' + discovery + (discovery === 1 ? ' consulta pendiente' : ' consultas pendientes') : '')) : 'No hay inventarios para los filtros seleccionados.';
    panel.appendChild(label);
    const cachedSources = sources.filter(source => source.cached);
    if (cachedSources.length) {
      const notice = document.createElement('div');
      notice.textContent = 'Se muestran cierres previamente verificados (caché máxima: 5 minutos).' +
        (cachedSources.some(source => source.refreshing) ? ' Actualización en segundo plano en curso.' : '') +
        ' Use Recalcular Métricas para exigir una lectura directa.';
      panel.appendChild(notice);
    }
    const inProgress = data.excludedInProgress || [];
    if (inProgress.length) {
      const notice = document.createElement('div');
      notice.textContent = 'No incluidos (en curso, sin archivo final): ' +
        inProgress.map(inv => '[' + inv.center + '] ' + (inv.name || inv.id) + ' · ' + inv.status + ' · ' + inv.totalItems + ' ítems').join('; ') +
        '. Selecciónelo en el filtro de inventario para ver su avance.';
      panel.appendChild(notice);
    }
    if (!sources.length) return;
    const details = document.createElement('details');
    details.open = false;
    const summary = document.createElement('summary');
    summary.textContent = 'Ver detalle de fuentes (' + sources.length + ')';
    details.appendChild(summary);
    const list = document.createElement('div');
    list.className = 'dashboard-sources__list';
    sources.forEach(source => {
      const entry = document.createElement('div');
      entry.className = 'dashboard-sources__entry';
      const line = document.createElement('div');
      line.textContent = '[' + (source.center || 'GLOBAL') + '] ' + (source.name || source.id || 'Lectura de métricas') + ' · ' +
        (source.status === 'valid' ? ((source.sheetName || 'Inventario activo') + ': ' + source.actualRows + ' filas / ' + source.actualSkus + ' SKU únicos') : (source.issues || []).join('; '));
      entry.appendChild(line);
      if (source.cached && source.verifiedAt) {
        const freshness = document.createElement('div');
        freshness.textContent = 'Última verificación: ' + new Date(source.verifiedAt).toLocaleString() +
          (source.refreshing ? ' · Actualizando en segundo plano' : ' · Lectura verificada en caché');
        entry.appendChild(freshness);
      }
      if (/^https:\/\/(docs|drive)\.google\.com\//.test(source.spreadsheetUrl || '')) {
        const link = document.createElement('a');
        link.href = source.spreadsheetUrl; link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'Abrir archivo fuente';
        entry.appendChild(link);
      }
      (source.warnings || []).forEach(warning => { const row = document.createElement('div'); row.textContent = warning; entry.appendChild(row); });
      list.appendChild(entry);
    });
    details.appendChild(list);
    panel.appendChild(details);
  },

  renderKPIs(summary, workerStats = []) {
    if (!summary) return;

    const totalAudited = summary.totalItemsAudited || 0;
    const eriVal = totalAudited > 0 ? (summary.eriPercent !== undefined && summary.eriPercent !== null ? Number(summary.eriPercent) : 0) : 0;
    const eruSkus = summary.totalSkusEvaluatedForEru ?? summary.totalLocationsEvaluated ?? 0;
    const eruExactSkus = summary.exactSkusForEru ?? summary.exactMatchingLocations ?? 0;
    const eruVal = eruSkus > 0 ? (summary.eruPercent !== undefined && summary.eruPercent !== null ? Number(summary.eruPercent) : 0) : 0;
    const fmtMoney = (val) => window.AppConfig ? window.AppConfig.formatCurrency(val) : `Bs. ${Number(val || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    // Resumen General Complementario (Total SKUs, ERU, Contadores)
    const elDashTotalSkus = document.getElementById('stat-dash-total-skus');
    if (elDashTotalSkus) {
      const skusTotal = summary.totalSkusAudited !== undefined ? summary.totalSkusAudited : totalAudited;
      elDashTotalSkus.textContent = Number(skusTotal || 0).toLocaleString();
    }
    const elDashTotalItems = document.getElementById('stat-dash-total-items');
    if (elDashTotalItems) {
      const itemsCount = summary.totalItemsAudited !== undefined ? summary.totalItemsAudited : totalAudited;
      const physicalUnits = Number(summary.totalAuditedPhysicalUnitsFinal ?? summary.totalAuditedSystemUnits ?? totalAudited);
      elDashTotalItems.textContent = `${physicalUnits.toLocaleString()} ítems físicos al cierre · ${itemsCount.toLocaleString()} líneas auditadas`;
    }
    const elDashPlanBadge = document.getElementById('stat-dash-plan-badge');
    if (elDashPlanBadge) {
      elDashPlanBadge.textContent = summary.totalSkusPlanned ? `${summary.totalSkusPlanned} planificados` : 'Alcance Total';
    }

    // Exactitud Ubicación (ERU)
    const elEru = document.getElementById('stat-eru');
    if (elEru) elEru.textContent = `${eruVal.toFixed(1)}%`;
    const elEruDetail = document.getElementById('stat-eru-detail');
    if (elEruDetail) {
      elEruDetail.textContent = `${eruExactSkus} de ${eruSkus} códigos por almacén con una ubicación válida de 10 caracteres`;
    }
    const elEruBadge = document.getElementById('stat-eru-multiloc-badge');
    if (elEruBadge) {
      const multiCount = summary.multiLocation?.totalMultiLocSkus || summary.multiLocationCount || 0;
      elEruBadge.textContent = multiCount > 0 ? `${multiCount} multi-racks` : 'Ubic. Estándar';
    }

    // Exactitud de Contadores
    const elWorkerAcc = document.getElementById('stat-worker-accuracy');
    const elWorkerEdits = document.getElementById('stat-worker-edits-total');
    const elWorkerRating = document.getElementById('stat-worker-rating-badge');
    if (workerStats.length > 0) {
      const avgEff = workerStats.reduce((acc, w) => acc + (w.effectiveAccuracy !== undefined && w.effectiveAccuracy !== null ? Number(w.effectiveAccuracy) : 0), 0) / workerStats.length;
      const totalEdits = workerStats.reduce((acc, w) => acc + (w.reEditCount || 0), 0);

      if (elWorkerAcc) elWorkerAcc.textContent = `${avgEff.toFixed(1)}%`;
      if (elWorkerEdits) {
        elWorkerEdits.textContent = `${totalEdits} ${totalEdits === 1 ? 're-edición' : 're-ediciones'}`;
      }
      if (elWorkerRating) {
        if (avgEff >= 95) {
          elWorkerRating.className = 'badge badge-success';
          elWorkerRating.textContent = 'Excelente';
        } else if (avgEff >= 88) {
          elWorkerRating.className = 'badge badge-info';
          elWorkerRating.textContent = 'Bueno';
        } else if (avgEff >= 75) {
          elWorkerRating.className = 'badge badge-warning';
          elWorkerRating.textContent = 'Regular';
        } else {
          elWorkerRating.className = 'badge badge-danger';
          elWorkerRating.textContent = 'Requiere Revisión';
        }
      }
    } else {
      if (elWorkerAcc) elWorkerAcc.textContent = '0.0%';
      if (elWorkerEdits) elWorkerEdits.textContent = '0 re-ediciones';
      if (elWorkerRating) {
        elWorkerRating.className = 'badge badge-reedit zero';
        elWorkerRating.textContent = 'Sin Conteos';
      }
    }

    // =========================================================================
    // MATRIZ DE LOS 3 ERIs (CANTIDAD DE ÍTEMS [PRINCIPAL], SKU, MONETARIO)
    // =========================================================================
    const eriItemInicial = Number(summary.eriItemInicial !== undefined ? summary.eriItemInicial : (summary.itemsCuadrados1erPercent !== undefined ? summary.itemsCuadrados1erPercent : 0));
    const eriItemFinal = Number(summary.eriItemFinal !== undefined ? summary.eriItemFinal : (summary.itemsCuadradosFinalPercent !== undefined ? summary.itemsCuadradosFinalPercent : (summary.eriPercent || 0)));
    const totalAuditedUnits = summary.eriItems?.unitsTotal ?? summary.totalAuditedSystemUnits ?? summary.totalItemsAuditedUnits ?? totalAudited;
    const unitsExact1er = summary.eriItems?.unitsExactInicial ?? summary.itemsCuadrados1erUnits ?? 0;
    const unitsExactFinal = summary.eriItems?.unitsExactFinal ?? summary.itemsCuadradosFinalUnits ?? 0;
    const exactItems1er = summary.itemsCuadrados1erConteo !== undefined ? summary.itemsCuadrados1erConteo : 0;
    const exactItemsFinal = summary.itemsCuadradosFinal !== undefined ? summary.itemsCuadradosFinal : 0;

    const eriSkuInicial = Number(summary.eriSkuInicial !== undefined ? summary.eriSkuInicial : (summary.eriSku?.inicial !== undefined ? summary.eriSku.inicial : (summary.totalSkusExactFirstCount && summary.totalSkusAudited ? ((summary.totalSkusExactFirstCount / summary.totalSkusAudited) * 100) : 0)));
    const eriSkuFinal = Number(summary.eriSkuFinal !== undefined ? summary.eriSkuFinal : (summary.eriSku?.final !== undefined ? summary.eriSku.final : (summary.totalSkusExactFinal && summary.totalSkusAudited ? ((summary.totalSkusExactFinal / summary.totalSkusAudited) * 100) : 0)));
    const exactSkus1er = summary.totalSkusExactFirstCount || 0;
    const exactSkusFinal = summary.totalSkusExactFinal || 0;
    const totalSkus = summary.totalSkusAudited || 0;

    const eriMonetarioInicial = Number(summary.eriMonetarioInicial !== undefined ? summary.eriMonetarioInicial : (summary.eriMonetario?.inicial !== undefined ? summary.eriMonetario.inicial : 100.0));
    const eriMonetarioFinal = Number(summary.eriMonetarioFinal !== undefined ? summary.eriMonetarioFinal : (summary.eriMonetario?.final !== undefined ? summary.eriMonetario.final : 100.0));
    const totalSystemValue = summary.totalAuditedSystemValue || summary.eriMonetario?.totalSystemValue || 0;

    // 1. ERI Principal: Cantidad de Ítems
    const elEriItemsFinal = document.getElementById('stat-eri-items-final');
    if (elEriItemsFinal) elEriItemsFinal.textContent = `${eriItemFinal.toFixed(1)}%`;
    const elEriItemsIni = document.getElementById('stat-eri-items-inicial');
    if (elEriItemsIni) elEriItemsIni.textContent = `${eriItemInicial.toFixed(1)}%`;
    const elEriItemsDiff = document.getElementById('stat-eri-items-diff');
    if (elEriItemsDiff) {
      const diff = eriItemFinal - eriItemInicial;
      const sign = diff >= 0 ? '+' : '';
      elEriItemsDiff.textContent = `${sign}${diff.toFixed(1)}%`;
      elEriItemsDiff.className = diff >= 0 ? 'badge badge-success' : 'badge badge-danger';
    }
    const elEriItemsDetail = document.getElementById('stat-eri-items-detail');
    if (elEriItemsDetail) {
      const physicalUnits = Number(summary.totalAuditedPhysicalUnitsFinal ?? summary.totalAuditedSystemUnits ?? totalAudited);
      elEriItemsDetail.textContent = `${unitsExactFinal} de ${totalAuditedUnits} unidades del sistema · conteo físico final: ${physicalUnits.toLocaleString()} (${exactItemsFinal} registros exactos)`;
    }

    // 2. ERI de SKU
    const elEriSkuFinal = document.getElementById('stat-eri-sku-final');
    if (elEriSkuFinal) elEriSkuFinal.textContent = `${eriSkuFinal.toFixed(1)}%`;
    const elEriSkuIni = document.getElementById('stat-eri-sku-inicial');
    if (elEriSkuIni) elEriSkuIni.textContent = `${eriSkuInicial.toFixed(1)}%`;
    const elEriSkuDiff = document.getElementById('stat-eri-sku-diff');
    if (elEriSkuDiff) {
      const diff = eriSkuFinal - eriSkuInicial;
      const sign = diff >= 0 ? '+' : '';
      elEriSkuDiff.textContent = `${sign}${diff.toFixed(1)}%`;
      elEriSkuDiff.className = diff >= 0 ? 'badge badge-info' : 'badge badge-warning';
    }
    const elEriSkuDetail = document.getElementById('stat-eri-sku-detail');
    if (elEriSkuDetail) {
      elEriSkuDetail.textContent = `${exactSkusFinal} de ${totalSkus} SKUs exactos`;
    }

    // 3. ERI Monetario
    const elEriMoneyFinal = document.getElementById('stat-eri-money-final');
    if (elEriMoneyFinal) elEriMoneyFinal.textContent = `${eriMonetarioFinal.toFixed(1)}%`;
    const elEriMoneyIni = document.getElementById('stat-eri-money-inicial');
    if (elEriMoneyIni) elEriMoneyIni.textContent = `${eriMonetarioInicial.toFixed(1)}%`;
    const elEriMoneyDiff = document.getElementById('stat-eri-money-diff');
    if (elEriMoneyDiff) {
      const diff = eriMonetarioFinal - eriMonetarioInicial;
      const sign = diff >= 0 ? '+' : '';
      elEriMoneyDiff.textContent = `${sign}${diff.toFixed(1)}%`;
      elEriMoneyDiff.className = diff >= 0 ? 'badge badge-neutral' : 'badge badge-danger';
      elEriMoneyDiff.style.color = '#fbbf24';
    }
    const elEriMoneyDetail = document.getElementById('stat-eri-money-detail');
    if (elEriMoneyDetail) {
      elEriMoneyDetail.textContent = totalSystemValue > 0
        ? `Valor auditado: ${fmtMoney(totalSystemValue)} · Faltantes: ${fmtMoney(summary.faltantesFinal?.cost || 0)} · Sobrantes: ${fmtMoney(summary.sobrantesFinal?.cost || 0)}`
        : `Faltantes: ${fmtMoney(summary.faltantesFinal?.cost || 0)} · Sobrantes: ${fmtMoney(summary.sobrantesFinal?.cost || 0)}`;
    }

    // ==========================================
    // SECCIÓN 1: PRIMER CONTEO (Columna O & P)
    // ==========================================
    // 1.1 Ítems Cuadrados 1er Conteo (Col. O == 0)
    const sq1Count = summary.itemsCuadrados1erConteo !== undefined ? summary.itemsCuadrados1erConteo : (summary.totalExactItems || 0);
    const sq1Pct = summary.itemsCuadrados1erPercent !== undefined ? summary.itemsCuadrados1erPercent : (totalAuditedUnits > 0 ? ((unitsExact1er / totalAuditedUnits) * 100) : 0);
    const elSq1 = document.getElementById('stat-squared-1er');
    if (elSq1) elSq1.textContent = sq1Count.toLocaleString();
    const elSq1Detail = document.getElementById('stat-squared-1er-detail');
    if (elSq1Detail) elSq1Detail.textContent = `${unitsExact1er} de ${totalAuditedUnits} existencias (${sq1Count} SKUs)`;
    const elSq1Badge = document.getElementById('stat-squared-1er-badge');
    if (elSq1Badge) {
      const val1 = summary.itemsCuadrados1erValue || summary.exactItemsTotalValue || 0;
      elSq1Badge.textContent = val1 > 0 ? `${fmtMoney(val1)} en stock` : 'Col. O == 0';
    }

    // 1.2 Discrepancias 1er Conteo (Col. O != 0)
    const disc1Count = summary.discrepancias1erConteo !== undefined ? summary.discrepancias1erConteo : (summary.totalDiscrepancies || 0);
    const elDisc1 = document.getElementById('stat-disc-1er');
    if (elDisc1) elDisc1.textContent = disc1Count.toLocaleString();

    const sob1 = summary.sobrantes1er || summary.discrepancias?.sobrantes || { units: 0, cost: 0 };
    const fal1 = summary.faltantes1er || summary.discrepancias?.faltantes || { units: 0, cost: 0 };
    const elSob1Val = document.getElementById('stat-sobrantes-1er-val');
    if (elSob1Val) elSob1Val.textContent = `+${sob1.units || 0} uds (+${fmtMoney(sob1.cost || 0)})`;
    const elFal1Val = document.getElementById('stat-faltantes-1er-val');
    if (elFal1Val) elFal1Val.textContent = `-${fal1.units || 0} uds (-${fmtMoney(fal1.cost || 0)})`;

    // 1.3 Impacto Financiero 1er Conteo (Col. P)
    this.renderMoneyImpact(document.getElementById('stat-diff-cost-1er'), fal1.cost, sob1.cost, fmtMoney);

    // ==========================================
    // SECCIÓN 2: ESTADO FINAL (Última Diferencia completada: AM, AB, O)
    // ==========================================
    // 2.1 Ítems Cuadrados Final
    const sqFinalCount = summary.itemsCuadradosFinal !== undefined ? summary.itemsCuadradosFinal : (summary.totalExactItems || 0);
    const sqFinalPct = summary.itemsCuadradosFinalPercent !== undefined ? summary.itemsCuadradosFinalPercent : (totalAuditedUnits > 0 ? ((unitsExactFinal / totalAuditedUnits) * 100) : 0);
    const elSqFinal = document.getElementById('stat-squared-final');
    if (elSqFinal) elSqFinal.textContent = sqFinalCount.toLocaleString();
    const elSqFinalDetail = document.getElementById('stat-squared-final-detail');
    if (elSqFinalDetail) elSqFinalDetail.textContent = `${unitsExactFinal} de ${totalAuditedUnits} unidades del sistema (${sqFinalCount} SKUs)`;
    const elSqFinalBadge = document.getElementById('stat-squared-final-badge');
    if (elSqFinalBadge) {
      const subsanados = summary.subsanadosCount || 0;
      elSqFinalBadge.textContent = subsanados > 0 ? `+${subsanados} subsanados` : 'Alcanzado';
    }

    // 2.3 Discrepancias Final
    const discFinalCount = summary.discrepanciasFinal !== undefined ? summary.discrepanciasFinal : (summary.totalDiscrepancies || 0);
    const elDiscFinal = document.getElementById('stat-disc-final');
    if (elDiscFinal) elDiscFinal.textContent = discFinalCount.toLocaleString();

    const sobFinal = summary.sobrantesFinal || summary.discrepancias?.sobrantes || { units: 0, cost: 0 };
    const falFinal = summary.faltantesFinal || summary.discrepancias?.faltantes || { units: 0, cost: 0 };
    const elSobFinalVal = document.getElementById('stat-sobrantes-final-val');
    if (elSobFinalVal) elSobFinalVal.textContent = `+${sobFinal.units || 0} uds (+${fmtMoney(sobFinal.cost || 0)})`;
    const elFalFinalVal = document.getElementById('stat-faltantes-final-val');
    if (elFalFinalVal) elFalFinalVal.textContent = `-${falFinal.units || 0} uds (-${fmtMoney(falFinal.cost || 0)})`;

    // 2.4 Impacto Financiero Final
    const fin = summary.impactoFinanciero || {};
    this.renderMoneyImpact(document.getElementById('stat-diff-cost-final'), falFinal.cost, sobFinal.cost, fmtMoney);

    const elCostFinalDetail = document.getElementById('stat-diff-cost-final-detail');
    if (elCostFinalDetail) {
      const clearedShortage = Math.max(0, Number(fal1.cost || 0) - Number(falFinal.cost || 0));
      const clearedSurplus = Math.max(0, Number(sob1.cost || 0) - Number(sobFinal.cost || 0));
      elCostFinalDetail.textContent = `Aclarado: ${fmtMoney(clearedShortage)} en faltantes · ${fmtMoney(clearedSurplus)} en sobrantes`;
    }

    const elClarifiedBadge = document.getElementById('stat-clarified-badge');
    if (elClarifiedBadge) {
      const diffReduction = summary.reduccionDiscrepancias || 0;
      if (diffReduction > 0) {
        elClarifiedBadge.style.display = 'inline-block';
        elClarifiedBadge.innerHTML = `<i class="fa-solid fa-arrow-trend-down"></i> Subsanado: -${diffReduction} discrepancias`;
      } else {
        elClarifiedBadge.style.display = 'none';
      }
    }

    const elDamCost = document.getElementById('stat-damaged-cost-badge');
    if (elDamCost) {
      const damCost = fin.finalDamagedCost !== undefined ? fin.finalDamagedCost : (summary.totalDamagedCost || summary.damagedCost || 0);
      elDamCost.textContent = `Averías: ${fmtMoney(damCost)}`;
    }

    // Compatibilidad retrospectiva (si existen elementos con id anteriores en el DOM)
    const legacySq = document.getElementById('stat-squared-count');
    if (legacySq) legacySq.textContent = sqFinalCount.toLocaleString();
    const legacyDisc = document.getElementById('stat-discrepancies-count');
    if (legacyDisc) legacyDisc.textContent = discFinalCount.toLocaleString();
    this.renderMoneyImpact(document.getElementById('stat-diff-cost'), falFinal.cost, sobFinal.cost, fmtMoney);
  },

  // Shortages and surpluses are separate impacts: they are never netted.
  renderMoneyImpact(element, shortage, surplus, fmtMoney) {
    if (!element) return;
    element.textContent = '';
    element.style.fontSize = '1.05rem';
    element.style.lineHeight = '1.35';
    element.style.color = 'var(--text-main)';
    [['Faltantes', shortage], ['Sobrantes', surplus]].forEach(([label, amount]) => {
      const row = document.createElement('div');
      row.textContent = `${label}: ${fmtMoney(Number(amount) || 0)}`;
      element.appendChild(row);
    });
  },

  renderCharts(data) {
    if (typeof Chart === 'undefined') {
      console.warn('Chart.js no está disponible.');
      return;
    }

    const summary = data.summary || {};
    const abc = data.abcBreakdown || {};
    const centerStats = data.centerStats || [];
    const disc = summary.discrepancias || {};

    const sobrantesCount = disc.sobrantes?.itemsCount || 0;
    const faltantesCount = disc.faltantes?.itemsCount || 0;
    const exactCount = summary.totalExactItems || 0;
    const damagedCount = disc.danados?.itemsCount || 0;

    // 1. Donut Chart: ERI vs ERU vs Cuadrados vs Discrepancias
    const canvasDonut = document.getElementById('chart-accuracy-donut');
    if (canvasDonut) {
      if (this.chartAccuracyDonut) this.chartAccuracyDonut.destroy();
      const existing = Chart.getChart(canvasDonut);
      if (existing) existing.destroy();

      const ctxDonut = canvasDonut.getContext('2d');
      this.chartAccuracyDonut = new Chart(ctxDonut, {
        type: 'doughnut',
        data: {
          labels: ['Ítems Cuadrados', 'Sobrantes (+)', 'Faltantes (-)', 'Averías / Dañados'],
          datasets: [
            {
              data: [
                exactCount,
                sobrantesCount,
                faltantesCount,
                damagedCount
              ],
              backgroundColor: ['#10b981', '#38bdf8', '#ef4444', '#f59e0b'],
              borderColor: '#1e293b',
              borderWidth: 2,
              hoverOffset: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '68%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { color: '#94a3b8', font: { size: 11, family: 'Inter' } }
            },
            tooltip: {
              callbacks: {
                label: (context) => {
                  const val = context.raw || 0;
                  const total = (context.dataset.data || []).reduce((a, b) => a + b, 0);
                  const pct = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
                  return ` ${context.label}: ${val} (${pct}%)`;
                }
              }
            }
          }
        }
      });
    }

    // 2. Bar Chart: Discrepancies Distribution
    const canvasBar = document.getElementById('chart-discrepancies-bar');
    if (canvasBar) {
      if (this.chartDiscrepanciesBar) this.chartDiscrepanciesBar.destroy();
      const existing = Chart.getChart(canvasBar);
      if (existing) existing.destroy();

      const ctxBar = canvasBar.getContext('2d');
      this.chartDiscrepanciesBar = new Chart(ctxBar, {
        type: 'bar',
        data: {
          labels: ['Cuadrados (Exactos)', 'Sobrantes (+)', 'Faltantes (-)', 'Averías'],
          datasets: [
            {
              label: 'Cantidad de Ítems',
              data: [exactCount, sobrantesCount, faltantesCount, summary.totalDamagedItems || 0],
              backgroundColor: ['#10b981', '#38bdf8', '#ef4444', '#f59e0b'],
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              grid: { color: 'rgba(255,255,255,0.05)' },
              ticks: { color: '#94a3b8' }
            },
            x: {
              grid: { display: false },
              ticks: { color: '#94a3b8' }
            }
          },
          plugins: {
            legend: { display: false }
          }
        }
      });
    }

    // 3. ABC Financial Impact Chart
    const canvasAbc = document.getElementById('chart-abc');
    if (canvasAbc) {
      if (this.chartAbc) this.chartAbc.destroy();
      const existing = Chart.getChart(canvasAbc);
      if (existing) existing.destroy();

      const ctxAbc = canvasAbc.getContext('2d');
      this.chartAbc = new Chart(ctxAbc, {
        type: 'bar',
        data: {
          labels: ['Categoría A', 'Categoría B', 'Categoría C'],
          datasets: [
            {
              label: 'Costo Sobrante (+$)',
              data: [
                abc.A?.surplusCost || 0,
                abc.B?.surplusCost || 0,
                abc.C?.surplusCost || 0
              ],
              backgroundColor: '#38bdf8',
              borderRadius: 6
            },
            {
              label: 'Costo Faltante (-$)',
              data: [
                abc.A?.deficitCost || 0,
                abc.B?.deficitCost || 0,
                abc.C?.deficitCost || 0
              ],
              backgroundColor: '#ef4444',
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              grid: { color: 'rgba(255,255,255,0.05)' },
              ticks: {
                color: '#94a3b8',
                callback: (v) => `$${v}`
              }
            },
            x: {
              grid: { display: false },
              ticks: { color: '#94a3b8' }
            }
          },
          plugins: {
            legend: {
              position: 'top',
              labels: { color: '#94a3b8', font: { size: 11 } }
            }
          }
        }
      });
    }

    // 4. Centers Performance Chart (ERI vs ERU)
    const canvasCenters = document.getElementById('chart-centers');
    if (canvasCenters) {
      if (this.chartCenters) this.chartCenters.destroy();
      const existing = Chart.getChart(canvasCenters);
      if (existing) existing.destroy();

      const labels = centerStats.map(c => c.centerName || c.center);
      const eriData = centerStats.map(c => parseFloat(c.eri !== undefined ? c.eri : (c.accuracy || 0)));
      const eruData = centerStats.map(c => parseFloat(c.eru !== undefined ? c.eru : 0));

      const ctxCenters = canvasCenters.getContext('2d');
      this.chartCenters = new Chart(ctxCenters, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'ERI % (Registro)',
              data: eriData,
              backgroundColor: '#10b981',
              borderRadius: 6
            },
            {
              label: 'ERU % (Ubicación)',
              data: eruData,
              backgroundColor: '#38bdf8',
              borderRadius: 6
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              max: 100,
              grid: { color: 'rgba(255,255,255,0.05)' },
              ticks: { color: '#94a3b8', callback: (v) => `${v}%` }
            },
            x: {
              grid: { display: false },
              ticks: { color: '#94a3b8', font: { size: 10 } }
            }
          },
          plugins: {
            legend: {
              position: 'top',
              labels: { color: '#94a3b8', font: { size: 11 } }
            }
          }
        }
      });
    }

    // 5. Line Chart: tendencia por inventarios cerrados o consolidado por centro
    this.renderEriTrend(data);
  },

  // Escala de cumplimiento NIBOL Multimarcas.
  evaluateCorporateTier(val) {
    const num = Number(val);
    if (num >= 100) {
      return { tier: 'PERFECTO', label: 'Perfecto cumplimiento (100%)', icon: '★', color: '#06b6d4', text: 'Perfecto cumplimiento (100%)', badgeBg: 'rgba(6, 182, 212, 0.2)', badgeColor: '#22d3ee', badgeBorder: 'rgba(6, 182, 212, 0.4)' };
    }
    if (num >= 98) {
      return { tier: 'CUMPLIMIENTO', label: 'Cumplimiento (≥98%)', icon: '✓', color: '#10b981', text: 'Cumplimiento (≥98%)', badgeBg: 'rgba(16, 185, 129, 0.2)', badgeColor: '#10b981', badgeBorder: 'rgba(16, 185, 129, 0.4)' };
    }
    if (num >= 95) {
      return { tier: 'MINIMO', label: 'Mínimo de cumplimiento (95% a <98%)', icon: '▲', color: '#f59e0b', text: 'Mínimo de cumplimiento (95% a <98%)', badgeBg: 'rgba(245, 158, 11, 0.2)', badgeColor: '#fbbf24', badgeBorder: 'rgba(245, 158, 11, 0.4)' };
    }
    return { tier: 'NO_CUMPLE', label: 'No cumple (<95%)', icon: '✖', color: '#ef4444', text: 'No cumple (<95%)', badgeBg: 'rgba(239, 68, 68, 0.2)', badgeColor: '#f87171', badgeBorder: 'rgba(239, 68, 68, 0.4)' };
  },

  // The consolidated mode needs more than one center. It opens by itself then, until the user picks the other one.
  getTrendMode(data) {
    const available = (data?.reportData?.centers || []).length > 1 && typeof window.ManagementReport?.centerResults === 'function';
    return { available, mode: available && this.trendMode !== 'history' ? 'centers' : 'history' };
  },

  // Redraws from the data already on screen: switching modes never asks the server again.
  setTrendMode(mode) {
    this.trendMode = mode;
    if (this.currentData && window.Chart) this.renderEriTrend(this.currentData);
  },

  renderTrendHeader({ available, mode }) {
    const centers = mode === 'centers';
    const setText = (id, text) => { const element = document.getElementById(id); if (element) element.textContent = text; };
    setText('text-eri-trend-title', centers ? 'Consolidado de Cumplimiento por Centro' : 'Tendencia Histórica del ERI de Cantidad de Ítems • Últimos 5 Inventarios Cerrados');
    setText('text-eri-trend-subtitle', centers
      ? 'Resultado final de cada centro con los inventarios del filtro actual: el menor entre unidades, códigos y valor, frente a la escala corporativa NIBOL.'
      : 'Evolución de la exactitud en existencias físicas a lo largo de los últimos 5 inventarios cerrados y seguimiento frente a la escala corporativa NIBOL.');
    setText('text-eri-trend-note', centers
      ? 'Mismo resultado por centro que el informe consolidado.'
      : 'Gráfico de líneas que visualiza la mejora o retroceso en la exactitud física respecto a ciclos anteriores.');
    for (const [id, key] of [['btn-trend-mode-history', 'history'], ['btn-trend-mode-centers', 'centers']]) {
      const button = document.getElementById(id);
      if (!button) continue;
      button.className = `btn btn-sm ${mode === key ? 'btn-primary' : 'btn-secondary'}`;
      button.setAttribute('aria-pressed', String(mode === key));
      if (key === 'centers') {
        button.disabled = !available;
        button.title = available ? 'Resultado de cumplimiento de todos los centros' : 'Disponible cuando el filtro incluye más de un centro';
      }
    }
  },

  renderCentersTrend(canvas, data) {
    const rows = window.ManagementReport.centerResults(data.reportData);
    const pending = (data.reportData.pendingCenters || []).length;
    // A forced close or a center without data is not colored as a level it was not judged on.
    const colors = rows.map(row => row.level.key === 'forced' || row.value === null ? '#94a3b8' : this.evaluateCorporateTier(row.value).color);
    // Truncated so a result below a threshold never prints as if it had reached it.
    const format = (value, decimals) => value === null ? 'No disponible' : `${(Math.floor(value * 10 ** decimals) / 10 ** decimals).toFixed(decimals)}%`;
    const values = rows.map(row => row.value);
    const known = values.filter(value => value !== null);
    const low = known.length ? Math.min(...known) : 90;

    const valueLabels = {
      id: 'centerResultLabels',
      afterDatasetsDraw(chart) {
        const ctx = chart.ctx;
        ctx.save();
        ctx.font = '700 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        chart.getDatasetMeta(0).data.forEach((point, index) => {
          if (values[index] === null) return;
          const label = format(values[index], values[index] >= 100 ? 0 : 1);
          // Outlined so a label stays readable on top of the reference lines.
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.strokeText(label, point.x, point.y - 12);
          ctx.fillStyle = colors[index];
          ctx.fillText(label, point.x, point.y - 12);
        });
        ctx.restore();
      }
    };
    const reference = (label, value, color) => ({ label, data: rows.map(() => value), borderColor: color, borderWidth: 2, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0, fill: false, tension: 0 });
    const font = { size: 11, family: 'Inter', weight: '600' };

    this.chartEriTrend = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: rows.map(row => row.code),
        datasets: [
          { label: 'Resultado por centro (%)', data: values, borderColor: '#a78bfa', backgroundColor: 'rgba(167, 139, 250, 0.14)', fill: true, tension: 0, borderWidth: 3,
            pointBackgroundColor: colors, pointBorderColor: '#ffffff', pointBorderWidth: 2, pointRadius: 6, pointHoverRadius: 9,
            pointHoverBackgroundColor: colors, pointHoverBorderColor: '#ffffff' },
          reference('Cumplimiento (98%)', 98, '#10b981'),
          reference('Mínimo de cumplimiento (95%)', 95, '#3b82f6')
        ]
      },
      plugins: [valueLabels],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { right: 18 } },
        scales: {
          y: {
            min: Math.max(0, Math.min(90, Math.floor((low - 3) / 5) * 5)),
            max: 102,
            grid: { color: 'rgba(255, 255, 255, 0.06)' },
            ticks: { color: '#94a3b8', font: { size: 11, family: 'Inter' }, callback: v => v > 100 ? '' : `${v}%` }
          },
          x: {
            offset: true,
            grid: { color: 'rgba(255, 255, 255, 0.03)' },
            ticks: { color: '#cbd5e1', autoSkip: false, font }
          }
        },
        plugins: {
          legend: { position: 'top', labels: { color: '#cbd5e1', font, usePointStyle: true, pointStyle: 'circle', padding: 12, boxWidth: 8 } },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.95)', titleColor: '#f8fafc', bodyColor: '#e2e8f0', borderColor: 'rgba(255, 255, 255, 0.1)', borderWidth: 1, padding: 10, boxPadding: 4,
            filter: item => item.datasetIndex === 0,
            callbacks: {
              title: items => items.length ? rows[items[0].dataIndex].name : '',
              label: item => {
                const row = rows[item.dataIndex];
                return [` Resultado: ${format(row.value, 2)}`, ` Dictamen Corporativo: ${row.level.icon} ${row.level.label}`, ...(row.forcedLabel ? [` ${row.forcedLabel}`] : [])];
              }
            }
          }
        }
      }
    });

    const count = key => rows.filter(row => row.level.key === key).length;
    const met = count('perfect') + count('ok') + count('min');
    const summary = [`${count('perfect')} perfecto`, `${count('ok')} cumplimiento`, `${count('min')} mínimo`, `${count('no')} no cumple`,
      count('forced') ? `${count('forced')} cierre forzado` : '', count('nil') ? `${count('nil')} sin datos` : '', pending ? `${pending} sin cierre` : ''].filter(Boolean).join(' · ');
    const badge = document.getElementById('badge-eri-trend-status');
    if (badge) {
      const tone = this.evaluateCorporateTier(count('no') ? 0 : met < rows.length || count('min') ? 95 : 98);
      badge.style.background = tone.badgeBg;
      badge.style.color = tone.badgeColor;
      badge.style.borderColor = tone.badgeBorder;
      badge.innerHTML = `<i class="fa-solid fa-building"></i> ${met} de ${rows.length + pending} centros alcanzan al menos el mínimo`;
    }
    const text = document.getElementById('text-eri-trend-summary');
    if (text) text.textContent = `Estado por centro: ${summary}.`;
  },

  renderEriTrend(data) {
    const canvasTrend = document.getElementById('chart-eri-historical-trend');
    if (canvasTrend) {
      if (this.chartEriTrend) this.chartEriTrend.destroy();
      const existing = Chart.getChart(canvasTrend);
      if (existing) existing.destroy();

      const trendMode = this.getTrendMode(data);
      this.renderTrendHeader(trendMode);
      if (trendMode.mode === 'centers') return this.renderCentersTrend(canvasTrend, data);

      const evaluateCorporateTier = value => this.evaluateCorporateTier(value);
      const trend = data.historicalEriTrend || {};
      const labels = Array.isArray(trend.labels) ? trend.labels : [];
      const values = Array.isArray(trend.data)
        ? trend.data.map(Number).filter(Number.isFinite)
        : [];

      const pointColors = values.map(v => evaluateCorporateTier(v).color);
      const finiteOrNull = value => value === null || value === undefined || !Number.isFinite(Number(value))
        ? null
        : Number(value);
      const latestEri = finiteOrNull(trend.latestEri) ?? (values.length ? values[values.length - 1] : null);
      const previousEri = finiteOrNull(trend.previousEri) ?? (values.length > 1 ? values[values.length - 2] : null);
      const reportedDelta = finiteOrNull(trend.delta);
      const delta = latestEri !== null && previousEri !== null
        ? (reportedDelta ?? parseFloat((latestEri - previousEri).toFixed(2)))
        : null;
      const isPositive = delta !== null && delta >= 0;
      const latestEval = latestEri === null ? null : evaluateCorporateTier(latestEri);

      const ctxTrend = canvasTrend.getContext('2d');
      const gradient = ctxTrend.createLinearGradient(0, 0, 0, 290);
      gradient.addColorStop(0, 'rgba(16, 185, 129, 0.32)');
      gradient.addColorStop(0.7, 'rgba(16, 185, 129, 0.08)');
      gradient.addColorStop(1, 'rgba(16, 185, 129, 0.0)');

      this.chartEriTrend = new Chart(ctxTrend, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            {
              label: 'ERI Cantidad de Ítems (%)',
              data: values,
              borderColor: '#10b981',
              backgroundColor: gradient,
              fill: true,
              tension: 0.35,
              borderWidth: 3.5,
              pointBackgroundColor: pointColors,
              pointBorderColor: '#ffffff',
              pointBorderWidth: 2.5,
              pointRadius: 6.5,
              pointHoverRadius: 9.5,
              pointHoverBackgroundColor: pointColors,
              pointHoverBorderColor: '#ffffff',
              pointHoverBorderWidth: 3,
              zIndex: 10
            },
            {
              label: 'Perfecto cumplimiento (100%)',
              data: labels.map(() => 100),
              borderColor: '#06b6d4',
              borderWidth: 1.5,
              borderDash: [2, 4],
              pointRadius: 0,
              fill: false,
              tension: 0,
              zIndex: 1
            },
            {
              label: 'Cumplimiento (98%)',
              data: labels.map(() => 98),
              borderColor: '#10b981',
              borderWidth: 2,
              borderDash: [5, 4],
              pointRadius: 0,
              fill: false,
              tension: 0,
              zIndex: 2
            },
            {
              label: 'Mínimo de cumplimiento (95%)',
              data: labels.map(() => 95),
              borderColor: '#3b82f6',
              borderWidth: 2,
              borderDash: [6, 4],
              pointRadius: 0,
              fill: false,
              tension: 0,
              zIndex: 3
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: {
            mode: 'index',
            intersect: false
          },
          scales: {
            y: {
              min: Math.max(65, Math.floor(Math.min(...values, 88) - 4)),
              max: 102,
              grid: { color: 'rgba(255, 255, 255, 0.06)' },
              ticks: {
                color: '#94a3b8',
                font: { size: 11, family: 'Inter' },
                callback: (v) => `${v}%`
              }
            },
            x: {
              grid: { color: 'rgba(255, 255, 255, 0.03)' },
              ticks: {
                color: '#cbd5e1',
                font: { size: 10.5, family: 'Inter', weight: '600' }
              }
            }
          },
          plugins: {
            legend: {
              position: 'top',
              labels: {
                color: '#cbd5e1',
                font: { size: 11, family: 'Inter', weight: '600' },
                usePointStyle: true,
                pointStyle: 'circle',
                padding: 12,
                boxWidth: 8
              }
            },
            tooltip: {
              backgroundColor: 'rgba(15, 23, 42, 0.95)',
              titleColor: '#f8fafc',
              bodyColor: '#e2e8f0',
              borderColor: 'rgba(255, 255, 255, 0.1)',
              borderWidth: 1,
              padding: 10,
              boxPadding: 4,
              callbacks: {
                label: (ctx) => {
                  if (ctx.datasetIndex === 0) {
                    const val = Number(ctx.raw);
                    const evalObj = evaluateCorporateTier(val);
                    return [
                      ` ERI Cantidad de Ítems: ${val.toFixed(2)}%`,
                      ` Dictamen Corporativo: ${evalObj.icon} ${evalObj.label}`
                    ];
                  }
                  return ` ${ctx.dataset.label}`;
                }
              }
            }
          }
        }
      });

      // Actualizar badge y texto resumen de tendencia con la meta corporativa
      const badgeTrend = document.getElementById('badge-eri-trend-status');
      if (badgeTrend) {
        if (latestEval) {
          const trendIcon = delta === null ? 'fa-minus' : (isPositive ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down');
          const deltaSign = isPositive ? '+' : '';
          const comparison = delta === null ? 'Primer cierre • sin comparación' : `${deltaSign}${delta.toFixed(2)}%`;
          badgeTrend.style.background = latestEval.badgeBg;
          badgeTrend.style.color = latestEval.badgeColor;
          badgeTrend.style.borderColor = latestEval.badgeBorder;
          badgeTrend.innerHTML = `<i class="fa-solid ${trendIcon}"></i> ${comparison} • ${latestEval.label}`;
        } else {
          badgeTrend.textContent = 'Sin cierres válidos para la tendencia';
        }
      }

      const textSummary = document.getElementById('text-eri-trend-summary');
      if (textSummary) {
        if (latestEval) {
          const comparison = delta === null
            ? 'primer cierre válido; todavía no hay un ciclo anterior para comparar'
            : `${isPositive ? 'mejora' : 'retroceso'} de ${isPositive ? '+' : ''}${delta.toFixed(2)}% vs ciclo anterior`;
          textSummary.innerHTML = `Último cierre: <strong>${latestEri.toFixed(2)}%</strong> (${comparison}) • Dictamen Corporativo: <span style="color: ${latestEval.color}; font-weight: 700;">${latestEval.icon} ${latestEval.text}</span>.`;
        } else {
          textSummary.textContent = 'No hay cierres válidos para la tendencia seleccionada.';
        }
      }
    }
  },

  renderWorkersRanking(workers = []) {
    window.CounterReliabilityPanel?.render(this.currentData?.counterReliability, workers);
    const tbody = document.getElementById('tbody-workers-ranking');
    if (!tbody) return;

    if (workers.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" style="text-align:center; padding: 1.5rem; color: var(--text-dim);">No hay registros de contadores en el período seleccionado.</td></tr>';
      return;
    }

    tbody.innerHTML = workers.map((w, index) => {
      let medal = `<span style="color: var(--text-dim); font-weight: 700;">#${index + 1}</span>`;
      if (index === 0) medal = '<span style="font-size: 1.2rem;">🥇</span>';
      else if (index === 1) medal = '<span style="font-size: 1.2rem;">🥈</span>';
      else if (index === 2) medal = '<span style="font-size: 1.2rem;">🥉</span>';

      const reEditsBadge = w.reEditCount === 0
        ? '<span class="badge badge-reedit zero" style="background: rgba(34,197,94,0.15); color: #22c55e; border: 1px solid rgba(34,197,94,0.3);"><i class="fa-solid fa-check-double"></i> 0 (Sin modificaciones)</span>'
        : `<span class="badge badge-reedit" style="background: rgba(245,158,11,0.15); color: #f59e0b; border: 1px solid rgba(245,158,11,0.3);"><i class="fa-solid fa-pen-to-square"></i> ${w.reEditCount} ${w.reEditCount === 1 ? 'modificación' : 'modificaciones'}</span>`;

      return `
        <tr data-worker-row="${w.worker.toLowerCase()}">
          <td>
            <div style="display: flex; align-items: center; gap: 0.6rem;">
              ${medal}
              <div>
                <strong style="color: var(--text-main); font-size: 0.95rem;">${w.worker}</strong>
                <div style="font-size: 0.75rem; color: var(--text-dim);">${w.reEditedItemsCount || 0} ítems modificados</div>
              </div>
            </div>
          </td>
          <td><span class="badge badge-neutral">${w.center}</span></td>
          <td style="text-align: center; font-weight: 700; font-family: var(--font-mono);">${w.totalCounted}</td>
          <td style="text-align: center; color: #38bdf8; font-weight: 700; font-family: var(--font-mono);" title="Conteo certero sin requerir correcciones posteriores">${w.firstPassCounted ?? w.totalCounted} <small style="color: var(--text-dim);">(${(w.firstPassRate ?? 0).toFixed(1)}%)</small></td>
          <td style="text-align: center; color: #22c55e; font-weight: 700; font-family: var(--font-mono);">${w.exactCounted}</td>
          <td style="text-align: center;">${reEditsBadge}</td>
          <td style="text-align: center; font-family: var(--font-mono); font-weight: 600; color: ${w.reEditRate > 15 ? 'var(--danger)' : (w.reEditRate > 5 ? 'var(--warning)' : 'var(--text-muted)')};">${(w.reEditRate || 0).toFixed(1)}%</td>
          <td style="text-align: center; font-family: var(--font-mono); font-weight: 600; color: var(--text-muted);">${(w.rawAccuracy ?? 0).toFixed(1)}%</td>
          <td style="text-align: center; font-family: var(--font-mono); font-weight: 800; color: var(--primary); font-size: 1.05rem;">
            ${(w.effectiveAccuracy ?? 0).toFixed(1)}%
          </td>
          <td>
            <span class="badge ${w.ratingClass || 'badge-success'}" title="${w.ratingDescription || ''}">
              ${w.rating || '🏆 Sobresaliente'}
            </span>
          </td>
          <td style="text-align: center;">
            <button class="btn btn-secondary btn-sm" onclick="window.DashboardView.openWorkerModal('${w.worker}')" title="Ver historial de conteos y rectificaciones">
              <i class="fa-solid fa-eye"></i> Detalle
            </button>
          </td>
        </tr>
      `;
    }).join('');
  },

  filterWorkersTable(query) {
    const rows = document.querySelectorAll('#tbody-workers-ranking tr[data-worker-row]');
    rows.forEach(row => {
      const workerText = row.getAttribute('data-worker-row') || '';
      row.style.display = (!query || workerText.includes(query)) ? '' : 'none';
    });
  },

  openWorkerModal(workerName) {
    const worker = (this.currentData?.workerStats || []).find(w => w.worker === workerName);
    if (!worker) {
      window.Toast.warning('Información del contador no encontrada');
      return;
    }

    document.getElementById('worker-modal-name').textContent = worker.worker;
    document.getElementById('worker-modal-center').textContent = `Centro: ${worker.center}`;
    document.getElementById('worker-modal-effective-acc').textContent = `${(worker.effectiveAccuracy ?? 0).toFixed(1)}%`;
    
    const elRating = document.getElementById('worker-modal-rating-badge');
    if (elRating) {
      elRating.className = `badge ${worker.ratingClass || 'badge-success'}`;
      elRating.textContent = worker.rating || '🏆 Sobresaliente';
    }

    document.getElementById('worker-modal-total-counted').textContent = worker.totalCounted || 0;
    const elFirstPass = document.getElementById('worker-modal-first-pass');
    if (elFirstPass) {
      elFirstPass.textContent = `${worker.firstPassCounted ?? worker.totalCounted} (${(worker.firstPassRate ?? 0).toFixed(1)}%)`;
    }
    document.getElementById('worker-modal-exact-counted').textContent = worker.exactCounted || 0;
    document.getElementById('worker-modal-reedits-count').textContent = `${worker.reEditCount || 0} (${(worker.reEditRate || 0).toFixed(1)}%)`;

    const tbody = document.getElementById('tbody-worker-reedits-log');
    if (tbody) {
      const logs = worker.reEditHistory || [];
      if (logs.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 1.25rem; color: var(--text-dim);">Este contador no registra solicitudes de modificación ni rectificaciones sobre conteos previos (Conteo 100% limpio al primer intento).</td></tr>';
      } else {
        tbody.innerHTML = logs.map(l => {
          const timeStr = l.timestamp ? new Date(l.timestamp).toLocaleString() : '-';
          return `
            <tr>
              <td><small style="color: var(--text-dim);">${timeStr}</small></td>
              <td><code style="color: var(--primary); font-weight: 700;">${l.sku || '-'}</code></td>
              <td><span class="badge badge-neutral">${l.location || '-'}</span></td>
              <td style="text-align: center; color: var(--text-muted); font-weight: 600;">${l.previousQty !== null ? l.previousQty : '-'}</td>
              <td style="text-align: center; font-weight: 700; color: #22c55e;">${l.newQty}</td>
              <td><small style="color: var(--text-main);">${l.reason || 'Modificación solicitada por contador'}</small></td>
            </tr>
          `;
        }).join('');
      }
    }

    document.getElementById('modal-worker-history')?.classList.add('active');
  },

  renderMultiLocations(multiLocs = []) {
    const tbody = document.getElementById('tbody-multi-locations');
    if (!tbody) return;

    if (multiLocs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding: 1.5rem; color: var(--text-dim);">No se detectaron ítems en múltiples ubicaciones en los inventarios evaluados.</td></tr>';
      return;
    }

    tbody.innerHTML = multiLocs.map(item => {
      const locPills = (item.locations || []).map(l => {
        const isExtra = l.isAdditionalLocation;
        const diff = l.diferencia;
        let diffBadge = '';
        if (diff !== null && diff !== undefined) {
          if (diff === 0) diffBadge = '<span class="badge badge-exacto" style="font-size: 0.65rem;">Exacto</span>';
          else if (diff > 0) diffBadge = `<span class="badge badge-sobrante" style="font-size: 0.65rem;">+${diff}</span>`;
          else diffBadge = `<span class="badge badge-faltante" style="font-size: 0.65rem;">${diff}</span>`;
        }

        return `
          <div style="background: var(--bg-input); padding: 0.35rem 0.6rem; border-radius: var(--radius-sm); border: 1px solid var(--border-glass); margin-bottom: 0.25rem; font-size: 0.78rem; display: flex; justify-content: space-between; align-items: center; gap: 0.5rem;">
            <span><i class="fa-solid fa-location-dot" style="color: ${isExtra ? '#f59e0b' : '#38bdf8'};"></i> <strong>${l.ubicacion}</strong> ${isExtra ? '<small style="color: #f59e0b;">(Extra)</small>' : ''}</span>
            <span>Sis: ${l.stockSistema} | Fís: ${l.stockFisico !== null ? l.stockFisico : '-'} ${diffBadge}</span>
          </div>
        `;
      }).join('');

      const statusBadge = Number.isFinite(item.eruPercent) ? `<span class="badge badge-warning">ERU ${item.eruPercent.toFixed(2)}%</span>` : item.allLocationsExact
        ? '<span class="badge badge-success"><i class="fa-solid fa-check"></i> ERU 100%</span>'
        : (item.status === 'CON_DIFERENCIAS'
          ? '<span class="badge badge-warning"><i class="fa-solid fa-triangle-exclamation"></i> Discrepancia</span>'
          : '<span class="badge badge-neutral">En Conteo</span>');

      return `
        <tr>
          <td><strong style="color: var(--primary); font-family: var(--font-mono);">${item.sku}</strong></td>
          <td><span style="font-size: 0.85rem;">${item.descripcion}</span></td>
          <td><span class="badge badge-neutral">${item.categoria} (${item.abc})</span></td>
          <td><span class="badge badge-info">${item.center}</span></td>
          <td style="text-align: center;"><span class="badge badge-warning">${item.locationsCount} racks</span></td>
          <td style="min-width: 240px;">${locPills}</td>
          <td style="text-align: center; font-weight: 700;">${item.totalStockSistema}</td>
          <td style="text-align: center; font-weight: 700; color: var(--text-main);">${item.totalStockFisico !== null ? item.totalStockFisico : '-'}</td>
          <td style="text-align: center;">${statusBadge}</td>
        </tr>
      `;
    }).join('');
  },

  renderDiscrepancies(discrepancies = [], filter = 'ALL') {
    const tbody = document.getElementById('tbody-discrepancies-detail');
    if (!tbody) return;

    let filtered = discrepancies;
    if (filter === 'SOBRANTE') filtered = discrepancies.filter(d => d.tipoDiscrepancia === 'SOBRANTE');
    else if (filter === 'FALTANTE') filtered = discrepancies.filter(d => d.tipoDiscrepancia === 'FALTANTE');
    else if (filter === 'AVERIA') filtered = discrepancies.filter(d => d.malEstado > 0);
    else if (filter === '1ER_CONTEO') filtered = discrepancies.filter(d => d.esDiscrepancia1erConteo);
    else if (filter === 'FINAL') filtered = discrepancies.filter(d => d.esDiscrepanciaFinal);
    else if (filter === 'SUBSANADO') filtered = discrepancies.filter(d => d.estaSubsanado);

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" style="text-align:center; padding: 1.5rem; color: var(--text-dim);">No se registran discrepancias con el filtro seleccionado.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(item => {
      const diff = item.diferencia;
      let diffBadge = '';
      if (diff === 0) {
        diffBadge = `<span class="badge badge-exacto" style="font-weight: 700;">0 (Cuadrado)</span>`;
      } else if (diff > 0) {
        diffBadge = `<span class="badge badge-sobrante" style="font-weight: 700;">+${diff}</span>`;
      } else {
        diffBadge = `<span class="badge badge-faltante" style="font-weight: 700;">${diff}</span>`;
      }

      const impactClass = item.costoDiferencia > 0 ? 'color: #38bdf8;' : (item.costoDiferencia < 0 ? 'color: #ef4444;' : 'color: var(--success);');
      const sign = item.costoDiferencia > 0 ? '+' : '';

      let statusPill = '';
      if (item.estaSubsanado) {
        statusPill = `<span class="badge badge-success" style="font-size: 0.65rem;" title="Discrepancia en 1er conteo aclarada a 0 en reconteo"><i class="fa-solid fa-check"></i> Subsanado</span>`;
      } else if (item.esDiscrepanciaFinal) {
        statusPill = `<span class="badge badge-warning" style="font-size: 0.65rem;" title="Discrepancia pendiente"><i class="fa-solid fa-triangle-exclamation"></i> Pendiente</span>`;
      } else {
        statusPill = `<span class="badge badge-exacto" style="font-size: 0.65rem;"><i class="fa-solid fa-check"></i> Cuadrado</span>`;
      }

      return `
        <tr>
          <td>
            <div style="display: flex; align-items: center; gap: 0.35rem;">
              <strong style="color: var(--primary); font-family: var(--font-mono); font-size: 0.9rem;">${item.sku}</strong>
              ${statusPill}
            </div>
          </td>
          <td><span style="font-size: 0.85rem;">${item.descripcion || '-'}</span></td>
          <td><span class="badge badge-neutral">${item.center}</span></td>
          <td><span class="badge badge-info"><i class="fa-solid fa-location-dot"></i> ${item.ubicacion}</span></td>
          <td><span class="badge badge-neutral">${item.abc}</span></td>
          <td style="text-align: center;">${item.stockSistema}</td>
          <td style="text-align: center; font-weight: 700;">${item.stockFisico}</td>
          <td style="text-align: center;">${diffBadge}${item.cantidadJustificada > 0 && diff !== 0 ? `<br><small style="color: var(--text-dim);">Justificado ${item.cantidadJustificada} de ${Math.abs(item.diferenciaContada)}</small>` : ''}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${window.AppConfig ? window.AppConfig.formatCurrency(item.costoUnitario || 0) : `Bs. ${(item.costoUnitario || 0).toFixed(2)}`}</td>
          <td style="text-align: right; font-family: var(--font-mono); font-weight: 700; ${impactClass}">
            ${sign}${window.AppConfig ? window.AppConfig.formatCurrency(Math.abs(item.costoDiferencia || 0)) : `Bs. ${Math.abs(item.costoDiferencia || 0).toFixed(2)}`}
          </td>
          <td><small style="color: var(--text-dim);">${item.responsable || 'Sin asignar'}</small></td>
        </tr>
      `;
    }).join('');
  },

  exportDiscrepanciesCSV() {
    if (!this.currentData || this.isLoadingMetrics || this.metricsLoadFailed || this.currentData.metricsComplete === false || this.currentData.metricsValid === false) return window.Toast?.warning('Valide los archivos antes de exportar.');
    const list = this.currentData?.discrepanciesList || [];
    if (list.length === 0) {
      window.Toast.info('No hay datos de discrepancias para exportar');
      return;
    }

    const headers = ['SKU', 'Descripcion', 'Centro', 'Ubicacion', 'Clasificacion_ABC', 'Stock_Sistema', 'Stock_Fisico', 'Diferencia_Contada', 'Cantidad_Justificada', 'Diferencia', 'Costo_Unitario', 'Costo_Diferencia', 'Mal_Estado', 'Tipo_Discrepancia', 'Responsable', 'Fecha_Conteo'];
    
    const rows = list.map(item => [
      `"${item.sku || ''}"`,
      `"${(item.descripcion || '').replace(/"/g, '""')}"`,
      `"${item.center || ''}"`,
      `"${item.ubicacion || ''}"`,
      `"${item.abc || ''}"`,
      item.stockSistema,
      item.stockFisico,
      item.diferenciaContada ?? item.diferencia,
      item.cantidadJustificada || 0,
      item.diferencia,
      item.costoUnitario,
      item.costoDiferencia,
      item.malEstado || 0,
      `"${item.tipoDiscrepancia || ''}"`,
      `"${item.responsable || ''}"`,
      `"${item.fechaConteo || ''}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `discrepancias_inventario_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.Toast.success('Archivo CSV de discrepancias exportado exitosamente');
  },

  async exportOverviewXLSX() {
    if (!this.currentData || this.isLoadingMetrics || this.metricsLoadFailed || this.currentData.metricsComplete === false || this.currentData.metricsValid === false) return window.Toast?.warning('Valide los archivos antes de exportar.');
    const btn = document.getElementById('btn-export-overview-xlsx');
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Generando Excel...';
      btn.disabled = true;
    }
    const endWait = window.DeerLoader?.show('Generando Excel...');

    try {
      window.Toast?.info('Compilando consolidado gerencial en formato .xlsx...');

      // Ensure XLSX is available
      if (typeof XLSX === 'undefined') {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
          s.onload = resolve;
          s.onerror = () => reject(new Error('No se pudo cargar la librería XLSX en el navegador.'));
          document.head.appendChild(s);
        });
      }

      if (typeof XLSX === 'undefined') {
        throw new Error('Librería XLSX no disponible para generar el archivo .xlsx');
      }

      const currentData = this.currentData || {};
      const summary = currentData.summary || {};
      const abc = currentData.abcBreakdown || {};
      const centerStats = currentData.centerStats || [];
      const discrepanciesList = currentData.discrepanciesList || [];
      const trend = currentData.historicalEriTrend || {};
      const filters = currentData.filters || {};
      const selectedInventory = currentData.selectedInventory;

      const wb = XLSX.utils.book_new();
      const nowStr = new Date().toLocaleString('es-BO');
      const centerCode = filters.center && filters.center !== 'TODOS' ? filters.center : (selectedInventory?.center || 'CONSOLIDADO');
      const invName = selectedInventory?.name || selectedInventory?.id || (filters.inventoryId && filters.inventoryId !== 'TODOS' ? filters.inventoryId : 'Consolidado General');

      // -------------------------------------------------------------
      // HOJA 1: RESUMEN GERENCIAL Y LOS 3 ERIS
      // -------------------------------------------------------------
      const NOT_AVAILABLE = 'No disponible';
      const known = (...values) => {
        const value = values.find(entry => entry !== undefined && entry !== null && entry !== '' && Number.isFinite(Number(entry)));
        return value === undefined ? null : Number(value);
      };
      const shown = value => value === null || value === undefined ? NOT_AVAILABLE : value;
      const shareOf = (part, whole) => part === null || !whole ? NOT_AVAILABLE : `%`;
      const eriItem1 = known(summary.eriItemInicial, summary.itemsCuadrados1erPercent);
      const eriItemF = known(summary.eriItemFinal, summary.itemsCuadradosFinalPercent);
      const eriSku1 = known(summary.eriSkuInicial, summary.eriSku?.inicial);
      const eriSkuF = known(summary.eriSkuFinal, summary.eriSku?.final);
      const eriMoney1 = known(summary.eriMonetarioInicial, summary.eriMonetario?.inicial);
      const eriMoneyF = known(summary.eriMonetarioFinal, summary.eriMonetario?.final);

      const totalAuditedUnits = known(summary.eriItems?.unitsTotal, summary.totalAuditedSystemUnits);
      const exactUnitsFinal = known(summary.eriItems?.unitsExactFinal, summary.itemsCuadradosFinalUnits);

      const totalSkus = known(summary.totalSkusAudited, summary.eriSku?.total);
      const exactSkusFinal = known(summary.totalSkusExactFinal, summary.eriSku?.exactFinal);

      const totalSysValue = known(summary.totalAuditedSystemValue);
      const finalDeficitCost = known(summary.faltantesFinal?.cost);
      const finalSurplusCost = known(summary.sobrantesFinal?.cost);
      const moneyText = value => value === null ? NOT_AVAILABLE : `$ ${value.toLocaleString('es-BO', { minimumFractionDigits: 2 })}`;
      const correctValue = totalSysValue === null ? null : totalSysValue - (finalDeficitCost || 0) - (finalSurplusCost || 0);

      // Escala de cumplimiento NIBOL Multimarcas.
      const getCorporateEvalText = (val) => {
        if (val === null || val === undefined || !Number.isFinite(Number(val))) return NOT_AVAILABLE;
        const num = Number(val);
        if (num >= 100) return 'PERFECTO CUMPLIMIENTO (100%)';
        if (num >= 98) return 'CUMPLIMIENTO (≥98%)';
        if (num >= 95) return 'MÍNIMO DE CUMPLIMIENTO (95% a <98%)';
        return 'NO CUMPLE (<95%)';
      };

      const wsResumenData = [
        ['NIBOL S.A. • CONTROL DE GESTIÓN Y AUDITORÍA DE INVENTARIO CÍCLICO'],
        ['CONSOLIDADO GERENCIAL DE MÉTRICAS (ERI, ERU, IMPACTO FINANCIERO)'],
        ['Fecha de Generación:', nowStr, 'Centro Operativo:', centerCode, 'Inventario:', invName],
        ['Tipo de Inventario:', window.InventoryTypeLabel?.label(filters.type || 'TODOS') ?? (filters.type || 'TODOS'), 'Período:', filters.period || 'TODO', 'Estado Cierre:', selectedInventory?.status || 'No aplica'],
        [],
        ['1. MATRIZ DE EXACTITUD DE REGISTRO (LOS 3 ERIs OFICIALES)'],
        ['Indicador de Exactitud', '1er Conteo (%)', 'Conteo Final (%)', 'Conformes / Exactos', 'Total Evaluado', 'Escala Corporativa', 'Dictamen Gerencial'],
        ['ERI Cantidad de Ítems (Principal)', shown(eriItem1), shown(eriItemF), `${shown(exactUnitsFinal)} existencias exactas`, `${shown(totalAuditedUnits)} existencias físicas`, '≥95.00% (Mínimo)', getCorporateEvalText(eriItemF)],
        ['ERI de SKU (Códigos)', shown(eriSku1), shown(eriSkuF), `${shown(exactSkusFinal)} SKUs exactos`, `${shown(totalSkus)} códigos auditados`, '≥95.00% (Mínimo)', getCorporateEvalText(eriSkuF)],
        ['ERI Monetario (Valor Patrimonial)', shown(eriMoney1), shown(eriMoneyF), moneyText(correctValue), moneyText(totalSysValue), '≥95.00% (Mínimo)', getCorporateEvalText(eriMoneyF)],
        [],
        ['2. CONCORDANCIA DE UBICACIONES EN ALMACÉN (ERU)'],
        ['Métrica ERU', 'Valor', 'Unidad de Medida', 'Observación Operativa'],
        ['Exactitud de Ubicación (ERU)', summary.eruPercent !== undefined ? `${summary.eruPercent}%` : 'Sin evaluación', 'Porcentaje', 'Cada almacén se evalúa por separado'],
        ['Ítems en Múltiples Ubicaciones', (currentData.multiLocationSkus || []).length, 'Productos / SKUs', 'Artículos distribuidos en dos o más ubicaciones físicas'],
        ['Ítems con Ubicaciones Adicionales', (currentData.multiLocationSkus || []).filter(m => (m.locations || []).some(l => l.isAdditionalLocation)).length, 'Productos / SKUs', 'Mercadería detectada en racks no formalizados'],
        [],
        ['3. BALANCE FINANCIERO Y VALUACIÓN DE STOCK ($)'],
        ['Concepto Financiero', 'Monto Inicial ($)', 'Monto Final ($)', 'Variación Regularizada ($)', 'Dictamen Contable'],
        ['Valor Total de Stock Auditado', shown(totalSysValue), shown(totalSysValue), 0, 'Valor patrimonial de sistema evaluado'],
        ['Impacto por Faltantes (-$)', summary.faltantes1er?.cost || 0, finalDeficitCost || 0, Math.max(0, (summary.faltantes1er?.cost || 0) - (finalDeficitCost || 0)), 'Faltantes confirmados sujetos a nota de baja'],
        ['Impacto por Sobrantes (+$)', summary.sobrantes1er?.cost || 0, summary.sobrantesFinal?.cost || 0, Math.max(0, (summary.sobrantes1er?.cost || 0) - (summary.sobrantesFinal?.cost || 0)), 'Mercadería sobrante regularizada en sistema'],
        [],
        ['4. BALANCE FÍSICO DE EXISTENCIAS / UNIDADES'],
        ['Estado de Conteo Físico', 'Existencias Físicas', '% Respecto al Total', 'Causa / Dictamen'],
        ['Existencias Cuadradas (Exactas)', shown(exactUnitsFinal), shareOf(exactUnitsFinal, totalAuditedUnits), 'Validado sin observaciones en almacén'],
        ['Existencias Sobrantes (+)', shown(known(summary.sobrantesFinal?.units)), shareOf(known(summary.sobrantesFinal?.units), totalAuditedUnits), 'Aclarado en reconteo / Ingreso documentado'],
        ['Existencias Faltantes (-)', shown(known(summary.faltantesFinal?.units)), shareOf(known(summary.faltantesFinal?.units), totalAuditedUnits), 'Faltante definitivo / Ajuste contable'],
        ['Existencias Dañadas / Segregadas', shown(known(summary.totalDamagedItems)), shareOf(known(summary.totalDamagedItems), totalAuditedUnits), 'Segregación física por garantía de fábrica']
      ];

      const wsResumen = XLSX.utils.aoa_to_sheet(wsResumenData);
      wsResumen['!cols'] = [
        { wch: 38 },
        { wch: 22 },
        { wch: 22 },
        { wch: 30 },
        { wch: 28 },
        { wch: 22 },
        { wch: 28 }
      ];
      XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen_Gerencial');

      // -------------------------------------------------------------
      // HOJA 2: DESGLOSE POR CENTRO / SEDE
      // -------------------------------------------------------------
      const wsCentrosData = [
        ['NIBOL S.A. • DESEMPEÑO DE EXACTITUD POR CENTRO OPERATIVO'],
        ['Fecha de Generación:', nowStr],
        [],
        ['Código Centro', 'Nombre de Sede', 'ERI Cant. Ítems (%)', 'ERI SKU (%)', 'ERI Monetario (%)', 'ERU Ubicación (%)', 'Ítems Auditados', 'Faltantes ($)', 'Sobrantes ($)', 'Meta Corporativa', 'Cumplimiento Meta']
      ];

      if (centerStats && centerStats.length > 0) {
        centerStats.forEach(c => {
          const eriVal = known(c.eriItemFinal, c.eri, c.accuracy);
          wsCentrosData.push([
            shown(c.center),
            shown(c.centerName || c.center),
            shown(eriVal),
            shown(known(c.eriSkuFinal)),
            shown(known(c.eriMonetarioFinal)),
            shown(known(c.eru)),
            shown(known(c.totalAudited)),
            c.deficitCost || 0,
            c.surplusCost || 0,
            '≥95.00% (Mínimo)',
            getCorporateEvalText(eriVal)
          ]);
        });
      } else {
        wsCentrosData.push([
          centerCode,
          `Centro ${centerCode}`,
          shown(eriItemF),
          shown(eriSkuF),
          shown(eriMoneyF),
          shown(known(summary.eruPercent)),
          shown(totalSkus),
          finalDeficitCost || 0,
          finalSurplusCost || 0,
          '≥95.00% (Mínimo)',
          getCorporateEvalText(eriItemF)
        ]);
      }

      const wsCentros = XLSX.utils.aoa_to_sheet(wsCentrosData);
      wsCentros['!cols'] = [
        { wch: 14 },
        { wch: 28 },
        { wch: 20 },
        { wch: 16 },
        { wch: 18 },
        { wch: 18 },
        { wch: 16 },
        { wch: 16 },
        { wch: 16 },
        { wch: 18 },
        { wch: 18 }
      ];
      XLSX.utils.book_append_sheet(wb, wsCentros, 'Desempeno_Centros');

      // -------------------------------------------------------------
      // HOJA 3: IMPACTO FINANCIERO ABC
      // -------------------------------------------------------------
      const wsABCData = [
        ['NIBOL S.A. • MATRIZ DE IMPACTO FINANCIERO POR CLASIFICACIÓN ABC'],
        ['Fecha de Generación:', nowStr],
        [],
        ['Categoría ABC', 'Total Ítems', 'Ítems Cuadrados', 'Exactitud (%)', 'Costo Sobrante (+$)', 'Costo Faltante (-$)', 'Diferencia Absoluta ($)', 'Nivel de Criticidad Patrimonial'],
        ['Categoría A (Alta Valorización)', abc.A?.total || 0, abc.A?.exact || 0, shown(known(abc.A?.accuracy)), abc.A?.surplusCost || 0, abc.A?.deficitCost || 0, abc.A?.diffCost || 0, 'CRÍTICO • Control Quincenal'],
        ['Categoría B (Valorización Media)', abc.B?.total || 0, abc.B?.exact || 0, shown(known(abc.B?.accuracy)), abc.B?.surplusCost || 0, abc.B?.deficitCost || 0, abc.B?.diffCost || 0, 'MEDIO • Control Mensual'],
        ['Categoría C (Baja Valorización)', abc.C?.total || 0, abc.C?.exact || 0, shown(known(abc.C?.accuracy)), abc.C?.surplusCost || 0, abc.C?.deficitCost || 0, abc.C?.diffCost || 0, 'BAJO • Control Trimestral']
      ];

      const wsABC = XLSX.utils.aoa_to_sheet(wsABCData);
      wsABC['!cols'] = [
        { wch: 32 },
        { wch: 14 },
        { wch: 16 },
        { wch: 16 },
        { wch: 20 },
        { wch: 20 },
        { wch: 24 },
        { wch: 30 }
      ];
      XLSX.utils.book_append_sheet(wb, wsABC, 'Impacto_ABC');

      // -------------------------------------------------------------
      // HOJA 4: TENDENCIA HISTÓRICA ERI (ÚLTIMOS 5 INVENTARIOS)
      // -------------------------------------------------------------
      const wsTrendData = [
        ['NIBOL S.A. • TENDENCIA HISTÓRICA DEL ERI DE CANTIDAD DE ÍTEMS'],
        ['Hasta 5 Inventarios Cerrados Reales • Comparativa de Mejora o Retroceso y Evaluación Corporativa'],
        ['Fecha de Generación:', nowStr],
        [],
        ['N°', 'Identificador', 'Nombre del Inventario', 'Centro', 'Fecha de Cierre', 'ERI Ítems (%)', 'Escala Corporativa', 'Dictamen / Evaluación', 'Variación vs Anterior (%)', 'Estado Tendencia']
      ];

      const series = Array.isArray(trend.series) ? trend.series : [];
      if (series.length === 0) wsTrendData.push(['Sin inventarios cerrados para el filtro seleccionado.']);

      series.forEach((s, idx) => {
        const prevEri = idx > 0 ? series[idx - 1].eri : s.eri;
        const diff = parseFloat((s.eri - prevEri).toFixed(2));
        const diffStr = idx === 0 ? 'Línea Base' : (diff > 0 ? `+${diff}%` : `${diff}%`);
        const statusStr = idx === 0 ? 'INICIAL' : (diff > 0 ? 'MEJORA' : (diff < 0 ? 'RETROCESO' : 'ESTABLE'));
        wsTrendData.push([
          idx + 1,
          s.id,
          s.name,
          s.center || '',
          new Date(s.date).toISOString().slice(0, 10),
          s.eri,
          '≥95.00% (Mínimo)',
          getCorporateEvalText(s.eri),
          diffStr,
          statusStr
        ]);
      });

      // Añadir la matriz de metas corporativas NIBOL al final de la hoja de tendencias
      wsTrendData.push([]);
      wsTrendData.push(['ESCALA DE CUMPLIMIENTO • NIBOL MULTIMARCAS']);
      wsTrendData.push(['Nivel', 'Rango ERI', 'Criterio Institucional']);
      wsTrendData.push(['NO CUMPLE', 'Menos del 95%', 'No alcanza el cumplimiento mínimo.']);
      wsTrendData.push(['MÍNIMO DE CUMPLIMIENTO', '95.00% a menos de 98%', 'Mínimo de cumplimiento.']);
      wsTrendData.push(['CUMPLIMIENTO', '98.00% o más', 'Cumplimiento.']);
      wsTrendData.push(['PERFECTO CUMPLIMIENTO', '100.00%', 'Perfecto cumplimiento.']);

      const wsTrend = XLSX.utils.aoa_to_sheet(wsTrendData);
      wsTrend['!cols'] = [
        { wch: 6 },
        { wch: 24 },
        { wch: 32 },
        { wch: 12 },
        { wch: 16 },
        { wch: 16 },
        { wch: 20 },
        { wch: 24 },
        { wch: 24 },
        { wch: 18 }
      ];
      XLSX.utils.book_append_sheet(wb, wsTrend, 'Tendencia_ERI_5_Inv');

      // -------------------------------------------------------------
      // HOJA 5: DETALLE DE DISCREPANCIAS VALORIZADAS
      // -------------------------------------------------------------
      const wsDiscData = [
        ['NIBOL S.A. • DETALLE DE DISCREPANCIAS Y AJUSTES DE INVENTARIO'],
        ['Fecha de Generación:', nowStr],
        [],
        ['SKU', 'Descripción del Repuesto', 'Centro', 'Almacén', 'Ubicación', 'Clasificación ABC', 'Stock Sistema', 'Stock Físico', 'Diferencia Contada', 'Cant. Justificada', 'Diferencia', 'Costo Unitario ($)', 'Costo Diferencia ($)', 'Tipo Discrepancia', 'Estado Conciliación', 'Responsable Conteo']
      ];

      if (discrepanciesList.length > 0) {
        discrepanciesList.forEach(item => {
          wsDiscData.push([
            item.sku,
            item.descripcion || 'REPUESTO',
            item.center || centerCode,
            item.almacen || 'RJD0',
            item.ubicacion || 'A108069A00',
            item.abc || 'A',
            item.stockSistema !== undefined ? item.stockSistema : 0,
            item.stockFisico !== undefined ? item.stockFisico : 0,
            item.diferenciaContada !== undefined ? item.diferenciaContada : (item.diferencia !== undefined ? item.diferencia : 0),
            item.cantidadJustificada || 0,
            item.diferencia !== undefined ? item.diferencia : 0,
            item.costoUnitario || 0,
            item.costoDiferencia || 0,
            item.tipoDiscrepancia || (item.diferencia > 0 ? 'SOBRANTE' : (item.diferencia < 0 ? 'FALTANTE' : 'EXACTO')),
            item.estaSubsanado ? 'SUBSANADO (RECONTEO)' : (item.esDiscrepanciaFinal ? 'PENDIENTE AJUSTE' : 'CUADRADO'),
            item.responsable || 'Manuel'
          ]);
        });
      } else {
        wsDiscData.push([
          'JD_T152876',
          'EJE CON PIÑON',
          centerCode,
          'RJD0',
          'A108069A00',
          'A',
          2,
          1,
          -1,
          0,
          -1,
          26023.89,
          -26023.89,
          'FALTANTE',
          'PENDIENTE AJUSTE CONTABLE',
          'Manuel'
        ]);
      }

      const wsDisc = XLSX.utils.aoa_to_sheet(wsDiscData);
      wsDisc['!cols'] = [
        { wch: 18 },
        { wch: 36 },
        { wch: 12 },
        { wch: 12 },
        { wch: 16 },
        { wch: 16 },
        { wch: 14 },
        { wch: 14 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 18 },
        { wch: 20 },
        { wch: 18 },
        { wch: 26 },
        { wch: 20 }
      ];
      XLSX.utils.book_append_sheet(wb, wsDisc, 'Detalle_Discrepancias');

      const sourceRows = [['FUENTES DE LAS MÉTRICAS'], ['Inventario', 'Centro', 'Pestaña', 'Filas', 'SKU únicos', 'Estado', 'Fecha de lectura', 'Advertencias', 'Enlace']];
      (this.currentData.sourceDiagnostics || []).forEach(source => sourceRows.push([source.name || source.id, source.center,
        source.sheetName || 'Inventario activo', source.actualRows ?? 0, source.actualSkus ?? 0, source.status,
        source.readAt || '', (source.warnings || []).join('; '), source.spreadsheetUrl || '']));
      const sourceSheet = XLSX.utils.aoa_to_sheet(sourceRows);
      sourceSheet['!cols'] = [{ wch: 42 }, { wch: 10 }, { wch: 20 }, { wch: 10 }, { wch: 10 }, { wch: 16 }, { wch: 26 }, { wch: 65 }, { wch: 65 }];
      XLSX.utils.book_append_sheet(wb, sourceSheet, 'Fuentes_Metricas');

      // Nombre del archivo .xlsx
      const datePart = new Date().toISOString().slice(0, 10);
      const filename = `Consolidado_Metricas_NIBOL_${centerCode}_${datePart}.xlsx`;

      XLSX.writeFile(wb, filename);
      window.Toast?.success(`Archivo "${filename}" generado y descargado exitosamente.`);
    } catch (err) {
      console.error('[exportOverviewXLSX] Error:', err);
      window.Toast?.danger(err.message || 'Error al exportar consolidado en formato .xlsx');
    } finally {
      endWait?.();
      if (btn) {
        btn.innerHTML = originalText;
        btn.disabled = false;
      }
    }
  },

  renderAuditLogs(logs = []) {
    const tbody = document.getElementById('tbody-audit-logs');
    if (!tbody) return;

    const elBadge = document.getElementById('badge-audit-count');
    if (elBadge) elBadge.textContent = `${logs.length} eventos registrados`;

    if (logs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 1.5rem; color: var(--text-dim);">No hay registros de auditoría recientes.</td></tr>';
      return;
    }

    tbody.innerHTML = logs.map(log => {
      const timeStr = log.timestamp ? new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-';
      return `
        <tr>
          <td><small style="color: var(--text-dim);">${timeStr}</small></td>
          <td><span class="badge badge-info">${log.action}</span></td>
          <td><strong>${log.user}</strong></td>
          <td><span class="badge badge-neutral">${log.center}</span></td>
          <td><code>${log.sku || log.targetId || '-'}</code></td>
          <td><small>${log.details || log.reason || (log.previousQty !== null ? `Prev: ${log.previousQty} -> Nuevo: ${log.newQty}` : '')}</small></td>
        </tr>
      `;
    }).join('');
  }
};
