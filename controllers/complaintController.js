const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');
const { createNotification, notifyRole } = require('../utils/notificationHelper');

const ALLOWED_PRIORITIES = ['Low', 'Medium', 'High'];

function removeUploadedFileIfPresent(file) {
  if (!file) return;
  const fullPath = path.join(__dirname, '..', 'uploads', 'complaints', file.filename);
  fs.unlink(fullPath, () => {});
}

/**
 * GET /api/complaints/categories
 * Returns active categories for complaint submission dropdowns.
 */
async function getCategories(req, res, next) {
  try {
    const [categories] = await pool.query(
      `SELECT c.id, c.name, c.default_department_id, d.name AS default_department_name
       FROM categories c
       LEFT JOIN departments d ON c.default_department_id = d.id
       WHERE c.is_active = TRUE
       ORDER BY c.name ASC`
    );

    return res.json({
      success: true,
      categories
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/complaints
 * Submits a new complaint (Student / Staff only) with optional image upload.
 */
async function createComplaint(req, res, next) {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    const title = (req.body.title || '').trim();
    const categoryId = Number(req.body.category_id);
    const description = (req.body.description || '').trim();
    const location = (req.body.location || '').trim();
    const suggestedPriority = req.body.suggested_priority || 'Medium';

    if (!title || title.length < 3 || title.length > 150) {
      removeUploadedFileIfPresent(req.file);
      return res.status(400).json({
        success: false,
        message: 'Title is required (3 to 150 characters).'
      });
    }

    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      removeUploadedFileIfPresent(req.file);
      return res.status(400).json({
        success: false,
        message: 'Please select a valid complaint category.'
      });
    }

    if (!description || description.length < 5) {
      removeUploadedFileIfPresent(req.file);
      return res.status(400).json({
        success: false,
        message: 'Description is required (at least 5 characters).'
      });
    }

    if (!location || location.length < 2 || location.length > 150) {
      removeUploadedFileIfPresent(req.file);
      return res.status(400).json({
        success: false,
        message: 'Location is required (2 to 150 characters).'
      });
    }

    if (!ALLOWED_PRIORITIES.includes(suggestedPriority)) {
      removeUploadedFileIfPresent(req.file);
      return res.status(400).json({
        success: false,
        message: 'Suggested priority must be Low, Medium, or High.'
      });
    }

    const [catRows] = await connection.query(
      'SELECT id, default_department_id FROM categories WHERE id = ? AND is_active = TRUE LIMIT 1',
      [categoryId]
    );
    if (catRows.length === 0) {
      removeUploadedFileIfPresent(req.file);
      return res.status(400).json({
        success: false,
        message: 'Selected category does not exist or is inactive.'
      });
    }

    const imagePath = req.file ? `/uploads/complaints/${req.file.filename}` : null;
    const tempTicket = `TMP-${Date.now()}-${Math.floor(Math.random() * 100000)}`;

    await connection.beginTransaction();
    transactionStarted = true;

    const [insertResult] = await connection.query(
      `INSERT INTO complaints
        (ticket_number, user_id, category_id, department_id, title, description, location, image_path, suggested_priority, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        tempTicket,
        req.user.id,
        categoryId,
        catRows[0].default_department_id || null,
        title,
        description,
        location,
        imagePath,
        suggestedPriority
      ]
    );

    const complaintId = insertResult.insertId;
    const year = new Date().getFullYear();
    const ticketNumber = `CMP-${year}-${String(complaintId).padStart(4, '0')}`;

    await connection.query(
      'UPDATE complaints SET ticket_number = ? WHERE id = ?',
      [ticketNumber, complaintId]
    );

    await connection.query(
      `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, remarks)
       VALUES (?, ?, NULL, 'Pending', ?)`,
      [complaintId, req.user.id, 'Complaint submitted and awaiting Admin review.']
    );

    await createNotification(
      {
        userId: req.user.id,
        complaintId,
        title: `Complaint Submitted (${ticketNumber})`,
        message: `Your complaint "${title}" has been submitted with Pending status.`
      },
      connection
    );

    await notifyRole(
      {
        role: 'admin',
        complaintId,
        title: `New Complaint (${ticketNumber})`,
        message: `${req.user.full_name} submitted "${title}" at ${location} (Suggested: ${suggestedPriority}).`
      },
      connection
    );

    await connection.commit();
    transactionStarted = false;

    return res.status(201).json({
      success: true,
      message: `Complaint submitted successfully (${ticketNumber}).`,
      complaint: {
        id: complaintId,
        ticket_number: ticketNumber,
        title,
        status: 'Pending',
        suggested_priority: suggestedPriority,
        image_path: imagePath
      }
    });
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }
    removeUploadedFileIfPresent(req.file);
    return next(error);
  } finally {
    connection.release();
  }
}

/**
 * GET /api/complaints/my
 * Returns complaints submitted by the logged-in Student / Staff user.
 */
async function getMyComplaints(req, res, next) {
  try {
    const statusFilter = (req.query.status || '').trim();
    const search = (req.query.search || '').trim();

    let sql = `
      SELECT c.id, c.ticket_number, c.title, c.description, c.location, c.image_path,
             c.suggested_priority, c.final_priority, c.status, c.resolution_confirmed,
             c.resolved_at, c.closed_at, c.created_at, c.updated_at,
             cat.name AS category_name,
             d.name AS department_name,
             staff.full_name AS assigned_staff_name,
             f.id AS feedback_id, f.rating AS feedback_rating
      FROM complaints c
      JOIN categories cat ON c.category_id = cat.id
      LEFT JOIN departments d ON c.department_id = d.id
      LEFT JOIN users staff ON c.assigned_to = staff.id
      LEFT JOIN feedback f ON c.id = f.complaint_id
      WHERE c.user_id = ?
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

    sql += ' ORDER BY c.created_at DESC';

    const [complaints] = await pool.query(sql, params);

    return res.json({
      success: true,
      complaints
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/complaints/:id
 * Returns full details, timeline updates, and optional feedback for one complaint.
 * Enforces role-based ownership checks.
 */
async function getComplaintDetails(req, res, next) {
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
              submitter.campus_id AS submitted_by_campus_id,
              staff.full_name AS assigned_staff_name,
              staff.email AS assigned_staff_email,
              staff.phone AS assigned_staff_phone
       FROM complaints c
       JOIN categories cat ON c.category_id = cat.id
       JOIN users submitter ON c.user_id = submitter.id
       LEFT JOIN departments d ON c.department_id = d.id
       LEFT JOIN users staff ON c.assigned_to = staff.id
       WHERE c.id = ?
       LIMIT 1`,
      [complaintId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Complaint not found.' });
    }

    const complaint = rows[0];

    // RBAC ownership check
    if (req.user.role === 'student_staff' && complaint.user_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'You can only view your own complaints.'
      });
    }

    if (req.user.role === 'maintenance' && complaint.assigned_to !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'You can only view complaints assigned to you.'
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
 * PATCH /api/complaints/:id/confirm
 * Student / Staff confirms resolution and moves complaint from Resolved -> Closed.
 * Feedback (rating/comments) is completely optional.
 */
async function confirmResolution(req, res, next) {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    const complaintId = Number(req.params.id);
    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid complaint ID.' });
    }

    const hasRating = req.body.rating !== undefined && req.body.rating !== null && req.body.rating !== '';
    const rating = hasRating ? Number(req.body.rating) : null;
    const comments = (req.body.comments || '').trim() || null;

    if (hasRating && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
      return res.status(400).json({
        success: false,
        message: 'Feedback rating must be a whole number between 1 and 5.'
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
    if (complaint.user_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'You can only confirm your own complaints.'
      });
    }

    if (complaint.status !== 'Resolved') {
      return res.status(400).json({
        success: false,
        message: 'Only complaints with Resolved status can be confirmed and closed.'
      });
    }

    await connection.beginTransaction();
    transactionStarted = true;

    await connection.query(
      `UPDATE complaints
       SET status = 'Closed', resolution_confirmed = TRUE, closed_at = NOW()
       WHERE id = ?`,
      [complaintId]
    );

    await connection.query(
      `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, remarks)
       VALUES (?, ?, 'Resolved', 'Closed', ?)`,
      [complaintId, req.user.id, 'Resolution confirmed by Student / Staff.']
    );

    if (hasRating) {
      await connection.query(
        `INSERT INTO feedback (complaint_id, user_id, rating, comments)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE rating = VALUES(rating), comments = VALUES(comments)`,
        [complaintId, req.user.id, rating, comments]
      );
    }

    if (complaint.assigned_to) {
      await createNotification(
        {
          userId: complaint.assigned_to,
          complaintId,
          title: `Complaint Closed (${complaint.ticket_number})`,
          message: `${req.user.full_name} confirmed resolution for "${complaint.title}".`
        },
        connection
      );
    }

    await notifyRole(
      {
        role: 'admin',
        complaintId,
        title: `Complaint Closed (${complaint.ticket_number})`,
        message: `Resolution confirmed and closed by ${req.user.full_name}.`
      },
      connection
    );

    await connection.commit();
    transactionStarted = false;

    return res.json({
      success: true,
      message: 'Resolution confirmed. Complaint is now Closed.'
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

/**
 * POST /api/complaints/:id/feedback
 * Allows Student / Staff to optionally submit feedback on a Closed complaint.
 */
async function submitFeedback(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    const rating = Number(req.body.rating);
    const comments = (req.body.comments || '').trim() || null;

    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid complaint ID.' });
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        message: 'Rating is required and must be between 1 and 5.'
      });
    }

    const [rows] = await pool.query(
      'SELECT id, user_id, status FROM complaints WHERE id = ? LIMIT 1',
      [complaintId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Complaint not found.' });
    }

    const complaint = rows[0];
    if (complaint.user_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'You can only submit feedback for your own complaints.'
      });
    }

    if (complaint.status !== 'Closed') {
      return res.status(400).json({
        success: false,
        message: 'Feedback can be submitted after confirming and closing the complaint.'
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM feedback WHERE complaint_id = ? LIMIT 1',
      [complaintId]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Feedback has already been submitted for this complaint.'
      });
    }

    await pool.query(
      'INSERT INTO feedback (complaint_id, user_id, rating, comments) VALUES (?, ?, ?, ?)',
      [complaintId, req.user.id, rating, comments]
    );

    return res.status(201).json({
      success: true,
      message: 'Thank you! Your feedback has been recorded.'
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getCategories,
  createComplaint,
  getMyComplaints,
  getComplaintDetails,
  confirmResolution,
  submitFeedback
};
