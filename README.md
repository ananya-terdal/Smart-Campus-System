# Smart Campus Complaint and Service Management System

A full-stack, role-based web application for managing campus maintenance complaints and service requests across **Student / Staff**, **Admin**, and **Maintenance Staff** portals using a single shared MySQL database.

---

## Technology Stack

- **Frontend:** HTML5, CSS3, Bootstrap 5, Bootstrap Icons, Vanilla JavaScript
- **Backend:** Node.js, Express.js (`express`, `bcryptjs`, `jsonwebtoken`, `multer`, `dotenv`)
- **Database:** MySQL 8+ (`mysql2/promise`)
- **API Style:** REST API with JWT authentication and Role-Based Access Control (RBAC)

---

## Final Project Folder Structure

```text
Smart_Campus_System/
├── .env.example                   # Sample environment variables
├── .gitignore                     # Git ignore rules (.env, node_modules, uploaded files)
├── package.json                   # Dependencies and npm scripts
├── README.md                      # Project documentation
├── server.js                      # Express app entry point, static serving, and API mounting
├── config/
│   └── db.js                      # MySQL connection pool and health check
├── database/
│   ├── schema.sql                 # MySQL database and 7-table schema
│   ├── seed.sql                   # SQL seed data for departments, categories, and starter users
│   └── initDb.js                  # Node.js database initialization and seeding script
├── middleware/
│   ├── authMiddleware.js          # Verifies JWT Bearer token and active user status
│   ├── roleMiddleware.js          # Role-based access control guard
│   ├── uploadMiddleware.js        # Multer image upload validation (JPG/PNG/WEBP, max 5 MB)
│   └── errorHandler.js            # Centralized 404, Multer, JSON parse, and server error handler
├── utils/
│   └── notificationHelper.js      # Shared helpers to create user and role notifications
├── controllers/
│   ├── authController.js          # Register, login, and current user profile
│   ├── complaintController.js     # Student/Staff complaint submission, tracking, confirm, feedback
│   ├── adminController.js         # Admin complaint assignment, priority, users, departments, reports
│   ├── staffController.js         # Maintenance Staff assigned queue, status updates, remarks
│   └── notificationController.js  # Notification retrieval and read-status updates
├── routes/
│   ├── authRoutes.js              # /api/auth/*
│   ├── complaintRoutes.js         # /api/complaints/*
│   ├── adminRoutes.js             # /api/admin/*
│   ├── staffRoutes.js             # /api/staff/*
│   └── notificationRoutes.js      # /api/notifications/*
├── uploads/
│   └── complaints/                # Uploaded complaint image attachments
└── public/
    ├── index.html                 # Login page
    ├── register.html              # Student / Staff registration page
    ├── student-dashboard.html     # Student / Staff dashboard
    ├── admin-dashboard.html       # Admin dashboard
    ├── staff-dashboard.html       # Maintenance Staff dashboard
    ├── css/
    │   └── styles.css             # Shared responsive theme and status/priority badges
    └── js/
        ├── api.js                 # Shared Fetch API wrapper, auth guard, notification dropdown
        ├── auth.js                # Login and registration handlers
        ├── student.js             # Student / Staff dashboard logic
        ├── admin.js               # Admin dashboard, management modals, and reports logic
        └── staff.js               # Maintenance Staff dashboard and status update logic
```

---

## Database Schema & Table Descriptions

All tables live in `smart_campus_db` (defined in `database/schema.sql`):

1. **`departments`**: Campus service departments (`id`, `name`, `description`, `created_at`).
2. **`users`**: Unified user table (`id`, `full_name`, `email`, `password_hash`, `phone`, `campus_id`, `role` ENUM `'student_staff' | 'admin' | 'maintenance'`, `department_id` FK, `is_active`, timestamps). Accounts are deactivated (`is_active = FALSE`) rather than deleted to preserve history.
3. **`categories`**: Complaint categories (`id`, `name`, `default_department_id` FK, `is_active`).
4. **`complaints`**: Core ticket records (`id`, `ticket_number`, `user_id` FK with `ON DELETE RESTRICT`, `category_id` FK, `department_id` FK, `assigned_to` FK with `ON DELETE RESTRICT`, `title`, `description`, `location`, `image_path`, `suggested_priority`, `final_priority`, `status` ENUM `'Pending' | 'Assigned' | 'In Progress' | 'Resolved' | 'Closed'`, `resolution_confirmed`, `resolved_at`, `closed_at`, timestamps).
5. **`complaint_updates`**: Chronological status transitions and remarks (`id`, `complaint_id` FK, `updated_by` FK, `old_status`, `new_status`, `remarks`, `created_at`).
6. **`notifications`**: User notifications (`id`, `user_id` FK, `complaint_id` FK, `title`, `message`, `is_read`, `created_at`).
7. **`feedback`**: Optional post-resolution feedback (`id`, `complaint_id` UNIQUE FK, `user_id` FK, `rating` 1–5, `comments`, `created_at`).

---

## API Endpoint Documentation

### Health & Authentication
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Verifies Express server and MySQL pool connectivity |
| `POST` | `/api/auth/register` | Public | Registers a `student_staff` account and returns JWT |
| `POST` | `/api/auth/login` | Public | Authenticates any active user and returns JWT + profile |
| `GET` | `/api/auth/me` | Authenticated | Returns current user profile |

