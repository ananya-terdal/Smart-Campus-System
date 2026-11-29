const TOKEN_KEY = 'scms_token';
const USER_KEY = 'scms_user';

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getUser() {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function setAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function getDashboardPath(role) {
  switch (role) {
    case 'admin':
      return '/admin-dashboard.html';
    case 'maintenance':
      return '/staff-dashboard.html';
    case 'student_staff':
    default:
      return '/student-dashboard.html';
  }
}

function formatRoleLabel(role) {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'maintenance':
      return 'Maintenance Staff';
    case 'student_staff':
      return 'Student / Staff';
    default:
      return role;
  }
}

function logout() {
  clearAuth();
  window.location.href = '/index.html';
}

/**
 * Wrapper around fetch() that attaches the JWT token and parses JSON cleanly.
 */
async function apiRequest(url, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };

  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({
    success: false,
    message: 'Unexpected server response.'
  }));

  if (response.status === 401) {
    // Only auto-redirect if user was trying to access a protected route
    if (token && !url.includes('/api/auth/login')) {
      clearAuth();
      window.location.href = '/index.html';
    }
    throw new Error(data.message || 'Session expired. Please log in again.');
  }

  if (!response.ok) {
    throw new Error(data.message || 'Request failed.');
  }

  return data;
}

/**
 * Protects dashboard pages by verifying the token with /api/auth/me
 * and redirecting users if their role does not match the current dashboard.
 */
async function requireAuth(expectedRole) {
  const token = getToken();
  if (!token) {
    window.location.href = '/index.html';
    return null;
  }

  try {
    const res = await apiRequest('/api/auth/me');
    const user = res.user;
    localStorage.setItem(USER_KEY, JSON.stringify(user));

    if (expectedRole && user.role !== expectedRole) {
      window.location.href = getDashboardPath(user.role);
      return null;
    }

    const nameEl = document.getElementById('navUserName');
    const roleEl = document.getElementById('navUserRole');
    if (nameEl) nameEl.textContent = user.full_name;
    if (roleEl) roleEl.textContent = formatRoleLabel(user.role);

    return user;
  } catch {
    clearAuth();
    window.location.href = '/index.html';
    return null;
  }
}

function escapeHtml(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showAlert(containerId, message, type = 'danger') {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = `
    <div class="alert alert-${type} alert-dismissible fade show py-2 small" role="alert">
      ${escapeHtml(message)}
      <button type="button" class="btn-close btn-sm" data-bs-dismiss="alert" aria-label="Close"></button>
    </div>
  `;
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  return new Date(dateStr).toLocaleString();
}

function renderStatusBadge(status) {
  const safeClass = `status-${String(status || '').replace(/\s+/g, '-')}`;
  return `<span class="badge-status ${safeClass}">${escapeHtml(status)}</span>`;
}

function renderPriorityBadge(priority) {
  if (!priority) return '<span class="text-muted small">-</span>';
  return `<span class="badge priority-${escapeHtml(priority)}">${escapeHtml(priority)}</span>`;
}

/**
 * Loads notifications into a navbar dropdown and updates the unread badge.
 */
async function loadNotifications(onSelectComplaint) {
  const badgeEl = document.getElementById('notifBadge');
  const listEl = document.getElementById('notifList');
  if (!listEl) return;

  try {
    const res = await apiRequest('/api/notifications');
    const unread = res.unread_count || 0;

    if (badgeEl) {
      badgeEl.textContent = unread > 99 ? '99+' : unread;
      badgeEl.classList.toggle('d-none', unread === 0);
    }

    if (!res.notifications || res.notifications.length === 0) {
      listEl.innerHTML = '<div class="p-3 text-center text-muted small">No notifications yet.</div>';
      return;
    }

    listEl.innerHTML = res.notifications
      .map(
        (n) => `
      <button type="button"
        class="list-group-item list-group-item-action py-2 px-3 border-bottom ${n.is_read ? '' : 'bg-light fw-semibold'}"
        data-notif-id="${n.id}"
        data-complaint-id="${n.complaint_id || ''}">
        <div class="d-flex justify-content-between align-items-start gap-2">
          <div class="small text-dark">${escapeHtml(n.title)}</div>
          ${n.is_read ? '' : '<span class="badge bg-primary rounded-pill">New</span>'}
        </div>
        <div class="text-muted small fw-normal mt-1">${escapeHtml(n.message)}</div>
        <div class="text-secondary mt-1" style="font-size: 0.72rem;">${formatDate(n.created_at)}</div>
      </button>
    `
      )
      .join('');

    listEl.querySelectorAll('[data-notif-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const notifId = btn.getAttribute('data-notif-id');
        const complaintId = btn.getAttribute('data-complaint-id');
        try {
          await apiRequest(`/api/notifications/${notifId}/read`, { method: 'PATCH' });
          await loadNotifications(onSelectComplaint);
          if (complaintId && typeof onSelectComplaint === 'function') {
            onSelectComplaint(Number(complaintId));
          }
        } catch (err) {
          console.error(err);
        }
      });
    });
  } catch (err) {
    console.error('Failed to load notifications:', err);
  }
}

async function markAllNotificationsRead(onSelectComplaint) {
  try {
    await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
    await loadNotifications(onSelectComplaint);
  } catch (err) {
    console.error('Failed to mark notifications read:', err);
  }
}
