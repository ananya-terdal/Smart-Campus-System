let staffDetailModal = null;

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth('maintenance');
  if (!user) return;

  const welcomeEl = document.getElementById('staffWelcomeName');
  if (welcomeEl) welcomeEl.textContent = user.full_name;

  const deptBadge = document.getElementById('navUserDept');
  if (deptBadge && user.department_name) {
    deptBadge.textContent = user.department_name;
    deptBadge.classList.remove('d-none');
  }

  staffDetailModal = new bootstrap.Modal(document.getElementById('staffDetailModal'));

  await Promise.all([
    loadAssignedComplaints(),
    loadNotifications(openStaffComplaintDetails)
  ]);

  document.getElementById('markAllReadBtn').addEventListener('click', () => {
    markAllNotificationsRead(openStaffComplaintDetails);
  });

  document.getElementById('staffRefreshBtn').addEventListener('click', () => {
    loadAssignedComplaints();
    loadNotifications(openStaffComplaintDetails);
  });

  document.getElementById('staffStatusFilter').addEventListener('change', loadAssignedComplaints);
  document.getElementById('staffSearchInput').addEventListener('input', debounce(loadAssignedComplaints, 300));
});

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

async function loadAssignedComplaints() {
  const tbody = document.getElementById('staffComplaintsBody');
  const status = document.getElementById('staffStatusFilter').value;
  const search = document.getElementById('staffSearchInput').value.trim();

  const params = new URLSearchParams();
  if (status) params.append('status', status);
  if (search) params.append('search', search);

  try {
    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await apiRequest(`/api/staff/complaints${query}`);

    const stats = res.stats || {};
    document.getElementById('statTotal').textContent = stats.total_assigned || 0;
    document.getElementById('statPendingWork').textContent = stats.pending_work || 0;
    document.getElementById('statInProgress').textContent = stats.in_progress_count || 0;
    document.getElementById('statResolved').textContent = stats.resolved_count || 0;

    const complaints = res.complaints || [];
    if (complaints.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="text-center text-muted py-4">
            No assigned complaints found.
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = complaints
      .map((c) => {
        const effectivePriority = c.final_priority || c.suggested_priority;
        return `
        <tr>
          <td class="fw-semibold text-primary small">${escapeHtml(c.ticket_number)}</td>
          <td>
            <div class="fw-semibold">${escapeHtml(c.title)}</div>
            <div class="text-muted small"><i class="bi bi-geo-alt me-1"></i>${escapeHtml(c.location)}</div>
          </td>
          <td class="small">${escapeHtml(c.category_name)}</td>
          <td>${renderPriorityBadge(effectivePriority)}</td>
          <td class="small">${escapeHtml(c.department_name || '-')}</td>
          <td>${renderStatusBadge(c.status)}</td>
          <td class="small text-muted">${formatDate(c.updated_at)}</td>
          <td class="text-end">
            <button type="button" class="btn btn-sm btn-outline-primary" onclick="openStaffComplaintDetails(${c.id})">
              <i class="bi bi-eye me-1"></i>View Details
            </button>
          </td>
        </tr>`;
      })
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-4">${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderStaffStepper(currentStatus) {
  const steps = ['Pending', 'Assigned', 'In Progress', 'Resolved', 'Closed'];
  const currentIdx = steps.indexOf(currentStatus);

  return `
    <div class="d-flex flex-wrap justify-content-between gap-2 bg-light p-3 rounded-3 border mb-3">
      ${steps
        .map((step, idx) => {
          const isReached = idx <= currentIdx;
          const badgeClass = isReached ? 'bg-primary text-white' : 'bg-white text-muted border';
          return `
            <div class="text-center flex-fill">
              <div class="badge ${badgeClass} rounded-pill px-2 py-1 mb-1">${idx + 1}. ${step}</div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

async function openStaffComplaintDetails(complaintId) {
  const titleEl = document.getElementById('staffModalTitle');
  const subtitleEl = document.getElementById('staffModalSubtitle');
  const bodyEl = document.getElementById('staffModalBody');

  titleEl.textContent = 'Loading...';
  subtitleEl.textContent = '';
  bodyEl.innerHTML = '<div class="text-center py-4"><div class="spinner-border text-primary"></div></div>';
  staffDetailModal.show();

  try {
    const res = await apiRequest(`/api/staff/complaints/${complaintId}`);
    const c = res.complaint;
    const updates = res.updates || [];
    const feedback = res.feedback;

    titleEl.textContent = `${c.ticket_number} — ${c.title}`;
    subtitleEl.textContent = `Submitted on ${formatDate(c.created_at)}`;

    let html = renderStaffStepper(c.status);

    html += `
      <div class="row g-3 mb-3">
        <div class="col-sm-4">
          <div class="small text-muted">Current Status</div>
          <div>${renderStatusBadge(c.status)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Category</div>
          <div class="fw-semibold">${escapeHtml(c.category_name)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Department</div>
          <div class="fw-semibold">${escapeHtml(c.department_name || '-')}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Location</div>
          <div class="fw-semibold">${escapeHtml(c.location)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Priority</div>
          <div>${renderPriorityBadge(c.final_priority || c.suggested_priority)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Reported By</div>
          <div class="small fw-semibold">${escapeHtml(c.submitted_by_name)}</div>
          <div class="text-muted" style="font-size: 0.75rem;">
            ${escapeHtml(c.submitted_by_email)}
            ${c.submitted_by_campus_id ? ` | ${escapeHtml(c.submitted_by_campus_id)}` : ''}
            ${c.submitted_by_phone ? ` | ${escapeHtml(c.submitted_by_phone)}` : ''}
          </div>
        </div>
        <div class="col-12">
          <div class="small text-muted">Description</div>
          <div class="p-2 bg-light rounded border small">${escapeHtml(c.description)}</div>
        </div>
      </div>
    `;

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

    // Status update section based on allowed transitions
    if (c.status === 'Assigned' || c.status === 'In Progress') {
      const nextStatus = c.status === 'Assigned' ? 'In Progress' : 'Resolved';
      const btnClass = nextStatus === 'In Progress' ? 'btn-primary' : 'btn-success';
      const btnIcon = nextStatus === 'In Progress' ? 'bi-play-circle' : 'bi-check2-circle';

      html += `
        <div class="border rounded-3 p-3 bg-light mb-3">
          <h6 class="fw-bold mb-1">Update Work Status</h6>
          <p class="small text-muted mb-2">
            ${
              nextStatus === 'In Progress'
                ? 'Start working on this complaint to move it from Assigned to In Progress.'
                : 'Mark this complaint as Resolved once the repair or service is complete. Only the Student / Staff submitter can confirm and close it.'
            }
          </p>
          <div id="staffStatusAlert"></div>
          <div class="mb-2">
            <label for="staffRemarksInput" class="form-label small fw-semibold">Remarks</label>
            <textarea id="staffRemarksInput" class="form-control form-control-sm" rows="2" placeholder="Add inspection findings, action taken, or resolution notes..."></textarea>
          </div>
          <button type="button" id="staffUpdateStatusBtn" class="btn ${btnClass} btn-sm fw-semibold" onclick="submitStatusUpdate(${c.id}, '${nextStatus}')">
            <i class="bi ${btnIcon} me-1"></i>Mark as ${nextStatus}
          </button>
        </div>
      `;
    } else if (c.status === 'Resolved') {
      html += `
        <div class="alert alert-success py-2 small mb-3">
          <i class="bi bi-check-circle me-1"></i>
          You have marked this complaint as <strong>Resolved</strong>. Waiting for Student / Staff confirmation to close it.
        </div>
      `;
    } else if (c.status === 'Closed') {
      html += `
        <div class="alert alert-secondary py-2 small mb-3">
          <i class="bi bi-lock me-1"></i>
          Resolution has been confirmed and this complaint is <strong>Closed</strong>.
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
      html += '<p class="text-muted small">No status updates recorded yet.</p>';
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

async function submitStatusUpdate(complaintId, nextStatus) {
  const btn = document.getElementById('staffUpdateStatusBtn');
  const remarks = document.getElementById('staffRemarksInput').value.trim();

  btn.disabled = true;
  btn.textContent = 'Updating...';

  try {
    const res = await apiRequest(`/api/staff/complaints/${complaintId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus, remarks })
    });

    showAlert('staffAlert', res.message, 'success');
    await Promise.all([
      loadAssignedComplaints(),
      loadNotifications(openStaffComplaintDetails),
      openStaffComplaintDetails(complaintId)
    ]);
  } catch (err) {
    showAlert('staffStatusAlert', err.message, 'danger');
    btn.disabled = false;
    btn.textContent = `Mark as ${nextStatus}`;
  }
}
