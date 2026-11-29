const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { uploadComplaintImage } = require('../middleware/uploadMiddleware');
const {
  getCategories,
  createComplaint,
  getMyComplaints,
  getComplaintDetails,
  confirmResolution,
  submitFeedback
} = require('../controllers/complaintController');

const router = express.Router();

router.use(authenticate);

// Shared category lookup for authenticated users
router.get('/categories', getCategories);

// Student / Staff complaint endpoints
router.get('/my', authorizeRoles('student_staff'), getMyComplaints);
router.post(
  '/',
  authorizeRoles('student_staff'),
  uploadComplaintImage.single('image'),
  createComplaint
);
router.patch('/:id/confirm', authorizeRoles('student_staff'), confirmResolution);
router.post('/:id/feedback', authorizeRoles('student_staff'), submitFeedback);

// Complaint details (ownership checked inside controller for all 3 roles)
router.get('/:id', getComplaintDetails);

module.exports = router;
