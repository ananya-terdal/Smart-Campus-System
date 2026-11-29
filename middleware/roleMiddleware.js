/**
 * Role-based authorization middleware.
 * Usage: authorizeRoles('admin') or authorizeRoles('admin', 'maintenance')
 */
function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.'
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission for this action.'
      });
    }

    return next();
  };
}

module.exports = { authorizeRoles };
