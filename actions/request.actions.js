const pool = require('../db');

/* =======================
   HELPERS
======================= */

function generateTransactionNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `TXN-${y}${m}${d}-${rand}`;
}

function addDays(dateInput, days) {
  const date = new Date(dateInput);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + Number(days || 0));
  return date;
}

// Barangay office hours for releasing documents: Monday–Friday, 8:00 AM – 4:30 PM (Philippine time)
const OFFICE_HOURS = { open: '08:00', close: '16:30', label: 'Monday to Friday, 8:00 AM – 4:30 PM' };

/** Day of week (0 = Sunday) for a "YYYY-MM-DD" date. */
function weekdayOf(ymd) {
  return new Date(`${ymd}T12:00:00Z`).getUTCDay();
}
const isWeekday = ymd => { const d = weekdayOf(ymd); return d >= 1 && d <= 5; };

/** Add N working days (Mon–Fri) to a date; 0 days lands on the same day or the next weekday. */
function addBusinessDays(dateInput, days) {
  const date = new Date(dateInput);
  date.setHours(0, 0, 0, 0);
  const isWork = d => d.getDay() >= 1 && d.getDay() <= 5;
  while (!isWork(date)) date.setDate(date.getDate() + 1);
  let left = Number(days || 0);
  while (left > 0) {
    date.setDate(date.getDate() + 1);
    if (isWork(date)) left -= 1;
  }
  return date;
}

/** "HH:MM" within office hours? */
function isWithinOfficeHours(hhmm) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm || '') && hhmm >= OFFICE_HOURS.open && hhmm <= OFFICE_HOURS.close;
}

