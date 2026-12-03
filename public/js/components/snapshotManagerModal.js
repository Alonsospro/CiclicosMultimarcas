// Modal Component: Snapshot Manager (Exclusive to Alonso)
window.SnapshotManagerModal = {
  snapshots: [],
  selectedFileIds: new Set(),
  initialized: false,
  searchQuery: '',

  init() {
    if (this.initialized) return;
    this.initialized = true;
    window.openSnapshotManagerModal = () => this.open();
    const tbody = document.getElementById('tbody-manage-snapshots');
    tbody?.addEventListener('change', event => {
      const input = event.target.closest('[data-snapshot-select]');
      if (!input) return;
      const item = this.snapshots[Number(input.dataset.snapshotSelect)];
      const id = String(item?.fileId || item?.inventoryId || '');
      if (!id) return;
      if (input.checked) this.selectedFileIds.add(id);
      else this.selectedFileIds.delete(id);
      input.closest('tr')?.classList.toggle('snapshot-row-selected', input.checked);
      this.updateSelectionControls();
    });
    document.getElementById('select-all-snapshots')?.addEventListener('change', event => {
      const visibleIndexes = [...(document.getElementById('tbody-manage-snapshots')?.querySelectorAll('tr[id^="snap-row-"]') || [])]
        .filter(row => !row.hidden)
        .map(row => Number(row.id.replace('snap-row-', '')));
      if (event.target.checked) {
        visibleIndexes.forEach(index => {
          const item = this.snapshots[index];
          const id = String(item.fileId || item.inventoryId || '');
          if (id) this.selectedFileIds.add(id);
        });
      } else {
        visibleIndexes.forEach(index => {
          const item = this.snapshots[index];
          this.selectedFileIds.delete(String(item?.fileId || item?.inventoryId || ''));
        });
      }
      this.renderSelectionState();
    });
    document.getElementById('btn-delete-selected-snapshots')?.addEventListener('click', () => this.deleteSelectedSnapshots());
    document.getElementById('btn-close-snapshot-manager')?.addEventListener('click', () => this.close());
    document.getElementById('snapshot-search-input')?.addEventListener('input', event => {
      this.searchQuery = event.target.value || '';
      this.filterSnapshots();
    });
  },

  open() {
    if (!window.Auth || (!window.Auth.isAlonso() && !window.Auth.canDeleteSnapshots())) {
      window.Toast.danger('Acceso denegado: Esta función requiere permisos de administración de snapshots.');
      return;
    }
    window.Router.navigate('snapshots');
  },

  close() {
    window.Router.navigate('inventories');
  },

  esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  },

  async loadSnapshots() {
    const tbody = document.getElementById('tbody-manage-snapshots');
    const badgeCount = document.getElementById('badge-snapshots-count');
    if (!tbody) return;
    tbody.onclick = event => {
      const button = event.target.closest('[data-snapshot-index]');
      if (!button) return;
      const item = this.snapshots[Number(button.dataset.snapshotIndex)];
      if (item) this.deleteSnapshot(item.fileId, item.fileName, item.inventoryId);
    };

    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; padding: 2rem; color: var(--text-muted);">
          Cargando listado de snapshots históricos...
        </td>
      </tr>
    `;

    try {
      const res = await window.API.getHistory();
      const list = res.history || [];
      this.snapshots = list;
      this.selectedFileIds.clear();

      if (badgeCount) {
        badgeCount.textContent = `${list.length} snapshot(s)`;
      }
      this.updateSelectionControls();

      if (list.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" style="text-align:center; padding: 2.5rem; color: var(--text-muted);">
              <i class="fa-solid fa-shield-halved" style="font-size: 2rem; color: #10b981; margin-bottom: 0.5rem; display: block; opacity: 0.8;"></i>
              <p style="margin: 0; font-size: 0.95rem; font-weight: 600; color: var(--text-main);">No existen snapshots registrados actualmente.</p>
              <small style="color: var(--text-muted); display: block; margin-top: 0.25rem;">
                Todos los snapshots previos han sido depurados o aún no se han finalizado nuevos inventarios.
              </small>
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = list.map((item, idx) => {
        const inventoryId = item.inventoryId || 'Código no registrado';
        const fileId = item.fileId || 'ID no registrado';
        const createdAt = item.createdAt || item.creationDate || '';
        const createdDate = createdAt && Number.isFinite(new Date(createdAt).getTime())
          ? new Intl.DateTimeFormat('es-BO', { timeZone: 'America/La_Paz', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(createdAt))
          : 'Fecha no registrada';
        const closedDate = item.closedAt && Number.isFinite(new Date(item.closedAt).getTime())
          ? new Intl.DateTimeFormat('es-BO', { timeZone: 'America/La_Paz', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.closedAt))
          : 'sin fecha';
        const searchText = [inventoryId, fileId, item.center, window.InventoryTypeLabel?.label(item.type) ?? item.type, createdDate]
          .filter(Boolean).join(' ');

        return `
          <tr id="snap-row-${idx}" data-snapshot-search="${this.esc(searchText)}">
            <td style="text-align:center;"><input type="checkbox" data-snapshot-select="${idx}" aria-label="Seleccionar snapshot ${this.esc(inventoryId)}"></td>
            <td>
              <strong style="color: var(--text-main); font-family: monospace;">${this.esc(inventoryId)}</strong>
              <small style="color: var(--text-muted); font-family: monospace; font-size: 0.72rem; display: block; overflow-wrap:anywhere;">Drive ID: ${this.esc(fileId)}</small>
            </td>
            <td><span class="badge badge-info">${this.esc(item.center || 'Centro no registrado')}</span></td>
            <td><span class="badge badge-neutral">${this.esc(window.InventoryTypeLabel?.label(item.type) ?? item.type ?? 'Tipo no registrado')}</span></td>
            <td><small style="color: var(--text-muted);">${this.esc(createdDate)}</small><small style="color: var(--text-main); display: block;">Cerrado: ${this.esc(closedDate)}${item.totalItems ? ` · ${this.esc(item.totalItems)} líneas` : ''}</small></td>
            <td style="text-align: right;">
              <button type="button" class="btn btn-danger btn-sm" data-snapshot-index="${idx}"
                title="Eliminar snapshot y depurar datos de cálculo (Exclusivo Alonso)"
                style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.5); color: #f87171; padding: 0.35rem 0.65rem;">
                <i class="fa-solid fa-trash-can"></i> Borrar
              </button>
            </td>
          </tr>
        `;
      }).join('');
      this.filterSnapshots();
      this.updateSelectionControls();
    } catch (err) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center; padding: 2rem; color: var(--danger);">
            <i class="fa-solid fa-circle-exclamation" style="margin-right: 0.4rem;"></i>
            Error al consultar snapshots: ${this.esc(err.message)}
          </td>
        </tr>
      `;
    }
  },

  updateSelectionControls() {
    const countLabel = document.getElementById('snapshot-selection-count');
    const deleteButton = document.getElementById('btn-delete-selected-snapshots');
    const selectAll = document.getElementById('select-all-snapshots');
    const visibleRows = [...(document.getElementById('tbody-manage-snapshots')?.querySelectorAll('tr[id^="snap-row-"]') || [])]
      .filter(row => !row.hidden);
    const visibleIds = visibleRows.map(row => {
      const item = this.snapshots[Number(row.id.replace('snap-row-', ''))];
      return String(item?.fileId || item?.inventoryId || '');
    }).filter(Boolean);
    const selectedVisible = visibleIds.filter(id => this.selectedFileIds.has(id)).length;
    if (countLabel) countLabel.textContent = `${this.selectedFileIds.size} seleccionado${this.selectedFileIds.size === 1 ? '' : 's'}`;
    if (deleteButton) deleteButton.disabled = this.selectedFileIds.size === 0;
    if (selectAll) {
      selectAll.checked = visibleIds.length > 0 && selectedVisible === visibleIds.length;
      selectAll.indeterminate = selectedVisible > 0 && selectedVisible < visibleIds.length;
    }
  },

  filterSnapshots() {
    const tbody = document.getElementById('tbody-manage-snapshots');
    if (!tbody) return;
    const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-BO').trim();
    const query = normalize(this.searchQuery);
    const rows = [...tbody.querySelectorAll('tr[id^="snap-row-"]')];
    let visibleCount = 0;
    rows.forEach(row => {
      const matches = !query || normalize(row.dataset.snapshotSearch).includes(query);
      row.hidden = !matches;
      if (matches) visibleCount++;
    });
    let emptyRow = tbody.querySelector('[data-search-empty]');
    if (!emptyRow && rows.length) {
      emptyRow = document.createElement('tr');
      emptyRow.dataset.searchEmpty = 'true';
      emptyRow.innerHTML = '<td colspan="6" style="text-align:center; padding:1.5rem; color:var(--text-muted);">No hay snapshots que coincidan con la búsqueda.</td>';
      tbody.appendChild(emptyRow);
    }
    if (emptyRow) emptyRow.hidden = rows.length === 0 || visibleCount > 0;
    const resultsCount = document.getElementById('snapshot-search-results-count');
    if (resultsCount) resultsCount.textContent = query ? `${visibleCount} resultado${visibleCount === 1 ? '' : 's'}` : '';
    this.updateSelectionControls();
  },

  renderSelectionState() {
    document.querySelectorAll('[data-snapshot-select]').forEach(input => {
      const item = this.snapshots[Number(input.dataset.snapshotSelect)];
      const selected = this.selectedFileIds.has(String(item?.fileId || item?.inventoryId || ''));
      input.checked = selected;
      input.closest('tr')?.classList.toggle('snapshot-row-selected', selected);
    });
    this.updateSelectionControls();
  },

  async deleteSelectedSnapshots() {
    if (!window.Auth || (!window.Auth.isAlonso() && !window.Auth.canDeleteSnapshots())) {
      window.Toast?.danger('Acceso denegado: Requiere permisos autorizados para borrar snapshots.');
      return;
    }
    const selected = this.snapshots.filter(item => this.selectedFileIds.has(String(item.fileId || item.inventoryId || '')));
    if (!selected.length) return;
    // One deletion per file: two copies of the same inventory are two files.
    const targets = [...new Map(selected.map(item => [String(item.fileId || item.inventoryId), item])).values()];
    const identifiers = targets.map(item => [item.inventoryId, item.fileName].filter(Boolean).join(' · ') || item.fileId).join('\n');
    if (!confirm(`¿Eliminar definitivamente ${targets.length} snapshot(s)?\n\n${identifiers}\n\nSolo esos archivos se quitan del historial y de las métricas. No se borran de Google Drive y desde la app no se puede deshacer.`)) return;

    const deleteButton = document.getElementById('btn-delete-selected-snapshots');
    if (deleteButton) deleteButton.disabled = true;
    let removed = 0;
    const failures = [];
    try {
      for (const item of targets) {
        try {
          await window.API.deleteSnapshot(item.fileId, {
            fileName: item.fileName,
            inventoryId: item.inventoryId,
            reason: 'Borrado desde la selección múltiple de snapshots'
          });
          removed++;
        } catch (err) {
          failures.push(`${item.inventoryId || item.fileId}: ${err.message || 'error'}`);
        }
      }
      try { localStorage.removeItem('nibol_cached_history'); } catch (_) {}
      await this.loadSnapshots();
      if (removed && window.HistoryView?.loadHistory) window.HistoryView.loadHistory();
      if (removed) { window.DashboardView?.reset?.(); window.ReportsView?.reset?.(); window.ProgressView?.reset?.(); }
      if (failures.length) window.Toast?.warning(`Se completaron ${removed} eliminaciones. No se pudieron completar ${failures.length}: ${failures.join(' · ')}`);
      else window.Toast?.success(`Se completaron ${removed} eliminaciones de snapshots seleccionados.`);
    } catch (err) {
      window.Toast?.danger(err.message || 'No se pudo completar la eliminación múltiple.');
    } finally {
      this.updateSelectionControls();
    }
  },

  async deleteSnapshot(fileId, fileName, inventoryId) {
    if (!window.Auth || (!window.Auth.isAlonso() && !window.Auth.canDeleteSnapshots())) {
      window.Toast.danger('Acceso denegado: Requiere permisos autorizados para borrar snapshots.');
      return;
    }

    const confirmed = confirm(
      `¿Está completamente seguro de eliminar el snapshot "${fileName || fileId}"?\n\n` +
      `Esta acción:\n` +
      `1. Quita solo este archivo del historial y de las métricas.\n` +
      `2. Mantiene los demás cierres, incluso los del mismo inventario.\n` +
      `3. No borra el archivo de Google Drive. Desde la app no se puede deshacer.`
    );
    if (!confirmed) return;

    try {
      window.Toast.info('Eliminando snapshot y depurando cálculos consolidados...');
      
      const res = await window.API.deleteSnapshot(fileId, {
        fileName,
        inventoryId,
        reason: 'Borrado definitivo desde el panel de administración'
      });

      // Clear local storage cache
      try {
        localStorage.removeItem('nibol_cached_history');
      } catch (_) {}

      window.Toast.success(res.message || 'Snapshot quitado del historial y de las métricas.');

      // Refresh snapshot table
      await this.loadSnapshots();

      // Refresh History View if available
      if (window.HistoryView && typeof window.HistoryView.loadHistory === 'function') {
        window.HistoryView.loadHistory();
      }

      // The report on screen is outdated; it is read again when the user asks for it.
      window.DashboardView?.reset?.();
      window.ReportsView?.reset?.(); window.ProgressView?.reset?.();
    } catch (err) {
      console.error('[SnapshotManagerModal] Error deleting snapshot:', err);
      window.Toast.danger(err.message || 'Error al eliminar snapshot');
    }
  },

  async purgeAndRecalculate() {
    if (!window.Auth || (!window.Auth.isAlonso() && !window.Auth.canDeleteSnapshots())) {
      window.Toast.danger('Acceso denegado: Requiere permisos de administración de snapshots para ejecutar esta depuración.');
      return;
    }

    const btn = document.getElementById('btn-purge-recalc-snapshots');
    if (btn) btn.disabled = true;

    try {
      window.Toast.info('Depurando caché de cálculos y recalculando métricas consolidadas...');
      
      await window.API.recalculateDashboardMetrics({
        type: 'TODOS',
        center: 'TODOS',
        inventoryId: 'TODOS',
        period: 'TODO'
      });

      // Clear local cache
      try {
        localStorage.removeItem('nibol_cached_history');
      } catch (_) {}

      window.Toast.success('Consolidados recalculados y métricas depuradas con éxito.');
      await this.loadSnapshots();

      if (window.HistoryView && typeof window.HistoryView.loadHistory === 'function') {
        window.HistoryView.loadHistory();
      }
      window.DashboardView?.reset?.();
      window.ReportsView?.reset?.(); window.ProgressView?.reset?.();
    } catch (err) {
      window.Toast.danger('Error al recalcular consolidados: ' + err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  }
};

window.DeerLoader?.track(window.SnapshotManagerModal, 'loadSnapshots', 'Cargando listado de snapshots históricos...', 'tbody-manage-snapshots');
document.addEventListener('DOMContentLoaded', () => {
  window.SnapshotManagerModal.init();
});
