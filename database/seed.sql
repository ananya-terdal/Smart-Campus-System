-- Smart Campus Complaint and Service Management System
-- Seed Data for Departments, Categories, and Starter Accounts
-- Default password for all starter accounts: Password@123

USE smart_campus_db;

INSERT IGNORE INTO departments (name, description) VALUES
  ('Electrical', 'Power outages, lighting, fans, switches, and electrical panels'),
  ('Plumbing', 'Water supply, pipe leaks, restrooms, and drainage'),
  ('IT & Network', 'Wi-Fi, LAN ports, projectors, lab PCs, and smart boards'),
  ('Carpentry & Civil', 'Doors, windows, benches, locks, flooring, and masonry'),
  ('Housekeeping', 'Classroom/corridor cleaning, waste disposal, and sanitation'),
  ('General Maintenance', 'HVAC, lifts, campus signage, and miscellaneous repairs');

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'Electrical & Lighting', id FROM departments WHERE name = 'Electrical';

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'Water & Plumbing', id FROM departments WHERE name = 'Plumbing';

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'Internet & Wi-Fi', id FROM departments WHERE name = 'IT & Network';

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'Classroom / Lab Equipment', id FROM departments WHERE name = 'IT & Network';

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'Furniture & Carpentry', id FROM departments WHERE name = 'Carpentry & Civil';

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'Cleanliness & Housekeeping', id FROM departments WHERE name = 'Housekeeping';

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'AC / Ventilation', id FROM departments WHERE name = 'General Maintenance';

INSERT IGNORE INTO categories (name, default_department_id)
SELECT 'Other Campus Issue', id FROM departments WHERE name = 'General Maintenance';

-- Starter Users (password: Password@123)
INSERT IGNORE INTO users (full_name, email, password_hash, phone, campus_id, role, department_id)
VALUES
  ('Campus Admin', 'admin@campus.edu', '$2a$10$xCuS4GbwtpqZRr6KomrmTuW2INHpZmjXlVMOUpex/16zoPvmXg4Xa', '9800000001', 'ADM-001', 'admin', NULL),
  ('Ananya Student', 'student@campus.edu', '$2a$10$xCuS4GbwtpqZRr6KomrmTuW2INHpZmjXlVMOUpex/16zoPvmXg4Xa', '9800000004', 'STU-2026-01', 'student_staff', NULL);

INSERT IGNORE INTO users (full_name, email, password_hash, phone, campus_id, role, department_id)
SELECT 'Ramesh Kumar', 'electrical.staff@campus.edu', '$2a$10$xCuS4GbwtpqZRr6KomrmTuW2INHpZmjXlVMOUpex/16zoPvmXg4Xa', '9800000002', 'STF-101', 'maintenance', id
FROM departments WHERE name = 'Electrical';

INSERT IGNORE INTO users (full_name, email, password_hash, phone, campus_id, role, department_id)
SELECT 'Priya Sharma', 'it.staff@campus.edu', '$2a$10$xCuS4GbwtpqZRr6KomrmTuW2INHpZmjXlVMOUpex/16zoPvmXg4Xa', '9800000003', 'STF-102', 'maintenance', id
FROM departments WHERE name = 'IT & Network';
