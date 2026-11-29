const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const {
  getAllComplaints,
  updateComplaintPriority,
  assignComplaint,
  getDepartments,
  createDepartment,
  getUsers,
  createUser,
  toggleUserStatus,
  getReports
} = require('../controllers/adminController');

const router = express.Router();

// Enforce authentication and Admin role on every Admin endpoint
router.use(authenticate, authorizeRoles('admin'));

// Complaints management
router.get('/complaints', getAllComplaints);
router.patch('/complaints/:id/priority', updateComplaintPriority);
router.patch('/complaints/:id/assign', assignComplaint);

// Departments management
router.get('/departments', getDepartments);
router.post('/departments', createDepartment);

// Users management
router.get('/users', getUsers);
router.post('/users', createUser);
router.patch('/users/:id/status', toggleUserStatus);

// Dashboard statistics and reports
router.get('/reports', getReports);

module.exports = router;
