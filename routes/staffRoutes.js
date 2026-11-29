const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const {
  getAssignedComplaints,
  getAssignedComplaintDetails,
  updateComplaintStatus
} = require('../controllers/staffController');

const router = express.Router();

// Enforce authentication and maintenance role on every Staff endpoint
router.use(authenticate, authorizeRoles('maintenance'));

router.get('/complaints', getAssignedComplaints);
router.get('/complaints/:id', getAssignedComplaintDetails);
router.patch('/complaints/:id/status', updateComplaintStatus);

module.exports = router;
