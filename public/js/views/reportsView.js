// Report center: which reports are due, generated or in progress, and generation in PDF and Excel.
window.ReportsView = {
  kind: 'SEMANAL',
  catalog: null,
  report: null,
  monthlySelection: null,
  busy: false,
  initialized: false,
  STATUS: {
    GENERADO: { label: 'Generado', cls: 'rc-status-done', icon: 'fa-circle-check' },
    PENDIENTE: { label: 'Pendiente', cls: 'rc-status-due', icon: 'fa-triangle-exclamation' },
    EN_CURSO: { label: 'En curso', cls: 'rc-status-open', icon: 'fa-hourglass-half' }
  },

  init() {
    if (this.initialized) return;
    this.initialized = true;
    const center = document.getElementById('rc-filter-center');
    const source = document.getElementById('dash-filter-center');
    if (center && source) center.innerHTML = source.innerHTML;
    document.querySelectorAll('.rc-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        this.kind = tab.dataset.kind;
        this.renderTabs();
        this.renderTable();
      });
    });
    // Changing a filter only changes what will be asked for.
    ['rc-filter-type', 'rc-filter-center'].forEach(id => document.getElementById(id)?.addEventListener('change', () => this.reset()));
    document.getElementById('rc-view')?.addEventListener('click', () => this.load());
    document.getElementById('rc-refresh')?.addEventListener('click', () => this.load(true));
    document.getElementById('rc-table-body')?.addEventListener('click', event => {
      const button = event.target.closest('[data-generate]');
      if (button) this.generate(button.dataset.generate);
    });
    const monthlyList = document.getElementById('monthly-inventory-select-list');
    monthlyList?.addEventListener('change', () => this.updateMonthlySelectionCount());
    document.getElementById('monthly-inventory-select-all')?.addEventListener('click', () => {
      monthlyList?.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = true; });
      this.updateMonthlySelectionCount();
    });
    document.getElementById('monthly-inventory-select-none')?.addEventListener('click', () => {
      monthlyList?.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; });
      this.updateMonthlySelectionCount();
    });
    document.getElementById('btn-confirm-monthly-inventory-select')?.addEventListener('click', () => {
      const ids = [...(monthlyList?.querySelectorAll('input[type="checkbox"]:checked') || [])].map(input => input.value);
      if (!ids.length) {
        window.Toast?.warning('Selecciona al menos un inventario para el informe mensual.');
        return;
      }
      const ref = this.monthlySelection?.ref;
      window.ModalHelper?.close('modal-monthly-inventory-select');
      if (ref) this.generate(ref, ids);
    });
    const excel = document.getElementById('btn-report-download-xlsx');
    if (excel) excel.onclick = () => this.downloadExcel();
    document.querySelectorAll('[data-close-modal="modal-metrics-report"]').forEach(button => button.addEventListener('click', () => this.toggleExcel(false)));
  },

  filters() {
    const user = window.Auth?.currentUser;
    const admin = user && (user.role === 'ADMIN' || user.isSuperadmin);
    return {
      type: document.getElementById('rc-filter-type')?.value || 'TODOS',
      center: admin ? (document.getElementById('rc-filter-center')?.value || 'TODOS') : (user?.center || 'TODOS')
    };
  },

  // Entering the view asks the server for nothing: it waits for "Ver periodos".
  enter() {
    this.init();
    const user = window.Auth?.currentUser;
    const owner = `${user?.username || ''}|${user?.center || ''}|${window.Auth?.sessionVersion || ''}`;
    // A list belongs to the session that asked for it.
    if (this.owner !== owner) {
      this.owner = owner;
      this.reset();
    }
  },

  // Discards the periods on screen and any answer still on its way.
  reset() {
    this.requestSerial = (this.requestSerial || 0) + 1;
    this.catalog = null;
    this.renderTabs();
    this.renderTable();
    const log = document.getElementById('rc-log-body');
    if (log) log.innerHTML = '<tr><td colspan="7" class="rc-empty">El historial se muestra al presionar «Ver periodos».</td></tr>';
  },

  async load(refresh = false) {
    this.init();
    const serial = this.requestSerial = (this.requestSerial || 0) + 1;
    const body = document.getElementById('rc-table-body');
    if (body) body.innerHTML = '<tr><td colspan="7" class="rc-empty"><i class="fa-solid fa-spinner fa-spin"></i> Cargando periodos...</td></tr>';
    try {
      const data = await window.API.getReportCatalog({ ...this.filters(), ...(refresh ? { refresh: 1 } : {}) });
      if (serial !== this.requestSerial) return;
      this.catalog = data;
      this.renderTabs();
      this.renderTable();
      this.loadLog();
    } catch (err) {
      if (serial !== this.requestSerial) return;
      console.error('[ReportsView] Catálogo:', err);
      if (body) body.innerHTML = `<tr><td colspan="7" class="rc-empty">${this.esc(err.message || 'No se pudieron cargar los periodos.')}</td></tr>`;
    }
  },

  esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  },

  date(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('es-BO', { timeZone: 'America/La_Paz', dateStyle: 'short', timeStyle: 'short' }) : '—';
  },

  renderTabs() {
    document.querySelectorAll('.rc-tab').forEach(tab => {
      const active = tab.dataset.kind === this.kind;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      const due = (this.catalog?.[tab.dataset.kind] || []).filter(item => item.status === 'PENDIENTE').length;
      const badge = tab.querySelector('.rc-tab-badge');
      if (badge) { badge.textContent = due; badge.hidden = !due; }
    });
  },

  renderTable() {
    const body = document.getElementById('rc-table-body');
    const list = this.catalog?.[this.kind] || [];
    const counts = { GENERADO: 0, PENDIENTE: 0, EN_CURSO: 0 };
    list.forEach(item => { counts[item.status] = (counts[item.status] || 0) + 1; });
    const summary = document.getElementById('rc-summary');
    if (!this.catalog) {
      if (summary) summary.innerHTML = '';
      if (body) body.innerHTML = '<tr><td colspan="7" class="rc-empty">Elige el tipo y el centro y presiona <strong>Ver periodos</strong>.</td></tr>';
      return;
    }
    if (summary) summary.innerHTML = Object.entries(this.STATUS).map(([key, s]) => `<span class="rc-status ${s.cls}"><i class="fa-solid ${s.icon}"></i> ${counts[key]} ${s.label.toLowerCase()}${counts[key] === 1 ? '' : 's'}</span>`).join('');
    if (!body) return;
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="7" class="rc-empty">No hay periodos con inventarios para estos filtros.</td></tr>';
      return;
    }
    const fmt = window.ReportCenterDocument.fmt;
    body.innerHTML = list.map(item => {
      const s = this.STATUS[item.status];
      const detail = this.kind === 'INDIVIDUAL'
        ? `${this.esc(item.center)} · ${this.esc(window.InventoryTypeLabel?.title?.(item.inventoryType) || item.inventoryType || '')}${item.lines ? ` · ${fmt(item.lines, 'int')} líneas` : ''}`
        : `${fmt(item.inventories, 'int')} inventarios${item.open ? ` · ${item.open} abiertos` : ''}${item.centers ? ` · ${item.centers.length} centros` : ''}`;
      const last = item.last ? `${this.date(item.last.generatedAt)}<small>${this.esc(item.last.generatedBy)}${item.last.generations > 1 ? ` · ${item.last.generations} veces` : ''}</small>` : '—';
      const action = item.status === 'GENERADO' ? 'Regenerar' : 'Generar';
      return `<tr>
        <td><strong>${this.esc(item.label)}</strong>${this.kind === 'INDIVIDUAL' ? `<small>${this.date(item.date)}</small>` : ''}</td>
        <td>${detail}</td>
        <td><span class="rc-status ${s.cls}"><i class="fa-solid ${s.icon}"></i> ${s.label}</span></td>
        <td class="rc-last">${last}</td>
        <td class="num">${item.last ? fmt(item.last.kpis?.eriUnits, 'pct') : '—'}</td>
        <td class="num">${item.last ? `${fmt(item.last.kpis?.shortageCost, 'bs')}<small>${fmt(item.last.kpis?.surplusCost, 'bs')}</small>` : '—'}</td>
        <td><button type="button" class="btn ${item.status === 'GENERADO' ? 'btn-secondary' : 'btn-primary'} btn-sm" data-generate="${this.esc(item.ref)}"><i class="fa-solid fa-file-pdf"></i> ${action}</button></td>
      </tr>`;
    }).join('');
  },

  async loadLog() {
    const body = document.getElementById('rc-log-body');
    if (!body) return;
    try {
      const { log } = await window.API.getReportLog({ center: this.filters().center });
      const fmt = window.ReportCenterDocument.fmt;
      const kinds = { INDIVIDUAL: 'Individual', SEMANAL: 'Semanal', MENSUAL: 'Mensual', ANUAL: 'Anual' };
      body.innerHTML = (log || []).slice(0, 30).map(entry => `<tr>
        <td>${this.date(entry.generatedAt)}</td><td>${kinds[entry.kind] || entry.kind}</td><td>${this.esc(entry.label)}${entry.kind === 'MENSUAL' && entry.inventoryIds?.length ? `<small>${entry.inventoryIds.length} inventarios seleccionados</small>` : ''}</td>
        <td>${this.esc(entry.center === 'TODOS' ? 'Todos' : entry.center)} · ${this.esc(window.ReportCenterDocument.TYPE_LABELS[entry.type] || entry.type)}</td>
        <td class="num">${fmt(entry.kpis?.eriUnits, 'pct')}</td><td class="num">${fmt(entry.kpis?.shortageCost, 'bs')}<small>${fmt(entry.kpis?.surplusCost, 'bs')}</small></td><td>${this.esc(entry.generatedBy)}</td>
      </tr>`).join('') || '<tr><td colspan="7" class="rc-empty">Todavía no se generó ningún informe.</td></tr>';
    } catch (err) {
      body.innerHTML = `<tr><td colspan="7" class="rc-empty">${this.esc(err.message || 'No se pudo leer el historial.')}</td></tr>`;
    }
  },

  async openMonthlySelection(ref) {
    if (this.busy) return;
    this.busy = true;
    const endWait = window.DeerLoader?.show('Cargando inventarios del mes...');
    try {
      const { type, center } = this.filters();
      const data = await window.API.getMonthlyReport({ month: ref, type, center, inventoryId: 'TODOS', includeExcluded: true, listOnly: true });
      const options = [...new Map((data.current?.availableInventories || [])
        .filter(inv => !String(inv.id || inv.inventoryId || '').startsWith('REC-'))
        .map(inv => [String(inv.id || inv.inventoryId || ''), inv])
        .filter(([id]) => !!id)).values()];
      if (!options.length) {
        window.Toast?.warning('No hay inventarios disponibles para ese mes y esos filtros.');
        return;
      }
      this.monthlySelection = { ref, options };
      const list = document.getElementById('monthly-inventory-select-list');
      if (!list) return;
      const description = document.getElementById('monthly-inventory-select-description');
      if (description) description.textContent = `Mes ${ref} · ${type === 'TODOS' ? 'Todos los tipos' : (window.InventoryTypeLabel?.title?.(type) || type)} · ${center === 'TODOS' ? 'Todos los centros' : center}. Marca los inventarios que formarán parte del informe.`;
      list.innerHTML = options.map((inv, index) => {
        const id = String(inv.id || inv.inventoryId || '');
        const title = inv.inventoryName || inv.name || id;
        const status = ['REVISADO', 'FINALIZADO', 'COMPLETO', 'CERRADO', 'ARCHIVADO'].includes(String(inv.status || '').toUpperCase()) || inv.isHistory ? 'Cerrado' : 'En curso';
        const details = [inv.center, window.InventoryTypeLabel?.title?.(inv.type) || inv.type, status].filter(Boolean).join(' · ');
        const sourceWarning = !['valid', 'not_requested'].includes(inv.sourceValidation?.status) ? ' · revisar fuente' : '';
        return `<label style="display:flex; align-items:flex-start; gap:0.65rem; padding:0.65rem 0.25rem; border-bottom:1px solid var(--border-glass); cursor:pointer;">
          <input type="checkbox" value="${this.esc(id)}" checked style="margin-top:0.2rem;">
          <span style="min-width:0;"><strong style="display:block; overflow-wrap:anywhere;">${this.esc(title)}</strong><small style="display:block; color:var(--text-muted);">${this.esc(details)}${this.esc(sourceWarning)}</small></span>
        </label>`;
      }).join('');
      this.updateMonthlySelectionCount();
      window.ModalHelper?.open('modal-monthly-inventory-select');
    } catch (err) {
      console.error('[ReportsView] Inventarios mensuales:', err);
      window.Toast?.danger(err.message || 'No se pudieron cargar los inventarios del mes.');
    } finally {
      endWait?.();
      this.busy = false;
    }
  },

  updateMonthlySelectionCount() {
    const list = document.getElementById('monthly-inventory-select-list');
    const count = list?.querySelectorAll('input[type="checkbox"]:checked').length || 0;
    const label = document.getElementById('monthly-inventory-select-count');
    if (label) label.textContent = `${count} inventario${count === 1 ? '' : 's'} seleccionado${count === 1 ? '' : 's'}`;
  },

  async generate(ref, inventoryIds = null) {
    if (this.kind === 'MENSUAL' && !Array.isArray(inventoryIds)) return this.openMonthlySelection(ref);
    if (this.busy) return;
    this.busy = true;
    const kind = this.kind;
    const endWait = window.DeerLoader?.show(kind === 'ANUAL' ? 'Preparando el informe anual, mes por mes...' : 'Preparando el informe...');
    try {
      const { report } = await window.API.buildReport({ kind, ref, ...this.filters(), ...(kind === 'MENSUAL' ? { inventoryIds: JSON.stringify(inventoryIds) } : {}) });
      if (!report.kpis.sourcesComplete) window.Toast?.warning('Hay archivos sin validar: quedaron fuera del cálculo.');
      this.report = report;
      this.open(report);
      await window.API.logReport({ kind: report.kind, ref: report.ref, label: report.label, type: report.type, center: report.center, inventoryIds: report.inventoryIds, kpis: report.kpis })
        .catch(err => console.warn('[ReportsView] Registro:', err));
      window.Toast?.success('Informe generado');
      this.load();
    } catch (err) {
      console.error('[ReportsView] Generar:', err);
      window.Toast?.danger(err.message || 'No se pudo generar el informe.');
    } finally {
      endWait?.();
      this.busy = false;
    }
  },

  open(report) {
    const modal = window.MetricsReportModal;
    modal.init();
    modal.currentInventory = report.selectedInventory || { id: `${report.kind}-${report.ref}`, name: report.label, center: report.center, type: report.type };
    modal.currentMetrics = report.metrics;
    modal.currentMonthly = null;
    modal.currentFileName = `${window.ReportCenterDocument.fileName(report)}.pdf`;
    window.ModalHelper?.open('modal-metrics-report');
    this.toggleExcel(true);
    const title = document.getElementById('report-modal-title');
    const subtitle = document.getElementById('report-modal-subtitle');
    if (title) title.textContent = `${window.ReportCenterDocument.KIND_LABELS[report.kind]} · ${report.label}`;
    if (subtitle) subtitle.textContent = `${report.centerName} · ${window.ReportCenterDocument.TYPE_LABELS[report.type] || report.type}${report.kind === 'MENSUAL' && report.inventoryIds?.length ? ` · ${report.inventoryIds.length} inventarios seleccionados` : ''}`;
    const container = document.getElementById('report-printable-area');
    if (!container) return;
    container.innerHTML = window.ReportCenterDocument.render(report);
    window.ManagementReport?.paginate(container);
    window.ManagementReport?.bindInteractions?.(container);
  },

  toggleExcel(visible) {
    const button = document.getElementById('btn-report-download-xlsx');
    if (button) button.hidden = !visible;
    if (!visible && window.MetricsReportModal) window.MetricsReportModal.currentFileName = null;
  },

  downloadExcel() {
    if (!this.report) return;
    if (typeof XLSX === 'undefined') {
      window.Toast?.danger('El generador de Excel no está disponible.');
      return;
    }
    const book = XLSX.utils.book_new();
    Object.entries(window.ReportCenterDocument.workbook(this.report)).forEach(([name, rows]) => {
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Sin_datos: '' }]), name.slice(0, 31));
    });
    XLSX.writeFile(book, `${window.ReportCenterDocument.fileName(this.report)}.xlsx`);
  }
};
