let adminDetailModal = null;
let assignModal = null;
let addUserModal = null;
let addDepartmentModal = null;

let cachedDepartments = [];
let cachedMaintenanceStaff = [];
let cachedComplaints = [];

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth('admin');
  if (!user) return;

  adminDetailModal = new bootstrap.Modal(document.getElementById('adminDetailModal'));
  assignModal = new bootstrap.Modal(document.getElementById('assignModal'));
  addUserModal = new bootstrap.Modal(document.getElementById('addUserModal'));
  addDepartmentModal = new bootstrap.Modal(document.getElementById('addDepartmentModal'));

  await refreshAllAdminData();

  document.getElementById('markAllReadBtn').addEventListener('click', () => {
    markAllNotificationsRead(openAdminComplaintDetails);
  });

  // Complaint filters
  document.getElementById('refreshComplaintsBtn').addEventListener('click', refreshAllAdminData);
  document.getElementById('filterStatus').addEventListener('change', loadAdminComplaints);
  document.getElementById('filterPriority').addEventListener('change', loadAdminComplaints);
  document.getElementById('filterDepartment').addEventListener('change', loadAdminComplaints);
  document.getElementById('filterSearch').addEventListener('input', debounce(loadAdminComplaints, 300));

  // Filter staff list when department changes inside Assign modal
  document.getElementById('assignDepartment').addEventListener('change', (e) => {
    populateAssignStaffOptions(Number(e.target.value));
  });

  // Toggle department dropdown in Add User modal
  document.getElementById('newUserRole').addEventListener('change', (e) => {
    const deptWrap = document.getElementById('newUserDeptWrap');
    deptWrap.classList.toggle('d-none', e.target.value !== 'maintenance');
  });

  document.getElementById('userRoleFilter').addEventListener('change', loadUsers);

  document.getElementById('assignForm').addEventListener('submit', handleAssignSubmit);
  document.getElementById('addUserForm').addEventListener('submit', handleAddUser);
  document.getElementById('addDepartmentForm').addEventListener('submit', handleAddDepartment);

  document.getElementById('addUserModal').addEventListener('show.bs.modal', () => {
    document.getElementById('addUserAlert').innerHTML = '';
  });
  document.getElementById('addDepartmentModal').addEventListener('show.bs.modal', () => {
    document.getElementById('addDeptAlert').innerHTML = '';
  });
});

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

async function refreshAllAdminData() {
  await Promise.all([
    loadDepartments(),
    loadMaintenanceStaff(),
    loadAdminComplaints(),
    loadReports(),
    loadUsers(),
    loadNotifications(openAdminComplaintDetails)
  ]);
}

async function loadDepartments() {
  try {
    const res = await apiRequest('/api/admin/departments');
    cachedDepartments = res.departments || [];

    const filterSelect = document.getElementById('filterDepartment');
    const assignSelect = document.getElementById('assignDepartment');
    const newUserSelect = document.getElementById('newUserDepartment');

    const currentFilter = filterSelect.value;
    filterSelect.innerHTML =
      '<option value="">All Depts</option>' +
      cachedDepartments.map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');
    filterSelect.value = currentFilter;

    const deptOptions =
      '<option value="">-- Select Department --</option>' +
      cachedDepartments.map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');

    assignSelect.innerHTML = deptOptions;
    newUserSelect.innerHTML = deptOptions;

    const tbody = document.getElementById('adminDepartmentsBody');
    if (cachedDepartments.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-4">No departments found.</td></tr>';
    } else {
      tbody.innerHTML = cachedDepartments
        .map(
          (d) => `
        <tr>
          <td class="fw-semibold">${escapeHtml(d.name)}</td>
          <td class="small text-muted">${escapeHtml(d.description || '-')}</td>
          <td><span class="badge bg-info-subtle text-info-emphasis">${d.staff_count}</span></td>
          <td><span class="badge bg-secondary-subtle text-secondary-emphasis">${d.complaint_count}</span></td>
        </tr>`
        )
        .join('');
    }
  } catch (err) {
    showAlert('adminAlert', err.message, 'danger');
  }
}

