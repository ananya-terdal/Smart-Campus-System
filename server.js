const path = require('path');
const fs = require('fs');
const express = require('express');
require('dotenv').config();

const { testConnection } = require('./config/db');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const authRoutes = require('./routes/authRoutes');
const complaintRoutes = require('./routes/complaintRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const adminRoutes = require('./routes/adminRoutes');
const staffRoutes = require('./routes/staffRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure uploads directory exists on startup
const complaintsUploadDir = path.join(__dirname, 'uploads', 'complaints');
fs.mkdirSync(complaintsUploadDir, { recursive: true });

// Core middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  if (!req.body) req.body = {};
  next();
});

// Serve uploaded complaint images and static frontend files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/staff', staffRoutes);

// Health check endpoint (verifies Express + MySQL connectivity)
app.get('/api/health', async (req, res, next) => {
  try {
    await testConnection();
    res.json({
      success: true,
      message: 'Smart Campus System API and MySQL database are running.'
    });
  } catch (error) {
    next(error);
  }
});

// Error handling middleware
app.use(notFoundHandler);
app.use(errorHandler);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Smart Campus System running at http://localhost:${PORT}`);
  });
}

module.exports = app;
