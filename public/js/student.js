let detailModal = null;

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth('student_staff');
  if (!user) return;

  detailModal = new bootstrap.Modal(document.getElementById('complaintDetailModal'));

  await Promise.all([
    loadCategories(),
    loadMyComplaints(),
    loadNotifications(openComplaintDetails)
  ]);

  document.getElementById('markAllReadBtn').addEventListener('click', () => {
    markAllNotificationsRead(openComplaintDetails);
  });

  document.getElementById('refreshBtn').addEventListener('click', () => {
    loadMyComplaints();
    loadNotifications(openComplaintDetails);
  });

  document.getElementById('statusFilter').addEventListener('change', loadMyComplaints);
  document.getElementById('searchInput').addEventListener('input', debounce(loadMyComplaints, 300));

  // Image preview on file pick
  const imageInput = document.getElementById('complaintImage');
  imageInput.addEventListener('change', () => {
    const file = imageInput.files[0];
    const previewWrap = document.getElementById('imagePreviewWrap');
    const previewImg = document.getElementById('imagePreview');

    if (!file) {
      previewWrap.classList.add('d-none');
      previewImg.src = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      previewWrap.classList.remove('d-none');
    };
    reader.readAsDataURL(file);
  });

  // Handle Complaint Submission
  document.getElementById('complaintForm').addEventListener('submit', handleComplaintSubmit);
});

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

async function loadCategories() {
  const select = document.getElementById('complaintCategory');
  try {
    const res = await apiRequest('/api/complaints/categories');
    if (!res.categories || res.categories.length === 0) {
      select.innerHTML = '<option value="">No categories available</option>';
      return;
    }
    select.innerHTML =
      '<option value="">-- Select Category --</option>' +
      res.categories
        .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
        .join('');
  } catch (err) {
    select.innerHTML = '<option value="">Failed to load categories</option>';
    showAlert('submitAlert', err.message, 'danger');
  }
}

async function handleComplaintSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('submitComplaintBtn');

  const title = document.getElementById('complaintTitle').value.trim();
  const categoryId = document.getElementById('complaintCategory').value;
  const location = document.getElementById('complaintLocation').value.trim();
  const priority = document.getElementById('complaintPriority').value;
  const description = document.getElementById('complaintDescription').value.trim();
  const imageFile = document.getElementById('complaintImage').files[0];

  if (!title || !categoryId || !location || !description) {
    showAlert('submitAlert', 'Please fill in all required fields.', 'warning');
    return;
  }

  const formData = new FormData();
  formData.append('title', title);
  formData.append('category_id', categoryId);
  formData.append('location', location);
  formData.append('suggested_priority', priority);
  formData.append('description', description);
  if (imageFile) {
    formData.append('image', imageFile);
  }

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Submitting...';

  try {
    const res = await apiRequest('/api/complaints', {
      method: 'POST',
      body: formData
    });

    document.getElementById('complaintForm').reset();
    document.getElementById('imagePreviewWrap').classList.add('d-none');
    document.getElementById('submitAlert').innerHTML = '';
    showAlert('dashboardAlert', res.message, 'success');

    // Switch back to My Complaints tab and refresh
    const historyTab = bootstrap.Tab.getOrCreateInstance(document.getElementById('history-tab'));
    historyTab.show();

    await Promise.all([loadMyComplaints(), loadNotifications(openComplaintDetails)]);
  } catch (err) {
    showAlert('submitAlert', err.message, 'danger');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="bi bi-send me-1"></i>Submit Complaint';
  }
}

