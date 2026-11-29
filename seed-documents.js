/**
 * Sets the document list to the official Frontline Services of the
 * Office of the Barangay Secretary, Barangay Mabayuan.
 *
 *   node seed-documents.js
 *
 * - Fees follow the Barangay Mabayuan Citizen's Charter (2025, 2nd edition) and are applied every run.
 * - Adds any missing document; keeps the processing time of documents that already exist.
 *   (The Captain can still change fees in Captain → Documents.)
 * - Every other document is made UNAVAILABLE (not deleted), so past requests keep their history.
 * Safe to run more than once.
 */
require('dotenv').config();
const pool = require('./db');

const OFFICIAL = [
  { name: 'Barangay Clearance', price: 50, days: 2, description: 'Certifies that you are a resident in good standing. Often required for employment and permits.' },
  { name: 'Certificate of Residency', price: 50, days: 1, description: 'Proof that you live in Barangay Mabayuan.' },
  { name: 'Certificate of Living Together', price: 50, days: 1, description: 'Certifies that two persons live together as partners in the barangay.' },
  { name: 'Certificate of Guardianship', price: 50, days: 1, description: 'Certifies a person as the guardian of a minor or dependent.' },
  { name: 'Certificate of Vehicle Inspection/Renewal', price: 50, days: 1, description: 'Barangay certification for vehicle inspection or registration renewal.' },
  { name: 'Certificate of Business Closure', price: 50, days: 1, description: 'Certifies that a business in the barangay has stopped operating.' },
  { name: 'Certificate of Indigency', price: 0, days: 1, description: 'For medical, financial or legal assistance.' },
  { name: 'Certificate of Low-Income', price: 0, days: 1, description: 'Certifies a low household income, for assistance or scholarships.' },
  { name: 'Certificate of First Time Jobseeker', price: 0, days: 1, description: 'Free for first-time jobseekers under the First Time Jobseekers Assistance Act (RA 11261).' },
  { name: 'Certificate of Business Endorsement', price: 0, days: 2, description: 'Barangay endorsement needed when applying for a business permit.' },
  { name: 'Certificate of Lot Occupancy (Lot Certification)', price: 200, days: 1, description: 'Certifies occupancy of a lot within Barangay Mabayuan.' },
];

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const keepIds = [];
    for (const d of OFFICIAL) {
      const { rows } = await client.query('SELECT document_id, description FROM documents WHERE LOWER(document_name) = LOWER($1) LIMIT 1', [d.name]);
      if (rows.length) {
        // Existing: keep its fee and processing time; make sure it's available; add a description if missing
        await client.query(
          `UPDATE documents SET is_active = true, document_name = $2, description = COALESCE(NULLIF(description, ''), $3), price = $4 WHERE document_id = $1`,
          [rows[0].document_id, d.name, d.description, d.price]);
        keepIds.push(rows[0].document_id);
        console.log(`kept      ${d.name}  (fee ₱${d.price.toFixed(2)})`);
      } else {
        const { rows: [ins] } = await client.query(
          `INSERT INTO documents (document_name, description, price, processing_days, is_active) VALUES ($1, $2, $3, $4, true) RETURNING document_id`,
          [d.name, d.description, d.price, d.days]);
        keepIds.push(ins.document_id);
        console.log(`added     ${d.name}  (₱${d.price.toFixed(2)}, ${d.days} day${d.days === 1 ? '' : 's'})`);
      }
    }
    const { rows: off } = await client.query(
      `UPDATE documents SET is_active = false WHERE is_active = true AND NOT (document_id = ANY($1::int[])) RETURNING document_name`, [keepIds]);
    off.forEach(r => console.log(`hidden    ${r.document_name}  (not on the official list; history kept)`));
    await client.query('COMMIT');
    console.log(`\nDone: ${OFFICIAL.length} documents available.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Failed — nothing was changed:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