async function loadMaintenanceStaff() {
  try {
    const res = await apiRequest('/api/admin/users?role=maintenance&active=true');
    cachedMaintenanceStaff = res.users || [];
  } catch (err) {
    console.error('Failed to load maintenance staff:', err);
  }
}

function populateAssignStaffOptions(departmentId, selectedStaffId = '') {
  const staffSelect = document.getElementById('assignStaff');
  const matching = departmentId
    ? cachedMaintenanceStaff.filter((s) => Number(s.department_id) === Number(departmentId))
    : cachedMaintenanceStaff;
  const others = departmentId
    ? cachedMaintenanceStaff.filter((s) => Number(s.department_id) !== Number(departmentId))
    : [];

  let html = '<option value="">-- Select Maintenance Staff --</option>';

  if (matching.length > 0) {
    html += matching
      .map(
        (s) =>
          `<option value="${s.id}">${escapeHtml(s.full_name)} (${escapeHtml(s.department_name || 'General')})</option>`
      )
      .join('');
  }

  if (others.length > 0) {
    html += `<optgroup label="Other Departments">`;
    html += others
      .map(
        (s) =>
          `<option value="${s.id}">${escapeHtml(s.full_name)} (${escapeHtml(s.department_name || 'Unassigned')})</option>`
      )
      .join('');
    html += '</optgroup>';
  }

  staffSelect.innerHTML = html;
  if (selectedStaffId) {
    staffSelect.value = String(selectedStaffId);
  }
}

async function loadAdminComplaints() {
  const tbody = document.getElementById('adminComplaintsBody');
  const params = new URLSearchParams();

  const status = document.getElementById('filterStatus').value;
  const priority = document.getElementById('filterPriority').value;
  const departmentId = document.getElementById('filterDepartment').value;
  const search = document.getElementById('filterSearch').value.trim();

  if (status) params.append('status', status);
  if (priority) params.append('priority', priority);
  if (departmentId) params.append('department_id', departmentId);
  if (search) params.append('search', search);

  try {
    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await apiRequest(`/api/admin/complaints${query}`);
    cachedComplaints = res.complaints || [];

    if (cachedComplaints.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="text-center text-muted py-4">No complaints match your filters.</td></tr>';
      return;
    }

    tbody.innerHTML = cachedComplaints
      .map((c) => {
        const effectivePriority = c.final_priority || c.suggested_priority;
        const priorityNote = c.final_priority
          ? '<div class="text-success" style="font-size:0.7rem;">Reviewed</div>'
          : '<div class="text-muted" style="font-size:0.7rem;">Suggested</div>';

        const canAssign = c.status === 'Pending' || c.status === 'Assigned';
        const deptStaffText = c.assigned_staff_name
          ? `<div class="small fw-semibold">${escapeHtml(c.assigned_staff_name)}</div>
             <div class="text-muted" style="font-size:0.75rem;">${escapeHtml(c.department_name || '')}</div>`
          : `<span class="text-muted small">${escapeHtml(c.department_name || 'Unassigned')}</span>`;

        return `
        <tr>
          <td class="fw-semibold text-primary small">${escapeHtml(c.ticket_number)}</td>
          <td>
            <div class="fw-semibold">${escapeHtml(c.title)}</div>
            <div class="text-muted small"><i class="bi bi-geo-alt me-1"></i>${escapeHtml(c.location)}</div>
          </td>
          <td>
            <div class="small fw-semibold">${escapeHtml(c.submitted_by_name)}</div>
            <div class="text-muted" style="font-size:0.75rem;">${escapeHtml(c.category_name)}</div>
          </td>
          <td>
            ${renderPriorityBadge(effectivePriority)}
            ${priorityNote}
          </td>
          <td>${renderStatusBadge(c.status)}</td>
          <td>${deptStaffText}</td>
          <td class="small text-muted">${formatDate(c.created_at)}</td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-outline-secondary me-1" onclick="openAdminComplaintDetails(${c.id})">
              <i class="bi bi-eye"></i>
            </button>
            ${
              canAssign
                ? `<button type="button" class="btn btn-sm btn-primary" onclick="openAssignModal(${c.id})">
                    <i class="bi bi-person-check me-1"></i>${c.status === 'Pending' ? 'Assign' : 'Reassign'}
                   </button>`
                : ''
            }
          </td>
        </tr>`;
      })
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-4">${escapeHtml(err.message)}</td></tr>`;
  }
}

