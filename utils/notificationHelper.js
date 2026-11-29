const { pool } = require('../config/db');

/**
 * Inserts a single notification for a specific user.
 * Accepts an optional transaction connection or defaults to the shared pool.
 */
async function createNotification({ userId, complaintId = null, title, message }, db = pool) {
  await db.query(
    `INSERT INTO notifications (user_id, complaint_id, title, message)
     VALUES (?, ?, ?, ?)`,
    [userId, complaintId, title, message]
  );
}

/**
 * Sends a notification to all active users of a given role (e.g., 'admin').
 */
async function notifyRole({ role, complaintId = null, title, message }, db = pool) {
  const [users] = await db.query(
    'SELECT id FROM users WHERE role = ? AND is_active = TRUE',
    [role]
  );

  for (const u of users) {
    await createNotification(
      { userId: u.id, complaintId, title, message },
      db
    );
  }
}

module.exports = {
  createNotification,
  notifyRole
};