/** "14:30" → "2:30 PM" */
function formatTime12(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return '';
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "2026-12-01", "09:00" → "Tuesday, December 1, 2026 at 9:00 AM" */
function formatRelease(ymd, hhmm) {
  if (!ymd) return '';
  const date = new Date(`${String(ymd).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-PH', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return hhmm ? `${date} at ${formatTime12(hhmm)}` : date;
}

function toDateInput(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/* =======================
   LOGS
======================= */

async function createRequestLog(data) {
  await pool.query(
    `
    INSERT INTO request_logs
      (request_id, action_type, old_status, new_status,
       old_release_date, new_release_date,
       remarks, changed_by_user_id, changed_by_role)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    `,
    [
      data.requestId,
      data.actionType,
      data.oldStatus,
      data.newStatus,
      data.oldReleaseDate || null,
      data.newReleaseDate || null,
      data.remarks || null,
      data.changedByUserId || null,
      data.changedByRole || null
    ]
  );
}

/* =======================
   DOCUMENTS
======================= */

async function getAvailableDocuments() {
  const { rows } = await pool.query(
    `
    SELECT document_id, document_name, description, price, processing_days
    FROM documents
    WHERE is_active = true
    ORDER BY document_name ASC
    `
  );
  return rows;
}

/* =======================
   RESIDENT
======================= */

async function getResidentStats(residentId) {
  const { rows } = await pool.query(
    `
    SELECT
      COUNT(*) AS total_requests,
      SUM(CASE WHEN status = 'Pending Approval' THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS processing_count,
      SUM(CASE WHEN status = 'Ready for Pickup' THEN 1 ELSE 0 END) AS ready_count,
      SUM(CASE WHEN status = 'Declined' THEN 1 ELSE 0 END) AS declined_count
    FROM requests
    WHERE resident_id = $1
    `,
    [residentId]
  );
  return rows[0];
}

async function getResidentRequests(residentId, filter = 'all') {
  let sql = `
    SELECT *
    FROM requests
    WHERE resident_id = $1
  `;
  const params = [residentId];

  if (filter === 'pending') {
    sql += ` AND status = 'Pending Approval'`;
  } else if (filter === 'ready') {
    sql += ` AND status = 'Ready for Pickup'`;
  } else if (filter !== 'all') {
    sql += ` AND status = $2`;
    params.push(filter);
  }

  sql += ` ORDER BY created_at ASC`;

  const { rows } = await pool.query(sql, params);
  return rows;
}

/* =======================
   STAFF / CAPTAIN
======================= */

async function getRequestsByRole(role, filter = 'all') {
  if (!role) return [];

  let baseWhere = '1=1';
  if (role === 'captain') {
    baseWhere = `r.status IN ('Pending Approval','Approved','Declined','Ready for Pickup','Claimed')`;
  } else if (role === 'staff') {
    baseWhere = `r.status IN ('Approved','Ready for Pickup','Claimed')`;
  }

  let sql = `
    SELECT
      r.*,
      to_char(r.release_time, 'HH24:MI') AS release_time,
      res.last_name || ', ' || res.first_name AS resident_name,
      res.gender,
      COALESCE(NULLIF(r.valid_id_path, ''), res.valid_id_path) AS valid_id_path,
      COALESCE(r.valid_id_type, res.valid_id_type) AS valid_id_type
    FROM requests r
    JOIN residents res ON res.resident_id = r.resident_id
    WHERE ${baseWhere}
  `;
  const params = [];

  if (filter !== 'all') {
    sql += ` AND r.status = $1`;
    params.push(filter);
  }

  sql += ` ORDER BY r.created_at ASC`;

  const { rows } = await pool.query(sql, params);
  return rows;
}

async function getRequestById(requestId) {
  const { rows } = await pool.query(
    `
    SELECT
      r.request_id,
      r.resident_id,
      r.transaction_no,
      r.document_name,
      r.document_id,
      r.price_at_request,
      r.processing_days_at_request,
      r.purpose,
      r.status,
      r.suggested_release_date,
      r.release_date,
      to_char(r.release_time, 'HH24:MI') AS release_time,
      r.captain_notes,
      r.staff_notes,
      r.processed_by,
      r.claimed_at,
      r.document_fields,
      r.document_generated_at,
      r.document_updated_at,
      r.created_at,
      r.updated_at,
      res.last_name || ', ' || res.first_name AS resident_name,
      res.first_name,
      res.middle_name,
      res.last_name,
      res.suffix,
      res.gender,
      res.email,
      r.contact_number,
      COALESCE(r.valid_id_type, res.valid_id_type) AS valid_id_type,
      ((r.valid_id_path IS NOT NULL AND r.valid_id_path NOT LIKE 'missing:%') OR (res.valid_id_path IS NOT NULL AND res.valid_id_path NOT LIKE 'missing:%')) AS has_valid_id,
      res.phone_number,
      res.address,
      res.birth_date
    FROM requests r
    JOIN residents res ON res.resident_id = r.resident_id
    WHERE r.request_id = $1
    LIMIT 1
    `,
    [requestId]
  );
  return rows[0];
}

async function getRequestLogs(requestId) {
  const { rows } = await pool.query(
    `
    SELECT *
    FROM request_logs
    WHERE request_id = $1
    ORDER BY created_at DESC, log_id DESC
    `,
    [requestId]
  );
  return rows;
}

async function getRoleCounts(role) {
  let where = '1=1';
  if (role === 'captain') where = `status IN ('Pending Approval','Approved','Declined','Ready for Pickup','Claimed')`;
  if (role === 'staff') where = `status IN ('Approved','Ready for Pickup','Claimed')`;

  const { rows } = await pool.query(
    `
    SELECT
      COUNT(*) AS total_requests,
      SUM(CASE WHEN status = 'Pending Approval' THEN 1 ELSE 0 END) AS pending_approval,
      SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved_count,
      SUM(CASE WHEN status = 'Ready for Pickup' THEN 1 ELSE 0 END) AS ready_count,
      SUM(CASE WHEN status = 'Claimed' THEN 1 ELSE 0 END) AS claimed_count,
      SUM(CASE WHEN status = 'Declined' THEN 1 ELSE 0 END) AS declined_count
    FROM requests
    WHERE ${where}
    `
  );
  return rows[0];
}

module.exports = {
  generateTransactionNumber,
  addDays,
  addBusinessDays,
  isWeekday,
  isWithinOfficeHours,
  formatTime12,
  formatRelease,
  OFFICE_HOURS,
  toDateInput,
  createRequestLog,
  getAvailableDocuments,
  getResidentStats,
  getResidentRequests,
  getRequestsByRole,
  getRequestById,
  getRequestLogs,
  getRoleCounts
};