### Student / Staff & Shared Complaint Endpoints
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/complaints/categories` | Authenticated | Lists active complaint categories |
| `POST` | `/api/complaints` | `student_staff` | Submits a complaint (`multipart/form-data`, optional `image`) |
| `GET` | `/api/complaints/my` | `student_staff` | Lists logged-in user's complaints (`?status=`, `?search=`) |
| `GET` | `/api/complaints/:id` | Authenticated | Returns complaint details, timeline, and feedback (role-scoped) |
| `PATCH` | `/api/complaints/:id/confirm` | `student_staff` (owner) | Confirms `Resolved` complaint (`Resolved` → `Closed`); feedback optional |
| `POST` | `/api/complaints/:id/feedback` | `student_staff` (owner) | Submits optional rating (1–5) and comments on a `Closed` complaint |

### Admin Endpoints (`role = 'admin'`)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/complaints` | Lists all complaints (`?status=`, `?priority=`, `?department_id=`, `?search=`) |
| `PATCH` | `/api/admin/complaints/:id/priority` | Updates `final_priority` (`Low`, `Medium`, `High`) |
| `PATCH` | `/api/admin/complaints/:id/assign` | Reviews priority, assigns department + maintenance staff, sets status to `Assigned` |
| `GET` | `/api/admin/departments` | Lists departments with active staff and complaint counts |
| `POST` | `/api/admin/departments` | Creates a new department |
| `GET` | `/api/admin/users` | Lists users (`?role=`, `?active=true`) |
| `POST` | `/api/admin/users` | Creates a user (e.g., Maintenance Staff assigned to a department) |
| `PATCH` | `/api/admin/users/:id/status` | Activates or deactivates a user (`{ "is_active": true/false }`) |
| `GET` | `/api/admin/reports` | Returns summary KPIs, status/priority/department/category breakdowns, staff workload, and avg rating |

### Maintenance Staff Endpoints (`role = 'maintenance'`)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/staff/complaints` | Returns staff KPI stats and assigned complaints (`?status=`, `?search=`) |
| `GET` | `/api/staff/complaints/:id` | Returns full details, image, student info, and remarks history (assigned staff only) |
| `PATCH` | `/api/staff/complaints/:id/status` | Updates status (`Assigned` → `In Progress`, `In Progress` → `Resolved`) with remarks and student notification |

### Notifications Endpoints (Authenticated)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/notifications` | Lists latest 30 notifications and unread count |
| `PATCH` | `/api/notifications/:id/read` | Marks a notification as read |
| `PATCH` | `/api/notifications/read-all` | Marks all notifications for the current user as read |

---

## Installation & Execution Instructions

1. **Install dependencies:**
   ```powershell
   npm install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env` and set your MySQL password and JWT secret:
   ```env
   PORT=3000
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=smart_campus_db
   JWT_SECRET=your_secret_key
   JWT_EXPIRES_IN=1d
   ```
3. **Initialize & seed MySQL database:**
   ```powershell
   npm run db:init
   ```
   *(Alternatively, execute `database/schema.sql` and `database/seed.sql` in MySQL Workbench.)*
4. **Start the server:**
   ```powershell
   npm start
   ```
5. **Open in browser:**
   Visit `http://localhost:3000`

### Starter Demo Accounts (Password: `Password@123`)
- **Student / Staff:** `student@campus.edu`
- **Admin:** `admin@campus.edu`
- **Maintenance Staff (Electrical):** `electrical.staff@campus.edu`
- **Maintenance Staff (IT & Network):** `it.staff@campus.edu`

---

## Verification & Testing Summary

- **Automated Backend E2E & Security Verification (`e2e_phase6.js`):**
  - Verified all 7 MySQL tables and `fk_complaints_user` `ON DELETE RESTRICT` constraint.
  - Verified `/api/health`, `401` unauthenticated guard, `400` malformed JSON handling, and `400` missing-field validation.
  - Verified strict RBAC isolation across `student_staff`, `admin`, and `maintenance` routes (`403` on cross-role access and cross-staff access).
  - Verified complete 5-state lifecycle (`Pending → Assigned → In Progress → Resolved → Closed`), notifications, `complaint_updates` history, confirmation without feedback, and optional post-close feedback.
- **JavaScript Syntax Checks (`node -c`):**
  - Verified all `.js` files across backend and frontend pass syntax checks with exit code `0`.

---

## Known Limitations

1. **Local Image Storage:** Uploaded images are stored on local disk (`uploads/complaints/`) rather than cloud object storage; suitable for campus/local hosting.
2. **In-App Notifications Only:** Notifications appear in the dashboard notification bell rather than external email or SMS delivery.
3. **Bootstrap 5 CDN:** Frontend stylesheets and icons load from jsDelivr CDN and require internet access in the browser (offline environments would need local Bootstrap assets).
4. **No Password Reset Flow:** Admin can deactivate/create accounts, but self-service "Forgot Password" email reset is outside the current scope.
5. **Browser Responsiveness & Visual Layout:** Verified via Bootstrap 5 responsive grid/components in code; final visual inspection across desktop and mobile viewports requires manual browser testing.
