const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');

/**
 * Verifies the Bearer JWT token and loads the active user from MySQL.
 * Attaches user details to req.user for downstream controllers.
 */
async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please log in.'
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication token is missing.'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired session. Please log in again.'
      });
    }

    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.campus_id,
              u.role, u.department_id, d.name AS department_name, u.is_active
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.id = ?
       LIMIT 1`,
      [decoded.id]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'User account not found.'
      });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Please contact the Admin.'
      });
    }

    req.user = {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      campus_id: user.campus_id,
      role: user.role,
      department_id: user.department_id,
      department_name: user.department_name || null
    };

    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { authenticate };
