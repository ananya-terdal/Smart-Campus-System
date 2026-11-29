const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { createNotification } = require('../utils/notificationHelper');

const ALLOWED_PRIORITIES = ['Low', 'Medium', 'High'];
const ALLOWED_ROLES = ['student_staff', 'admin', 'maintenance'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * GET /api/admin/complaints
 * Lists all complaints with optional filters (status, priority, department_id, search).
 */
async function getAllComplaints(req, res, next) {
  try {
    const status = (req.query.status || '').trim();
    const priority = (req.query.priority || '').trim();
    const departmentId = req.query.department_id ? Number(req.query.department_id) : null;
    const search = (req.query.search || '').trim();

    let sql = `
      SELECT c.id, c.ticket_number, c.title, c.location, c.image_path,
             c.suggested_priority, c.final_priority, c.status,
             c.department_id, c.assigned_to, c.created_at, c.updated_at,
             cat.name AS category_name,
             d.name AS department_name,
             submitter.full_name AS submitted_by_name,
             submitter.email AS submitted_by_email,
             staff.full_name AS assigned_staff_name
      FROM complaints c
      JOIN categories cat ON c.category_id = cat.id
      JOIN users submitter ON c.user_id = submitter.id
      LEFT JOIN departments d ON c.department_id = d.id
      LEFT JOIN users staff ON c.assigned_to = staff.id
      WHERE 1 = 1
    `;
    const params = [];

    if (status) {
      sql += ' AND c.status = ?';
      params.push(status);
    }

    if (priority) {
      sql += ' AND COALESCE(c.final_priority, c.suggested_priority) = ?';
      params.push(priority);
    }

    if (departmentId && Number.isInteger(departmentId)) {
      sql += ' AND c.department_id = ?';
      params.push(departmentId);
    }

    if (search) {
      sql += ' AND (c.ticket_number LIKE ? OR c.title LIKE ? OR c.location LIKE ? OR submitter.full_name LIKE ?)';
      const likeTerm = `%${search}%`;
      params.push(likeTerm, likeTerm, likeTerm, likeTerm);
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
 * PATCH /api/admin/complaints/:id/priority
 * Allows Admin to review and update final_priority on a complaint.
 */
async function updateComplaintPriority(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    const finalPriority = req.body.final_priority;

    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid complaint ID.' });
    }

    if (!ALLOWED_PRIORITIES.includes(finalPriority)) {
      return res.status(400).json({
        success: false,
        message: 'Priority must be Low, Medium, or High.'
      });
    }

    const [rows] = await pool.query(
      'SELECT id, status FROM complaints WHERE id = ? LIMIT 1',
      [complaintId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Complaint not found.' });
    }
    if (rows[0].status === 'Closed') {
      return res.status(400).json({
        success: false,
        message: 'Cannot change priority of a Closed complaint.'
      });
    }

    await pool.query(
      'UPDATE complaints SET final_priority = ? WHERE id = ?',
      [finalPriority, complaintId]
    );

    return res.json({
      success: true,
      message: `Complaint priority updated to ${finalPriority}.`
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/admin/complaints/:id/assign
 * Admin reviews priority, assigns department & maintenance staff, and updates status to Assigned.
 */
async function assignComplaint(req, res, next) {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    const complaintId = Number(req.params.id);
    const departmentId = Number(req.body.department_id);
    const assignedTo = Number(req.body.assigned_to);
    const finalPriority = req.body.final_priority;
    const remarks = (req.body.remarks || '').trim();

    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid complaint ID.' });
    }

    if (!Number.isInteger(departmentId) || departmentId <= 0) {
      return res.status(400).json({ success: false, message: 'Please select a department.' });
    }

    if (!Number.isInteger(assignedTo) || assignedTo <= 0) {
      return res.status(400).json({ success: false, message: 'Please select a maintenance staff member.' });
    }

    if (!ALLOWED_PRIORITIES.includes(finalPriority)) {
      return res.status(400).json({
        success: false,
        message: 'Final priority must be Low, Medium, or High.'
      });
    }

    const [complaintRows] = await connection.query(
      'SELECT id, ticket_number, title, user_id, status FROM complaints WHERE id = ? LIMIT 1',
      [complaintId]
    );
    if (complaintRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Complaint not found.' });
    }

    const complaint = complaintRows[0];
    if (!['Pending', 'Assigned'].includes(complaint.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot assign a complaint that is already ${complaint.status}.`
      });
    }

    const [deptRows] = await connection.query(
      'SELECT id, name FROM departments WHERE id = ? LIMIT 1',
      [departmentId]
    );
    if (deptRows.length === 0) {
      return res.status(400).json({ success: false, message: 'Selected department does not exist.' });
    }

    const [staffRows] = await connection.query(
      "SELECT id, full_name, role, is_active FROM users WHERE id = ? AND role = 'maintenance' LIMIT 1",
      [assignedTo]
    );
    if (staffRows.length === 0) {
      return res.status(400).json({ success: false, message: 'Selected user is not a valid maintenance staff member.' });
    }
    if (!staffRows[0].is_active) {
      return res.status(400).json({ success: false, message: 'Selected maintenance staff account is inactive.' });
    }

    const deptName = deptRows[0].name;
    const staffName = staffRows[0].full_name;
    const auditRemark =
      remarks ||
      `Assigned to ${staffName} (${deptName}) with ${finalPriority} priority.`;

    await connection.beginTransaction();
    transactionStarted = true;

    await connection.query(
      `UPDATE complaints
       SET department_id = ?, assigned_to = ?, final_priority = ?, status = 'Assigned'
       WHERE id = ?`,
      [departmentId, assignedTo, finalPriority, complaintId]
    );

    await connection.query(
      `INSERT INTO complaint_updates (complaint_id, updated_by, old_status, new_status, remarks)
       VALUES (?, ?, ?, 'Assigned', ?)`,
      [complaintId, req.user.id, complaint.status, auditRemark]
    );

    await createNotification(
      {
        userId: complaint.user_id,
        complaintId,
        title: `Complaint Assigned (${complaint.ticket_number})`,
        message: `Your complaint "${complaint.title}" has been assigned to ${staffName} (${deptName}) with ${finalPriority} priority.`
      },
      connection
    );

    await createNotification(
      {
        userId: assignedTo,
        complaintId,
        title: `New Task Assigned (${complaint.ticket_number})`,
        message: `Admin assigned "${complaint.title}" (${finalPriority} priority) to you.`
      },
      connection
    );

    await connection.commit();
    transactionStarted = false;

    return res.json({
      success: true,
      message: `Complaint ${complaint.ticket_number} assigned to ${staffName}.`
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
 * GET /api/admin/departments
 */
async function getDepartments(req, res, next) {
  try {
    const [departments] = await pool.query(
      `SELECT d.id, d.name, d.description, d.created_at,
              COUNT(DISTINCT u.id) AS staff_count,
              COUNT(DISTINCT c.id) AS complaint_count
       FROM departments d
       LEFT JOIN users u ON u.department_id = d.id AND u.role = 'maintenance' AND u.is_active = TRUE
       LEFT JOIN complaints c ON c.department_id = d.id
       GROUP BY d.id
       ORDER BY d.name ASC`
    );

    return res.json({ success: true, departments });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/admin/departments
 */
async function createDepartment(req, res, next) {
  try {
    const name = (req.body.name || '').trim();
    const description = (req.body.description || '').trim() || null;

    if (!name || name.length < 2 || name.length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Department name is required (2 to 100 characters).'
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM departments WHERE name = ? LIMIT 1',
      [name]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'A department with this name already exists.'
      });
    }

    const [result] = await pool.query(
      'INSERT INTO departments (name, description) VALUES (?, ?)',
      [name, description]
    );

    return res.status(201).json({
      success: true,
      message: `Department "${name}" created.`,
      department: { id: result.insertId, name, description }
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/admin/users
 */
async function getUsers(req, res, next) {
  try {
    const role = (req.query.role || '').trim();
    const activeOnly = req.query.active === 'true';

    let sql = `
      SELECT u.id, u.full_name, u.email, u.phone, u.campus_id,
             u.role, u.department_id, d.name AS department_name,
             u.is_active, u.created_at
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE 1 = 1
    `;
    const params = [];

    if (role) {
      sql += ' AND u.role = ?';
      params.push(role);
    }

    if (activeOnly) {
      sql += ' AND u.is_active = TRUE';
    }

    sql += ' ORDER BY u.created_at DESC';

    const [users] = await pool.query(sql, params);
    return res.json({ success: true, users });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/admin/users
 * Allows Admin to create Maintenance Staff, Student/Staff, or Admin accounts.
 */
async function createUser(req, res, next) {
  try {
    const fullName = (req.body.full_name || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';
    const phone = (req.body.phone || '').trim() || null;
    const campusId = (req.body.campus_id || '').trim() || null;
    const role = req.body.role || 'maintenance';
    const departmentId = req.body.department_id ? Number(req.body.department_id) : null;

    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ success: false, message: 'Full name is required.' });
    }
    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ success: false, message: 'Valid email is required.' });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }
    if (!ALLOWED_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid user role.' });
    }
    if (role === 'maintenance') {
      if (!departmentId || !Number.isInteger(departmentId) || departmentId <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Maintenance Staff must be assigned to a department.'
        });
      }
      const [deptCheck] = await pool.query(
        'SELECT id FROM departments WHERE id = ? LIMIT 1',
        [departmentId]
      );
      if (deptCheck.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Selected department does not exist.'
        });
      }
    }

    const [existing] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ success: false, message: 'Email is already registered.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, password_hash, phone, campus_id, role, department_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [fullName, email, passwordHash, phone, campusId, role, role === 'maintenance' ? departmentId : null]
    );

    return res.status(201).json({
      success: true,
      message: `User "${fullName}" created successfully.`,
      userId: result.insertId
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/admin/users/:id/status
 * Activates or deactivates a user account without deleting complaint history.
 */
async function toggleUserStatus(req, res, next) {
  try {
    const userId = Number(req.params.id);

    if (typeof req.body.is_active !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'is_active must be a boolean (true or false).'
      });
    }

    const isActive = req.body.is_active;

    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    if (userId === req.user.id && !isActive) {
      return res.status(400).json({
        success: false,
        message: 'You cannot deactivate your own Admin account.'
      });
    }

    const [result] = await pool.query(
      'UPDATE users SET is_active = ? WHERE id = ?',
      [isActive, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    return res.json({
      success: true,
      message: `User account ${isActive ? 'activated' : 'deactivated'}.`
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/admin/reports
 * Aggregated dashboard statistics and reports across all complaints.
 */
async function getReports(req, res, next) {
  try {
    const [[summary]] = await pool.query(`
      SELECT
        COUNT(*) AS total_complaints,
        SUM(status = 'Pending') AS pending_count,
        SUM(status = 'Assigned') AS assigned_count,
        SUM(status = 'In Progress') AS in_progress_count,
        SUM(status = 'Resolved') AS resolved_count,
        SUM(status = 'Closed') AS closed_count
      FROM complaints
    `);

    const [[feedbackStats]] = await pool.query(`
      SELECT COUNT(*) AS feedback_count, ROUND(AVG(rating), 2) AS avg_rating
      FROM feedback
    `);

    const [byPriority] = await pool.query(`
      SELECT COALESCE(final_priority, suggested_priority) AS priority, COUNT(*) AS count
      FROM complaints
      GROUP BY COALESCE(final_priority, suggested_priority)
    `);

    const [byDepartment] = await pool.query(`
      SELECT COALESCE(d.name, 'Unassigned') AS department_name,
             COUNT(c.id) AS total_count,
             SUM(c.status IN ('Pending', 'Assigned', 'In Progress')) AS open_count,
             SUM(c.status IN ('Resolved', 'Closed')) AS completed_count
      FROM departments d
      LEFT JOIN complaints c ON c.department_id = d.id
      GROUP BY d.id, d.name
      ORDER BY total_count DESC, d.name ASC
    `);

    const [byCategory] = await pool.query(`
      SELECT cat.name AS category_name, COUNT(c.id) AS count
      FROM categories cat
      LEFT JOIN complaints c ON c.category_id = cat.id
      GROUP BY cat.id, cat.name
      ORDER BY count DESC, cat.name ASC
    `);

    const [staffWorkload] = await pool.query(`
      SELECT u.id, u.full_name, d.name AS department_name,
             COUNT(c.id) AS total_assigned,
             SUM(c.status IN ('Assigned', 'In Progress')) AS active_tasks,
             SUM(c.status IN ('Resolved', 'Closed')) AS completed_tasks
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      LEFT JOIN complaints c ON c.assigned_to = u.id
      WHERE u.role = 'maintenance' AND u.is_active = TRUE
      GROUP BY u.id, u.full_name, d.name
      ORDER BY total_assigned DESC, u.full_name ASC
    `);

    return res.json({
      success: true,
      summary: {
        ...summary,
        feedback_count: feedbackStats.feedback_count || 0,
        avg_rating: feedbackStats.avg_rating || null
      },
      by_priority: byPriority,
      by_department: byDepartment,
      by_category: byCategory,
      staff_workload: staffWorkload
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getAllComplaints,
  updateComplaintPriority,
  assignComplaint,
  getDepartments,
  createDepartment,
  getUsers,
  createUser,
  toggleUserStatus,
  getReports
};
