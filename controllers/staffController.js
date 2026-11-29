const { pool } = require('../config/db');
const { createNotification } = require('../utils/notificationHelper');

const ALLOWED_TRANSITIONS = {
  Assigned: 'In Progress',
  'In Progress': 'Resolved'
};

/**
 * GET /api/staff/complaints
 * Returns summary stats and complaints assigned strictly to the logged-in Maintenance Staff member.
 */
async function getAssignedComplaints(req, res, next) {
  try {
    const statusFilter = (req.query.status || '').trim();
    const search = (req.query.search || '').trim();

    const [[stats]] = await pool.query(
      `SELECT
        COUNT(*) AS total_assigned,
        SUM(status = 'Assigned') AS pending_work,
        SUM(status = 'In Progress') AS in_progress_count,
        SUM(status IN ('Resolved', 'Closed')) AS resolved_count
       FROM complaints
       WHERE assigned_to = ?`,
      [req.user.id]
    );

    let sql = `
      SELECT c.id, c.ticket_number, c.title, c.description, c.location, c.image_path,
             c.suggested_priority, c.final_priority, c.status,
             c.resolved_at, c.closed_at, c.created_at, c.updated_at,
             cat.name AS category_name,
             d.name AS department_name,
             submitter.full_name AS submitted_by_name,
             submitter.campus_id AS submitted_by_campus_id
      FROM complaints c
      JOIN categories cat ON c.category_id = cat.id
      JOIN users submitter ON c.user_id = submitter.id
      LEFT JOIN departments d ON c.department_id = d.id
      WHERE c.assigned_to = ?
    `;
    const params = [req.user.id];

    if (statusFilter) {
      sql += ' AND c.status = ?';
      params.push(statusFilter);
    }

    if (search) {
      sql += ' AND (c.ticket_number LIKE ? OR c.title LIKE ? OR c.location LIKE ?)';
      const likeTerm = `%${search}%`;
      params.push(likeTerm, likeTerm, likeTerm);
    }

    sql += ' ORDER BY FIELD(c.status, "Assigned", "In Progress", "Resolved", "Closed", "Pending"), c.updated_at DESC';

    const [complaints] = await pool.query(sql, params);

    return res.json({
      success: true,
      stats: {
        total_assigned: Number(stats.total_assigned) || 0,
        pending_work: Number(stats.pending_work) || 0,
        in_progress_count: Number(stats.in_progress_count) || 0,
        resolved_count: Number(stats.resolved_count) || 0
      },
      complaints
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/staff/complaints/:id
 * Returns full details, student info, image path, and remarks history
 * for a complaint assigned to the logged-in Maintenance Staff member.
 */
async function getAssignedComplaintDetails(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid complaint ID.' });
    }

    const [rows] = await pool.query(
      `SELECT c.*,
              cat.name AS category_name,
              d.name AS department_name,
              submitter.full_name AS submitted_by_name,
              submitter.email AS submitted_by_email,
              submitter.phone AS submitted_by_phone,
              submitter.campus_id AS submitted_by_campus_id
       FROM complaints c
       JOIN categories cat ON c.category_id = cat.id
       JOIN users submitter ON c.user_id = submitter.id
       LEFT JOIN departments d ON c.department_id = d.id
       WHERE c.id = ?
       LIMIT 1`,
      [complaintId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Complaint not found.' });
    }

    const complaint = rows[0];
    if (complaint.assigned_to !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. This complaint is not assigned to you.'
      });
    }

    const [updates] = await pool.query(
      `SELECT cu.id, cu.old_status, cu.new_status, cu.remarks, cu.created_at,
              u.full_name AS updated_by_name, u.role AS updated_by_role
       FROM complaint_updates cu
       JOIN users u ON cu.updated_by = u.id
       WHERE cu.complaint_id = ?
       ORDER BY cu.created_at ASC`,
      [complaintId]
    );

    const [feedbackRows] = await pool.query(
      'SELECT id, rating, comments, created_at FROM feedback WHERE complaint_id = ? LIMIT 1',
      [complaintId]
    );

    return res.json({
      success: true,
      complaint,
      updates,
      feedback: feedbackRows[0] || null
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/staff/complaints/:id/status
 * Updates assigned complaint status:
 *   Assigned -> In Progress
 *   In Progress -> Resolved
 * Saves remarks in complaint_updates and notifies the Student/Staff submitter.
 */
async function updateComplaintStatus(req, res, next) {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    const complaintId = Number(req.params.id);
    const newStatus = (req.body.status || '').trim();
    const remarks = (req.body.remarks || '').trim();

    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid complaint ID.' });
    }

    if (!newStatus) {
      return res.status(400).json({ success: false, message: 'Target status is required.' });
    }

    if (newStatus === 'Closed') {
      return res.status(403).json({
        success: false,
        message: 'Maintenance staff cannot close complaints. Only the Student / Staff submitter can confirm resolution and close a complaint.'
      });
    }

    if (!['In Progress', 'Resolved'].includes(newStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Maintenance staff can only update status to In Progress or Resolved.'
      });
    }

    const [rows] = await connection.query(
      'SELECT id, ticket_number, title, user_id, assigned_to, status FROM complaints WHERE id = ? LIMIT 1',
      [complaintId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Complaint not found.' });
    }

    const complaint = rows[0];

    if (complaint.assigned_to !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only update complaints assigned to you.'
      });
    }

    const expectedNextStatus = ALLOWED_TRANSITIONS[complaint.status];
    if (expectedNextStatus !== newStatus) {
      return res.status(400).json({
        success: false,
        message: `Invalid status transition from "${complaint.status}" to "${newStatus}".`
      });
    }

    const savedRemarks =
      remarks ||
      (newStatus === 'In Progress'
        ? 'Maintenance work started.'
        : 'Issue resolved by maintenance staff.');

    await connection.beginTransaction();
    transactionStarted = true;

    if (newStatus === 'Resolved') {
      await connection.query(
        `UPDATE complaints
         SET status = 'Resolved', resolved_at = NOW()
         WHERE id = ?`,
        [complaintId]
      );
    } else {
      await connection.query(
        `UPDATE complaints
         SET status = 'In Progress'
         WHERE id = ?`,
        [complaintId]
      );
    }

    await connection.query(
      `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, remarks)
       VALUES (?, ?, ?, ?, ?)`,
      [complaintId, req.user.id, complaint.status, newStatus, savedRemarks]
    );

    const notifTitle =
      newStatus === 'In Progress'
        ? `Work In Progress (${complaint.ticket_number})`
        : `Complaint Resolved (${complaint.ticket_number})`;

    const notifMessage =
      newStatus === 'In Progress'
        ? `${req.user.full_name} started working on "${complaint.title}". Remarks: ${savedRemarks}`
        : `${req.user.full_name} marked "${complaint.title}" as Resolved. Please confirm resolution to close the ticket.`;

    await createNotification(
      {
        userId: complaint.user_id,
        complaintId,
        title: notifTitle,
        message: notifMessage
      },
      connection
    );

    await connection.commit();
    transactionStarted = false;

    return res.json({
      success: true,
      message: `Complaint ${complaint.ticket_number} updated to ${newStatus}.`
    });
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }
    return next(error);
  } finally {
    connection.release();
  }
}

module.exports = {
  getAssignedComplaints,
  getAssignedComplaintDetails,
  updateComplaintStatus
};
