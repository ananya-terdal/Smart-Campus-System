const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
require('dotenv').config();

async function initDatabase() {
  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT) || 3306;
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const dbName = process.env.DB_NAME || 'smart_campus_db';

  console.log(`Connecting to MySQL at ${host}:${port} as '${user}'...`);

  const connection = await mysql.createConnection({
    host,
    port,
    user,
    password,
    multipleStatements: true
  });

  try {
    const schemaPath = path.join(__dirname, 'schema.sql');
    let schemaSql = fs.readFileSync(schemaPath, 'utf8');

    // Allow custom DB_NAME from .env if different from smart_campus_db
    if (dbName !== 'smart_campus_db') {
      schemaSql = schemaSql.replace(/smart_campus_db/g, dbName);
    }

    await connection.query(schemaSql);
    console.log(`Database '${dbName}' and tables created/verified.`);

    await connection.query(`USE \`${dbName}\``);

    // Seed default departments
    const departments = [
      ['Electrical', 'Power outages, lighting, fans, switches, and electrical panels'],
      ['Plumbing', 'Water supply, pipe leaks, restrooms, and drainage'],
      ['IT & Network', 'Wi-Fi, LAN ports, projectors, lab PCs, and smart boards'],
      ['Carpentry & Civil', 'Doors, windows, benches, locks, flooring, and masonry'],
      ['Housekeeping', 'Classroom/corridor cleaning, waste disposal, and sanitation'],
      ['General Maintenance', 'HVAC, lifts, campus signage, and miscellaneous repairs']
    ];

    for (const [name, description] of departments) {
      await connection.query(
        'INSERT IGNORE INTO departments (name, description) VALUES (?, ?)',
        [name, description]
      );
    }

    const [deptRows] = await connection.query('SELECT id, name FROM departments');
    const deptMap = Object.fromEntries(deptRows.map((d) => [d.name, d.id]));

    // Seed default categories mapped to default departments
    const categories = [
      ['Electrical & Lighting', deptMap['Electrical']],
      ['Water & Plumbing', deptMap['Plumbing']],
      ['Internet & Wi-Fi', deptMap['IT & Network']],
      ['Classroom / Lab Equipment', deptMap['IT & Network']],
      ['Furniture & Carpentry', deptMap['Carpentry & Civil']],
      ['Cleanliness & Housekeeping', deptMap['Housekeeping']],
      ['AC / Ventilation', deptMap['General Maintenance']],
      ['Other Campus Issue', deptMap['General Maintenance']]
    ];

    for (const [name, defaultDeptId] of categories) {
      await connection.query(
        'INSERT IGNORE INTO categories (name, default_department_id) VALUES (?, ?)',
        [name, defaultDeptId || null]
      );
    }

    // Seed starter accounts (password for all demo accounts: Password@123)
    const demoPasswordHash = await bcrypt.hash('Password@123', 10);

    const starterUsers = [
      ['Campus Admin', 'admin@campus.edu', demoPasswordHash, '9800000001', 'ADM-001', 'admin', null],
      ['Ramesh Kumar', 'electrical.staff@campus.edu', demoPasswordHash, '9800000002', 'STF-101', 'maintenance', deptMap['Electrical']],
      ['Priya Sharma', 'it.staff@campus.edu', demoPasswordHash, '9800000003', 'STF-102', 'maintenance', deptMap['IT & Network']],
      ['Ananya Student', 'student@campus.edu', demoPasswordHash, '9800000004', 'STU-2026-01', 'student_staff', null]
    ];

    for (const u of starterUsers) {
      await connection.query(
        `INSERT IGNORE INTO users
          (full_name, email, password_hash, phone, campus_id, role, department_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        u
      );
    }

    console.log('Seed data inserted successfully.');
    console.log('Starter accounts (password: Password@123):');
    console.log('  Admin:             admin@campus.edu');
    console.log('  Maintenance (Elec):electrical.staff@campus.edu');
    console.log('  Maintenance (IT):  it.staff@campus.edu');
    console.log('  Student / Staff:   student@campus.edu');
  } finally {
    await connection.end();
  }
}

initDatabase().catch((err) => {
  console.error('Database initialization failed:', err.message);
  process.exit(1);
});