function openAssignModal(complaintId) {
  const c = cachedComplaints.find((item) => item.id === complaintId);
  if (!c) return;

  document.getElementById('assignModalAlert').innerHTML = '';
  document.getElementById('assignComplaintId').value = c.id;
  document.getElementById('assignTicketSummary').textContent = `${c.ticket_number} — ${c.title}`;
  document.getElementById('assignSuggestedPriority').textContent = c.suggested_priority;
  document.getElementById('assignFinalPriority').value = c.final_priority || c.suggested_priority;
  document.getElementById('assignRemarks').value = '';

  const deptSelect = document.getElementById('assignDepartment');
  deptSelect.value = c.department_id ? String(c.department_id) : '';
  populateAssignStaffOptions(c.department_id || '', c.assigned_to || '');

  assignModal.show();
}

async function handleAssignSubmit(e) {
  e.preventDefault();
  const complaintId = document.getElementById('assignComplaintId').value;
  const final_priority = document.getElementById('assignFinalPriority').value;
  const department_id = Number(document.getElementById('assignDepartment').value);
  const assigned_to = Number(document.getElementById('assignStaff').value);
  const remarks = document.getElementById('assignRemarks').value.trim();

  if (!department_id || !assigned_to) {
    showAlert('assignModalAlert', 'Please select both a department and maintenance staff.', 'warning');
    return;
  }

  const btn = document.getElementById('assignSubmitBtn');
  btn.disabled = true;
  btn.textContent = 'Assigning...';

  try {
    const res = await apiRequest(`/api/admin/complaints/${complaintId}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ final_priority, department_id, assigned_to, remarks })
    });
    assignModal.hide();
    showAlert('adminAlert', res.message, 'success');
    await refreshAllAdminData();
  } catch (err) {
    showAlert('assignModalAlert', err.message, 'danger');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save & Mark Assigned';
  }
}

async function openAdminComplaintDetails(complaintId) {
  const titleEl = document.getElementById('detailModalTitle');
  const subtitleEl = document.getElementById('detailModalSubtitle');
  const bodyEl = document.getElementById('detailModalBody');

  titleEl.textContent = 'Loading...';
  subtitleEl.textContent = '';
  bodyEl.innerHTML = '<div class="text-center py-4"><div class="spinner-border text-primary"></div></div>';
  adminDetailModal.show();

  try {
    const res = await apiRequest(`/api/complaints/${complaintId}`);
    const c = res.complaint;
    const updates = res.updates || [];
    const feedback = res.feedback;

    titleEl.textContent = `${c.ticket_number} — ${c.title}`;
    subtitleEl.textContent = `Submitted by ${c.submitted_by_name} (${c.submitted_by_email}) on ${formatDate(c.created_at)}`;

    let html = `
      <div class="row g-3 mb-3">
        <div class="col-sm-4">
          <div class="small text-muted">Status</div>
          <div>${renderStatusBadge(c.status)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Category</div>
          <div class="fw-semibold">${escapeHtml(c.category_name)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Location</div>
          <div class="fw-semibold">${escapeHtml(c.location)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Suggested Priority</div>
          <div>${renderPriorityBadge(c.suggested_priority)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Final Priority</div>
          <div>${c.final_priority ? renderPriorityBadge(c.final_priority) : '<span class="text-muted small">Not set</span>'}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Assigned To</div>
          <div class="fw-semibold small">${c.assigned_staff_name ? `${escapeHtml(c.assigned_staff_name)} (${escapeHtml(c.department_name || '')})` : 'Unassigned'}</div>
        </div>
        <div class="col-12">
          <div class="small text-muted">Description</div>
          <div class="p-2 bg-light rounded border small">${escapeHtml(c.description)}</div>
        </div>
      </div>
    `;

    if (c.status !== 'Closed') {
      const currentPriority = c.final_priority || c.suggested_priority;
      html += `
        <div class="border rounded p-2 bg-light mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div class="small fw-semibold">Quick Priority Review:</div>
          <div class="d-flex gap-2 align-items-center">
            <select id="quickPrioritySelect" class="form-select form-select-sm" style="width: 130px;">
              <option value="Low" ${currentPriority === 'Low' ? 'selected' : ''}>Low</option>
              <option value="Medium" ${currentPriority === 'Medium' ? 'selected' : ''}>Medium</option>
              <option value="High" ${currentPriority === 'High' ? 'selected' : ''}>High</option>
            </select>
            <button type="button" class="btn btn-sm btn-outline-primary" onclick="saveQuickPriority(${c.id})">Update Priority</button>
          </div>
        </div>
      `;
    }

    if (c.image_path) {
      html += `
        <div class="mb-3">
          <div class="small text-muted mb-1">Attached Image</div>
          <a href="${escapeHtml(c.image_path)}" target="_blank" rel="noopener">
            <img src="${escapeHtml(c.image_path)}" alt="Complaint Attachment" class="complaint-thumb" />
          </a>
        </div>
      `;
    }

    if (feedback) {
      html += `
        <div class="border rounded p-2 bg-light mb-3 small">
          <strong>Student / Staff Feedback:</strong>
          <span class="badge bg-warning text-dark ms-1">${feedback.rating} / 5</span>
          ${feedback.comments ? `<span class="ms-2 text-muted">"${escapeHtml(feedback.comments)}"</span>` : ''}
        </div>
      `;
    }

    html += `<h6 class="fw-bold small text-secondary text-uppercase mt-3 mb-2">Status History &amp; Remarks</h6>`;
    if (updates.length === 0) {
      html += '<p class="text-muted small">No status updates yet.</p>';
    } else {
      html += '<ul class="list-group list-group-flush border rounded-3">';
      html += updates
        .map(
          (u) => `
        <li class="list-group-item py-2">
          <div class="d-flex justify-content-between align-items-center">
            <div>${renderStatusBadge(u.new_status)} <span class="small fw-semibold ms-1">${escapeHtml(u.updated_by_name)}</span></div>
            <span class="text-muted" style="font-size: 0.75rem;">${formatDate(u.created_at)}</span>
          </div>
          ${u.remarks ? `<div class="small text-muted mt-1">${escapeHtml(u.remarks)}</div>` : ''}
        </li>`
        )
        .join('');
      html += '</ul>';
    }

    bodyEl.innerHTML = html;
  } catch (err) {
    bodyEl.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message)}</div>`;
  }
}

async function saveQuickPriority(complaintId) {
  const final_priority = document.getElementById('quickPrioritySelect').value;
  try {
    const res = await apiRequest(`/api/admin/complaints/${complaintId}/priority`, {
      method: 'PATCH',
      body: JSON.stringify({ final_priority })
    });
    showAlert('adminAlert', res.message, 'success');
    await Promise.all([loadAdminComplaints(), loadReports(), openAdminComplaintDetails(complaintId)]);
  } catch (err) {
    showAlert('adminAlert', err.message, 'danger');
  }
}

async function loadReports() {
  try {
    const res = await apiRequest('/api/admin/reports');
    const s = res.summary || {};
    const total = Number(s.total_complaints) || 0;
    const pending = Number(s.pending_count) || 0;
    const assigned = Number(s.assigned_count) || 0;
    const inProgress = Number(s.in_progress_count) || 0;
    const resolved = Number(s.resolved_count) || 0;
    const closed = Number(s.closed_count) || 0;

    document.getElementById('kpiTotal').textContent = total;
    document.getElementById('kpiPending').textContent = pending;
    document.getElementById('kpiActive').textContent = assigned + inProgress;
    document.getElementById('kpiCompleted').textContent = resolved + closed;
    document.getElementById('kpiRating').textContent = s.avg_rating ? `${s.avg_rating} / 5` : 'N/A';

    // Status breakdown
    const statusItems = [
      { label: 'Pending', count: pending, color: 'bg-warning' },
      { label: 'Assigned', count: assigned, color: 'bg-primary' },
      { label: 'In Progress', count: inProgress, color: 'bg-info' },
      { label: 'Resolved', count: resolved, color: 'bg-success' },
      { label: 'Closed', count: closed, color: 'bg-secondary' }
    ];
    document.getElementById('reportStatusWrap').innerHTML = statusItems
      .map((item) => {
        const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        return `
          <div class="mb-2">
            <div class="d-flex justify-content-between small mb-1">
              <span>${item.label}</span>
              <span class="fw-semibold">${item.count} (${pct}%)</span>
            </div>
            <div class="progress" style="height: 8px;">
              <div class="progress-bar ${item.color}" style="width: ${pct}%"></div>
            </div>
          </div>`;
      })
      .join('');

    // Priority breakdown
    const priorityMap = Object.fromEntries((res.by_priority || []).map((p) => [p.priority, Number(p.count)]));
    const priorityItems = [
      { label: 'High', count: priorityMap.High || 0, color: 'bg-danger' },
      { label: 'Medium', count: priorityMap.Medium || 0, color: 'bg-warning' },
      { label: 'Low', count: priorityMap.Low || 0, color: 'bg-success' }
    ];
    document.getElementById('reportPriorityWrap').innerHTML = priorityItems
      .map((item) => {
        const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        return `
          <div class="mb-2">
            <div class="d-flex justify-content-between small mb-1">
              <span>${item.label} Priority</span>
              <span class="fw-semibold">${item.count} (${pct}%)</span>
            </div>
            <div class="progress" style="height: 8px;">
              <div class="progress-bar ${item.color}" style="width: ${pct}%"></div>
            </div>
          </div>`;
      })
      .join('');

    // Department performance table
    document.getElementById('reportDepartmentWrap').innerHTML = `
      <div class="table-responsive">
        <table class="table table-sm mb-0 small">
          <thead class="table-light">
            <tr><th>Department</th><th>Total</th><th>Open</th><th>Resolved/Closed</th></tr>
          </thead>
          <tbody>
            ${(res.by_department || [])
              .map(
                (d) => `
              <tr>
                <td class="fw-semibold">${escapeHtml(d.department_name)}</td>
                <td>${d.total_count}</td>
                <td>${d.open_count || 0}</td>
                <td>${d.completed_count || 0}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;

    // Staff workload table
    const staffRows = res.staff_workload || [];
    document.getElementById('reportStaffWrap').innerHTML =
      staffRows.length === 0
        ? '<p class="text-muted small mb-0">No active maintenance staff.</p>'
        : `
      <div class="table-responsive">
        <table class="table table-sm mb-0 small">
          <thead class="table-light">
            <tr><th>Staff Member</th><th>Department</th><th>Active</th><th>Completed</th></tr>
          </thead>
          <tbody>
            ${staffRows
              .map(
                (st) => `
              <tr>
                <td class="fw-semibold">${escapeHtml(st.full_name)}</td>
                <td>${escapeHtml(st.department_name || '-')}</td>
                <td>${st.active_tasks || 0}</td>
                <td>${st.completed_tasks || 0}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;

    // Category breakdown
    document.getElementById('reportCategoryWrap').innerHTML = `
      <div class="row g-2">
        ${(res.by_category || [])
          .map(
            (cat) => `
          <div class="col-sm-6 col-md-3">
            <div class="border rounded p-2 bg-light d-flex justify-content-between align-items-center small">
              <span>${escapeHtml(cat.category_name)}</span>
              <span class="badge bg-primary">${cat.count}</span>
            </div>
          </div>`
          )
          .join('')}
      </div>`;
  } catch (err) {
    console.error('Failed to load reports:', err);
  }
}

async function loadUsers() {
  const tbody = document.getElementById('adminUsersBody');
  const roleFilter = document.getElementById('userRoleFilter').value;
  const query = roleFilter ? `?role=${encodeURIComponent(roleFilter)}` : '';

  try {
    const res = await apiRequest(`/api/admin/users${query}`);
    const users = res.users || [];

    if (users.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">No users found.</td></tr>';
      return;
    }

    tbody.innerHTML = users
      .map(
        (u) => `
      <tr>
        <td class="fw-semibold">${escapeHtml(u.full_name)}</td>
        <td class="small">${escapeHtml(u.email)}</td>
        <td><span class="badge bg-secondary-subtle text-dark">${escapeHtml(formatRoleLabel(u.role))}</span></td>
        <td class="small">${escapeHtml(u.department_name || '-')}</td>
        <td class="small">${escapeHtml(u.campus_id || '-')}</td>
        <td>
          ${
            u.is_active
              ? '<span class="badge bg-success-subtle text-success">Active</span>'
              : '<span class="badge bg-danger-subtle text-danger">Inactive</span>'
          }
        </td>
        <td class="text-end">
          <button type="button"
            class="btn btn-sm ${u.is_active ? 'btn-outline-danger' : 'btn-outline-success'}"
            onclick="toggleUserActive(${u.id}, ${!u.is_active})">
            ${u.is_active ? 'Deactivate' : 'Activate'}
          </button>
        </td>
      </tr>`
      )
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function toggleUserActive(userId, makeActive) {
  try {
    const res = await apiRequest(`/api/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: makeActive })
    });
    showAlert('adminAlert', res.message, 'success');
    await Promise.all([loadUsers(), loadMaintenanceStaff(), loadReports()]);
  } catch (err) {
    showAlert('adminAlert', err.message, 'danger');
  }
}

async function handleAddUser(e) {
  e.preventDefault();
  const full_name = document.getElementById('newUserName').value.trim();
  const email = document.getElementById('newUserEmail').value.trim();
  const role = document.getElementById('newUserRole').value;
  const department_id = document.getElementById('newUserDepartment').value;
  const campus_id = document.getElementById('newUserCampusId').value.trim();
  const phone = document.getElementById('newUserPhone').value.trim();
  const password = document.getElementById('newUserPassword').value;

  try {
    const res = await apiRequest('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        full_name,
        email,
        role,
        department_id: role === 'maintenance' ? Number(department_id) : null,
        campus_id,
        phone,
        password
      })
    });
    document.getElementById('addUserForm').reset();
    document.getElementById('newUserDeptWrap').classList.remove('d-none');
    addUserModal.hide();
    showAlert('adminAlert', res.message, 'success');
    await Promise.all([loadUsers(), loadMaintenanceStaff(), loadDepartments(), loadReports()]);
  } catch (err) {
    showAlert('addUserAlert', err.message, 'danger');
  }
}

async function handleAddDepartment(e) {
  e.preventDefault();
  const name = document.getElementById('newDeptName').value.trim();
  const description = document.getElementById('newDeptDescription').value.trim();

  try {
    const res = await apiRequest('/api/admin/departments', {
      method: 'POST',
      body: JSON.stringify({ name, description })
    });
    document.getElementById('addDepartmentForm').reset();
    addDepartmentModal.hide();
    showAlert('adminAlert', res.message, 'success');
    await Promise.all([loadDepartments(), loadReports()]);
  } catch (err) {
    showAlert('addDeptAlert', err.message, 'danger');
  }
}
