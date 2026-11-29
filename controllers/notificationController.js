const { pool } = require('../config/db');

/**
 * GET /api/notifications
 * Returns notifications for the logged-in user along with unread count.
 */
async function getMyNotifications(req, res, next) {
  try {
    const [notifications] = await pool.query(
      `SELECT n.id, n.complaint_id, c.ticket_number, n.title, n.message, n.is_read, n.created_at
       FROM notifications n
       LEFT JOIN complaints c ON n.complaint_id = c.id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC
       LIMIT 30`,
      [req.user.id]
    );

    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return res.json({
      success: true,
      unread_count: unreadCount,
      notifications
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification as read.
 */
async function markNotificationRead(req, res, next) {
  try {
    const notificationId = Number(req.params.id);
    if (!Number.isInteger(notificationId) || notificationId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid notification ID.' });
    }

    const [result] = await pool.query(
      'UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?',
      [notificationId, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }

    return res.json({ success: true, message: 'Notification marked as read.' });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/notifications/read-all
 * Marks all notifications for the current user as read.
 */
async function markAllNotificationsRead(req, res, next) {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE',
      [req.user.id]
    );

    return res.json({ success: true, message: 'All notifications marked as read.' });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead
};