async function loadMyComplaints() {
  const tbody = document.getElementById('complaintsTableBody');
  const status = document.getElementById('statusFilter').value;
  const search = document.getElementById('searchInput').value.trim();

  const params = new URLSearchParams();
  if (status) params.append('status', status);
  if (search) params.append('search', search);

  try {
    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await apiRequest(`/api/complaints/my${query}`);
    const list = res.complaints || [];

    // Update KPI cards only when unfiltered (or fetch unfiltered counts if needed)
    if (!status && !search) {
      updateStats(list);
    }

    if (list.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="text-center text-muted py-4">
            No complaints found. Click <strong>Submit New Complaint</strong> to report an issue.
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = list
      .map((c) => {
        const displayPriority = c.final_priority || c.suggested_priority;
        const staffText = c.assigned_staff_name
          ? escapeHtml(c.assigned_staff_name)
          : '<span class="text-muted">Unassigned</span>';

        return `
        <tr>
          <td class="fw-semibold text-primary small">${escapeHtml(c.ticket_number)}</td>
          <td>
            <div class="fw-semibold">${escapeHtml(c.title)}</div>
            <div class="text-muted small"><i class="bi bi-geo-alt me-1"></i>${escapeHtml(c.location)}</div>
          </td>
          <td class="small">${escapeHtml(c.category_name)}</td>
          <td>${renderPriorityBadge(displayPriority)}</td>
          <td>${renderStatusBadge(c.status)}</td>
          <td class="small">${staffText}</td>
          <td class="small text-muted">${formatDate(c.created_at)}</td>
          <td class="text-end">
            <button type="button" class="btn btn-sm btn-outline-primary" onclick="openComplaintDetails(${c.id})">
              <i class="bi bi-eye me-1"></i>Track
            </button>
          </td>
        </tr>`;
      })
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-4">${escapeHtml(err.message)}</td></tr>`;
  }
}

function updateStats(list) {
  const total = list.length;
  const pending = list.filter((c) => c.status === 'Pending' || c.status === 'Assigned').length;
  const inProgress = list.filter((c) => c.status === 'In Progress').length;
  const completed = list.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statPending').textContent = pending;
  document.getElementById('statInProgress').textContent = inProgress;
  document.getElementById('statCompleted').textContent = completed;
}

function renderLifecycleStepper(currentStatus) {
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

async function openComplaintDetails(complaintId) {
  const bodyEl = document.getElementById('modalDetailBody');
  const titleEl = document.getElementById('modalTicketTitle');
  const subtitleEl = document.getElementById('modalTicketSubtitle');

  titleEl.textContent = 'Loading...';
  subtitleEl.textContent = '';
  bodyEl.innerHTML = '<div class="text-center py-4"><div class="spinner-border text-primary"></div></div>';
  detailModal.show();

  try {
    const res = await apiRequest(`/api/complaints/${complaintId}`);
    const c = res.complaint;
    const updates = res.updates || [];
    const feedback = res.feedback;

    titleEl.textContent = `${c.ticket_number} — ${c.title}`;
    subtitleEl.textContent = `Submitted on ${formatDate(c.created_at)}`;

    let html = renderLifecycleStepper(c.status);

    html += `
      <div class="row g-3 mb-3">
        <div class="col-sm-6">
          <div class="small text-muted">Category</div>
          <div class="fw-semibold">${escapeHtml(c.category_name)}</div>
        </div>
        <div class="col-sm-6">
          <div class="small text-muted">Location</div>
          <div class="fw-semibold">${escapeHtml(c.location)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Current Status</div>
          <div>${renderStatusBadge(c.status)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Suggested Priority</div>
          <div>${renderPriorityBadge(c.suggested_priority)}</div>
        </div>
        <div class="col-sm-4">
          <div class="small text-muted">Final Priority (Admin)</div>
          <div>${c.final_priority ? renderPriorityBadge(c.final_priority) : '<span class="text-muted small">Pending Review</span>'}</div>
        </div>
        <div class="col-sm-6">
          <div class="small text-muted">Assigned Department</div>
          <div class="fw-semibold">${c.department_name ? escapeHtml(c.department_name) : '<span class="text-muted">Not assigned</span>'}</div>
        </div>
        <div class="col-sm-6">
          <div class="small text-muted">Assigned Maintenance Staff</div>
          <div class="fw-semibold">${c.assigned_staff_name ? escapeHtml(c.assigned_staff_name) : '<span class="text-muted">Not assigned yet</span>'}</div>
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

    // Confirm Resolution section when status is Resolved (Feedback is optional)
    if (c.status === 'Resolved') {
      html += `
        <div class="border rounded-3 p-3 bg-success-subtle mb-3">
          <h6 class="fw-bold text-success-emphasis mb-1">
            <i class="bi bi-check2-circle me-1"></i>Confirm Resolution &amp; Close Complaint
          </h6>
          <p class="small text-muted mb-2">
            If the issue has been resolved, confirm below to close this complaint. Submitting feedback is optional.
          </p>
          <div id="confirmAlert"></div>
          <div class="row g-2 mb-2">
            <div class="col-sm-4">
              <label class="form-label small fw-semibold">Rating (Optional)</label>
              <select id="confirmRating" class="form-select form-select-sm">
                <option value="">No rating (Skip)</option>
                <option value="5">5 - Excellent</option>
                <option value="4">4 - Good</option>
                <option value="3">3 - Average</option>
                <option value="2">2 - Poor</option>
                <option value="1">1 - Very Poor</option>
              </select>
            </div>
            <div class="col-sm-8">
              <label class="form-label small fw-semibold">Feedback Comment (Optional)</label>
              <input type="text" id="confirmComments" class="form-control form-control-sm" placeholder="Optional remarks about service quality..." />
            </div>
          </div>
          <button type="button" id="confirmCloseBtn" class="btn btn-success btn-sm fw-semibold" onclick="confirmComplaint(${c.id})">
            <i class="bi bi-check-lg me-1"></i>Confirm Resolution &amp; Close
          </button>
        </div>
      `;
    }

    // Optional feedback section when Closed and no feedback yet
    if (c.status === 'Closed' && !feedback) {
      html += `
        <div class="border rounded-3 p-3 bg-light mb-3">
          <h6 class="fw-bold mb-1">Leave Feedback (Optional)</h6>
          <div id="feedbackAlert"></div>
          <div class="row g-2 align-items-end">
            <div class="col-sm-4">
              <label class="form-label small fw-semibold">Rating (1–5)</label>
              <select id="laterRating" class="form-select form-select-sm">
                <option value="">Select rating...</option>
                <option value="5">5 - Excellent</option>
                <option value="4">4 - Good</option>
                <option value="3">3 - Average</option>
                <option value="2">2 - Poor</option>
                <option value="1">1 - Very Poor</option>
              </select>
            </div>
            <div class="col-sm-6">
              <label class="form-label small fw-semibold">Comments</label>
              <input type="text" id="laterComments" class="form-control form-control-sm" placeholder="Optional feedback..." />
            </div>
            <div class="col-sm-2">
              <button type="button" class="btn btn-primary btn-sm w-100" onclick="submitLaterFeedback(${c.id})">Submit</button>
            </div>
          </div>
        </div>
      `;
    }

    if (feedback) {
      html += `
        <div class="border rounded-3 p-3 bg-light mb-3">
          <div class="small fw-bold text-secondary mb-1">Your Submitted Feedback</div>
          <div class="small">
            Rating: <span class="badge bg-warning text-dark">${feedback.rating} / 5</span>
            ${feedback.comments ? `<span class="ms-2 text-muted">"${escapeHtml(feedback.comments)}"</span>` : ''}
          </div>
        </div>
      `;
    }

    // Status & Remarks History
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

async function confirmComplaint(complaintId) {
  const btn = document.getElementById('confirmCloseBtn');
  const rating = document.getElementById('confirmRating').value;
  const comments = document.getElementById('confirmComments').value.trim();

  btn.disabled = true;
  btn.textContent = 'Closing...';

  try {
    const res = await apiRequest(`/api/complaints/${complaintId}/confirm`, {
      method: 'PATCH',
      body: JSON.stringify({
        rating: rating ? Number(rating) : null,
        comments: comments || null
      })
    });
    showAlert('dashboardAlert', res.message, 'success');
    await Promise.all([
      loadMyComplaints(),
      loadNotifications(openComplaintDetails),
      openComplaintDetails(complaintId)
    ]);
  } catch (err) {
    showAlert('confirmAlert', err.message, 'danger');
    btn.disabled = false;
    btn.innerHTML = '<i class="bi bi-check-lg me-1"></i>Confirm Resolution &amp; Close';
  }
}

async function submitLaterFeedback(complaintId) {
  const rating = document.getElementById('laterRating').value;
  const comments = document.getElementById('laterComments').value.trim();

  if (!rating) {
    showAlert('feedbackAlert', 'Please select a rating from 1 to 5.', 'warning');
    return;
  }

  try {
    const res = await apiRequest(`/api/complaints/${complaintId}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ rating: Number(rating), comments: comments || null })
    });
    showAlert('dashboardAlert', res.message, 'success');
    await Promise.all([loadMyComplaints(), openComplaintDetails(complaintId)]);
  } catch (err) {
    showAlert('feedbackAlert', err.message, 'danger');
  }
}
