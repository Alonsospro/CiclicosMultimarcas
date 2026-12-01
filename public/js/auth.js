// Authentication and Session State Manager
window.Auth = {
  currentUser: null,
  token: null,
  sessionVersion: 0,

  init() {
    this.currentUser = null;
    this.token = localStorage.getItem(window.AppConfig.storageTokenKey);
    const storedUser = localStorage.getItem(window.AppConfig.storageUserKey);
    if (storedUser) {
      try {
        this.currentUser = JSON.parse(storedUser);
      } catch (e) {
        this.currentUser = null;
      }
    }
  },

  async checkSession() {
    if (!this.token) {
      this.logout(false);
      return false;
    }

    const version = this.sessionVersion;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await window.API.getMe({ signal: controller.signal });
      if (version !== this.sessionVersion) return false;
      if (res && res.user) {
        this.currentUser = res.user;
        localStorage.setItem(window.AppConfig.storageUserKey, JSON.stringify(res.user));
        this.updateUI();
        return true;
      }
    } catch (e) {
      if (version !== this.sessionVersion) return false;
      // Only logout if explicitly unauthorized (token expired/invalid)
      if (e.status === 401 || e.status === 403) {
        this.logout(false);
        return false;
      }
      // If temporary network error but we have the stored session, preserve it
      if (this.currentUser && this.token) {
        this.updateUI();
        return true;
      }
      this.logout(false);
      return false;
    } finally {
      clearTimeout(timeout);
    }
    this.logout(false);
    return false;
  },

  async login(username, password) {
    const res = await window.API.login(username, password);
    this.sessionVersion++;
    this.token = res.token;
    this.currentUser = res.user;
    localStorage.setItem(window.AppConfig.storageTokenKey, res.token);
    localStorage.setItem(window.AppConfig.storageUserKey, JSON.stringify(res.user));
    this.updateUI();
    return res.user;
  },

  logout(showToast = true) {
    this.sessionVersion++;
    this.token = null;
    this.currentUser = null;
    localStorage.removeItem(window.AppConfig.storageTokenKey);
    localStorage.removeItem(window.AppConfig.storageUserKey);

    if (window.InventoryView) {
      window.InventoryView.openRequestId = (window.InventoryView.openRequestId || 0) + 1;
      window.InventoryView.currentInventory = null;
    }
    window.ModalHelper?.closeAll();

    document.getElementById('main-navbar').style.display = 'none';
    window.Router.navigate('login');

    if (showToast) {
      window.Toast.info('Sesión finalizada.');
    }
  },

  updateUI() {
    if (!this.currentUser) return;

    const nav = document.getElementById('main-navbar');
    nav.style.display = 'flex';

    const centerLabel = this.currentUser.centerName
      ? `${this.currentUser.center} - ${this.currentUser.centerName}`
      : this.currentUser.center;
    const roleLabel = this.currentUser.cargo || this.currentUser.role;

    const displayName = this.currentUser.displayName || this.currentUser.username;
    const fullRoleStr = `${roleLabel} • ${centerLabel}`;

    const navNameEl = document.getElementById('nav-user-name');
    if (navNameEl) navNameEl.textContent = displayName;
    const navRoleEl = document.getElementById('nav-user-role');
    if (navRoleEl) navRoleEl.textContent = fullRoleStr;

    const dropNameEl = document.getElementById('dropdown-user-name');
    if (dropNameEl) dropNameEl.textContent = displayName;
    const dropRoleEl = document.getElementById('dropdown-user-role');
    if (dropRoleEl) dropRoleEl.textContent = fullRoleStr;

    const initials = displayName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0])
      .join('')
      .toUpperCase() || 'U';
    const avatarEl = document.getElementById('user-avatar-initials');
    if (avatarEl) avatarEl.textContent = initials;

    const role = this.currentUser.role;
    const isSuperadmin = !!this.currentUser.isSuperadmin;
    const isAlonso = this.isAlonso();
    const canCreateInv = this.canCreateInventory();
    const isAdmin = role === 'ADMIN' || isSuperadmin;

    // Toggle role-specific navigation buttons
    document.querySelectorAll('.role-admin-only').forEach(el => {
      el.style.display = isAdmin ? '' : 'none';
    });

    document.querySelectorAll('.role-encargado-admin').forEach(el => {
      el.style.display = (isAdmin || role === 'ENCARGADO') ? '' : 'none';
    });

    document.querySelectorAll('.role-superadmin-alonso-only').forEach(el => {
      el.style.display = (isAlonso || this.canManageUsers()) ? '' : 'none';
    });

    document.querySelectorAll('.role-snapshot-admin-only').forEach(el => {
      el.style.display = this.canDeleteSnapshots() ? '' : 'none';
    });

    const isAlonsoSuperadmin = this.isSuperadminAlonso();
    document.querySelectorAll('.role-alonso-only').forEach(el => {
      el.style.display = isAlonsoSuperadmin ? '' : 'none';
    });
    if (isAlonsoSuperadmin) window.FirestoreUsageIndicator?.load();

    document.querySelectorAll('.role-progress-only').forEach(el => {
      el.style.display = this.canViewProgress() ? '' : 'none';
    });

    document.querySelectorAll('.role-inventory-creator-only').forEach(el => {
      el.style.display = canCreateInv ? '' : 'none';
    });

    const isBulkCreator = this.isBulkCreator();
    document.querySelectorAll('.role-bulk-creator-only').forEach(el => {
      el.style.display = isBulkCreator ? '' : 'none';
    });

    const invSubtitle = document.getElementById('inv-header-subtitle');
    if (invSubtitle) {
      if (role === 'AUXILIAR') {
        invSubtitle.textContent = `Inventarios asignados a su usuario (${centerLabel})`;
      } else {
        invSubtitle.textContent = 'Listado de inventarios según centro y permisos';
      }
    }

    // For Auxiliares and Encargados, lock / constrain center dropdowns to their own center
    if (!isAdmin) {
      const userCenter = this.currentUser.center;
      const centerDropdowns = ['filter-inv-center', 'filter-dash-center', 'dash-filter-center', 'filter-just-center', 'filter-assign-center', 'barrido-select-center'];
      centerDropdowns.forEach(id => {
        const select = document.getElementById(id);
        if (select) {
          select.value = userCenter;
          select.disabled = true;
          select.title = `Bloqueado a su centro asignado (${userCenter})`;
        }
      });
    }

    if (window.BarridoView && typeof window.BarridoView.updateCenterAccess === 'function') {
      window.BarridoView.updateCenterAccess();
    }
  },

  hasRole(allowedRoles = []) {
    if (!this.currentUser) return false;
    if (this.currentUser.isSuperadmin || this.currentUser.role === 'ADMIN') return true;
    return allowedRoles.includes(this.currentUser.role);
  },

  isAlonso() {
    if (!this.currentUser) return false;
    const u = String(this.currentUser.username || '').toLowerCase().trim();
    const d = String(this.currentUser.displayName || '').toLowerCase().trim();
    const email = String(this.currentUser.email || '').toLowerCase().trim();
    return u === 'alonso' || d.includes('alonso') || email === 'alonsospro@gmail.com' || (this.currentUser.isSuperadmin && (u === 'alonso' || d.includes('alonso'))) || this.currentUser.clave === 'ADM';
  },

  // Only the account whose username is Alonso; the server applies the same rule.
  isExactAlonso() {
    return String(this.currentUser?.username || '').trim().toLowerCase() === 'alonso';
  },

  isSuperadminAlonso() {
    if (!this.currentUser) return false;
    return this.isAlonso() || this.currentUser.isSuperadmin === true;
  },

  canViewProgress() {
    if (!this.currentUser) return false;
    if (this.isSuperadminAlonso()) return true;
    const u = String(this.currentUser.username || '').toLowerCase().trim();
    return u === 'jcarlos' || u === 'juancarlos' || u === 'juan carlos' || this.currentUser.clave === 'JCS';
  },

  canCreateInventory() {
    if (!this.currentUser) return false;
    if (this.isAlonso()) return true;
    if (this.currentUser.permissions && typeof this.currentUser.permissions.createInventory === 'boolean') {
      return this.currentUser.permissions.createInventory;
    }
    if (this.currentUser.role === 'ADMIN' || this.currentUser.role === 'ENCARGADO') return true;
    const u = String(this.currentUser.username || '').toLowerCase().trim();
    const d = String(this.currentUser.displayName || '').toLowerCase().trim();
    return u === 'jcarlos' || u === 'absael' || d.includes('juan carlos') || d.includes('absael') || this.currentUser.clave === 'JCS' || this.currentUser.clave === 'ABS';
  },

  isBulkCreator() {
    if (!this.currentUser) return false;
    if (this.isAlonso()) return true;
    const u = String(this.currentUser.username || '').toLowerCase().trim();
    const d = String(this.currentUser.displayName || '').toLowerCase().trim();
    const c = String(this.currentUser.clave || '').toUpperCase().trim();
    return u === 'jcarlos' || u === 'juancarlos' || u === 'juan carlos' || d.includes('juan carlos') || c === 'JCS' ||
           u === 'absael' || d.includes('absael') || c === 'ABS' ||
           u === 'alonso' || d.includes('alonso') || c === 'ADM' ||
           (this.currentUser.isSuperadmin);
  },

  canManageUsers() {
    if (!this.currentUser) return false;
    if (this.isAlonso()) return true;
    const u = String(this.currentUser.username || '').toLowerCase().trim();
    const d = String(this.currentUser.displayName || '').toLowerCase().trim();
    if (u === 'jcarlos' || u === 'juancarlos' || u === 'juan carlos' || u === 'absael' ||
        d.includes('juan carlos') || d.includes('absael') || this.currentUser.clave === 'JCS' || this.currentUser.clave === 'ABS') {
      return true;
    }
    return this.currentUser.permissions && this.currentUser.permissions.manageUsers === true;
  },

  canDeleteSnapshots() {
    if (!this.currentUser) return false;
    if (this.isAlonso()) return true;
    const u = String(this.currentUser.username || '').toLowerCase().trim();
    const d = String(this.currentUser.displayName || '').toLowerCase().trim();
    if (u === 'jcarlos' || u === 'juancarlos' || u === 'juan carlos' || u === 'absael' ||
        d.includes('juan carlos') || d.includes('absael') || this.currentUser.clave === 'JCS' || this.currentUser.clave === 'ABS') {
      return true;
    }
    return this.currentUser.permissions && this.currentUser.permissions.deleteSnapshots === true;
  },

  hasPermission(permKey) {
    if (!this.currentUser) return false;
    if (this.isAlonso()) return true;
    if (this.currentUser.permissions && this.currentUser.permissions[permKey] !== undefined) {
      return !!this.currentUser.permissions[permKey];
    }
    return this.currentUser.role === 'ADMIN';
  },

  isSameCenter(centerA, centerB) {
    if (!centerA || !centerB) return false;
    const a = String(centerA).trim().toLowerCase();
    const b = String(centerB).trim().toLowerCase();
    if (a === 'global' || b === 'global') return true;
    if (a === b) return true;

    // Check warnes / 1120 aliases
    const isWarnesA = a === '1120' || a.includes('warnes') || a.includes('km 14') || a.includes('volvo');
    const isWarnesB = b === '1120' || b.includes('warnes') || b.includes('km 14') || b.includes('volvo');
    if (isWarnesA && isWarnesB) return true;

    // Direct code extraction or containment
    const codeA = a.match(/\b\d{4}\b/)?.[0];
    const codeB = b.match(/\b\d{4}\b/)?.[0];
    if (codeA && codeB && codeA === codeB) return true;

    return a.includes(b) || b.includes(a);
  }
};
