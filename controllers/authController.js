const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
  );
}

/**
 * POST /api/auth/register
 * Public registration for Student / Staff accounts only.
 */
async function register(req, res, next) {
  try {
    const fullName = (req.body.full_name || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';
    const phone = (req.body.phone || '').trim() || null;
    const campusId = (req.body.campus_id || '').trim() || null;

    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Full name is required (2 to 100 characters).'
      });
    }

    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.'
      });
    }

    if (!password || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.'
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Self-registration is always restricted to student_staff
    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, password_hash, phone, campus_id, role)
       VALUES (?, ?, ?, ?, ?, 'student_staff')`,
      [fullName, email, passwordHash, phone, campusId]
    );

    const user = {
      id: result.insertId,
      full_name: fullName,
      email,
      phone,
      campus_id: campusId,
      role: 'student_staff',
      department_id: null,
      department_name: null
    };

    const token = signToken(user);

    return res.status(201).json({
      success: true,
      message: 'Registration successful.',
      token,
      user
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/auth/login
 * Authenticates Student/Staff, Admin, or Maintenance Staff and returns a JWT.
 */
async function login(req, res, next) {
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.'
      });
    }

    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.password_hash, u.phone, u.campus_id,
              u.role, u.department_id, d.name AS department_name, u.is_active
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.email = ?
       LIMIT 1`,
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    const userRow = rows[0];

    if (!userRow.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Please contact the Admin.'
      });
    }

    const isMatch = await bcrypt.compare(password, userRow.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    const user = {
      id: userRow.id,
      full_name: userRow.full_name,
      email: userRow.email,
      phone: userRow.phone,
      campus_id: userRow.campus_id,
      role: userRow.role,
      department_id: userRow.department_id,
      department_name: userRow.department_name || null
    };

    const token = signToken(user);

    return res.json({
      success: true,
      message: 'Login successful.',
      token,
      user
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile.
 */
async function getMe(req, res) {
  return res.json({
    success: true,
    user: req.user
  });
}

module.exports = {
  register,
  login,
  getMe
};
