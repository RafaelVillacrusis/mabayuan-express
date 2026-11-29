/**
 * Official document templates (Word files in /templates/documents — never served to residents).
 *
 * Each template has [PLACEHOLDER] tags. A field is filled by:
 *   - 'resident' → asked on the Request a Document form
 *   - 'auto'     → taken from the resident's profile when the Captain approves (staff can edit)
 *   - 'office'   → filled by the office; starts with a default value (staff can edit)
 *
 * Values are stored on requests.document_fields (JSONB). The .docx is built on demand from the
 * template + those values, so a staff edit is reflected the next time it is opened or printed.
 */
const fs = require('fs');
const path = require('path');
const PizZip = require('pizzip');
const Docxtemplater = require('docxtemplater');

const TEMPLATE_DIR = path.join(__dirname, '../templates/documents');
const BLANK = '____________________';
const MAX_LEN = { text: 150, textarea: 300 };

const OTHERS = 'Others';
const CIVIL = { key: 'CIVIL_STATUS', label: 'Civil status', type: 'select', who: 'resident', required: true, options: ['Single', 'Married', 'Widowed', 'Separated', 'Annulled'] };
const DATE_ISSUED = { key: 'DATE', label: 'Date issued', type: 'date', who: 'auto' };
const name = (key, label = 'Full name') => ({ key, label, type: 'text', who: 'auto', from: 'name' });
const STREET = { key: 'COMPLETE_ADDRESS', label: 'Address (house no. / street)', type: 'text', who: 'auto', from: 'street' };
const AGE = { key: 'AGE', label: 'Age', type: 'text', who: 'auto', from: 'age' };

const TEMPLATES = [
  {
    id: 'clearance', file: 'clearance.docx', match: /clearance/i,
    purposes: ['Employment', 'Business requirement', 'Bank or loan application', 'Police / NBI clearance', 'Travel', 'Government transaction', OTHERS],
    fields: [name('FULL_NAME'), AGE, CIVIL, STREET,
      { key: 'CLEARANCE_STATUS', label: 'Clearance finding', type: 'textarea', who: 'office', default: 'no derogatory record on file in this office' },
      DATE_ISSUED],
  },
  {
    id: 'residency', file: 'residency.docx', match: /residen(cy|ce)/i,
    purposes: ['School requirement', 'Scholarship', 'Employment', 'Bank or loan application', 'Government transaction', OTHERS],
    fields: [name('FULL_NAME'), AGE, CIVIL, STREET,
      { key: 'RESIDENCY_START_DATE', label: 'Living in Barangay Mabayuan since', type: 'date', who: 'resident', required: true, past: true },
      DATE_ISSUED],
  },
  {
    id: 'living-together', file: 'living-together.docx', match: /living\s*together|cohabit/i,
    purposes: ['Housing or loan application', 'SSS / PhilHealth / Pag-IBIG', 'Insurance claim', 'Employment benefits', 'Travel or visa', OTHERS],
    fields: [name('PARTNER_1_NAME', 'Your full name'),
      { key: 'PARTNER_2_NAME', label: "Partner's full name", type: 'text', who: 'resident', required: true },
      STREET,
      { key: 'COHABITATION_START_DATE', label: 'Living together since', type: 'date', who: 'resident', required: true, past: true },
      DATE_ISSUED],
  },
  {
    id: 'guardianship', file: 'guardianship.docx', match: /guardian/i,
    purposes: ['School enrollment', 'Medical or hospital requirement', 'Travel', 'Government benefits', 'Scholarship', OTHERS],
    fields: [name('GUARDIAN_NAME', "Guardian's full name (you)"), STREET,
      { key: 'RELATIONSHIP', label: 'Your relationship to the child', type: 'text', who: 'resident', required: true, suggest: ['mother', 'father', 'grandmother', 'grandfather', 'aunt', 'uncle', 'elder sibling', 'legal guardian'] },
      { key: 'CHILD_NAME', label: "Child's full name", type: 'text', who: 'resident', required: true },
      { key: 'CHILD_BIRTHDATE', label: "Child's date of birth", type: 'date', who: 'resident', required: true, past: true },
      DATE_ISSUED],
  },
  {
    id: 'vehicle', file: 'vehicle.docx', match: /vehicle/i,
    purposes: ['Vehicle registration renewal', 'LTO inspection', 'Tricycle franchise (MTOP)', 'Transfer of ownership', OTHERS],
    fields: [name('OWNER_NAME', "Owner's full name"), STREET,
      { key: 'VEHICLE_TYPE', label: 'Vehicle type', type: 'text', who: 'resident', required: true, suggest: ['Motorcycle', 'Tricycle', 'Car', 'SUV', 'Van', 'Jeepney', 'Truck'] },
      { key: 'VEHICLE_MODEL', label: 'Make / model', type: 'text', who: 'resident', required: true, placeholder: 'e.g. Honda Click 125i' },
      { key: 'PLATE_NUMBER', label: 'Plate number', type: 'text', who: 'resident', required: true, upper: true },
      { key: 'MOTOR_NUMBER', label: 'Motor / engine number', type: 'text', who: 'resident', required: true, upper: true },
      { key: 'CHASSIS_NUMBER', label: 'Chassis number', type: 'text', who: 'resident', required: true, upper: true },
      { key: 'VERIFICATION_RESULT', label: 'Barangay verification result', type: 'textarea', who: 'office', default: 'Verified — the vehicle information matches the documents presented' },
      DATE_ISSUED],
  },
  {
    id: 'business-closure', file: 'business-closure.docx', match: /closure/i,
    purposes: ['Retirement of business permit (BPLO)', 'BIR closure of registration', 'DTI cancellation', OTHERS],
    fields: [
      { key: 'BUSINESS_NAME', label: 'Business name', type: 'text', who: 'resident', required: true },
      name('OWNER_NAME', "Owner's full name"),
      { key: 'BUSINESS_ADDRESS', label: 'Business address', type: 'text', who: 'resident', required: true, placeholder: 'House no. / street' },
      { key: 'CLOSURE_DATE', label: 'Date the business closed', type: 'date', who: 'resident', required: true, past: true },
      { key: 'CLOSURE_REASON', label: 'Reason for closure', type: 'textarea', who: 'resident', required: true },
      DATE_ISSUED],
  },
  {
    id: 'indigency', file: 'indigency.docx', match: /indigen/i,
    purposes: ['Medical', 'Financial assistance', 'Burial assistance', 'Educational', 'Legal', OTHERS],
    fields: [name('NAME'), { key: 'ADDRESS', label: 'Complete address', type: 'text', who: 'auto', from: 'fullAddress' }, DATE_ISSUED],
  },
  {
    id: 'low-income', file: 'low-income.docx', match: /low[\s-]*income/i,
    purposes: ['Scholarship', 'Medical assistance', 'Financial assistance', 'Government program (DSWD / 4Ps)', 'School requirement', OTHERS],
    fields: [name('FULL_NAME'), STREET,
      { key: 'OCCUPATION', label: 'Occupation', type: 'text', who: 'resident', required: true, placeholder: 'e.g. Tricycle driver, Unemployed' },
      { key: 'MONTHLY_INCOME', label: 'Monthly household income (₱)', type: 'money', who: 'resident', required: true },
      { key: 'ASSESSMENT_BASIS', label: 'Basis of assessment', type: 'text', who: 'office', default: "Applicant's declaration" },
      DATE_ISSUED],
  },
  {
    id: 'first-time-jobseeker', file: 'first-time-jobseeker.docx', match: /first[\s-]*time\s*job/i,
    fixedPurpose: 'Availing the benefits of RA 11261 (First Time Jobseekers Assistance Act)',
    fields: [name('FULL_NAME'), STREET, DATE_ISSUED],
  },
  {
    id: 'business-endorsement', file: 'business-endorsement.docx', match: /endorsement/i,
    purposes: ['New business permit application', 'Business permit renewal', 'DTI / SEC registration', 'Bank or loan application', OTHERS],
    fields: [name('OWNER_NAME', "Owner's full name"),
      { key: 'BUSINESS_NAME', label: 'Business name', type: 'text', who: 'resident', required: true },
      { key: 'BUSINESS_ADDRESS', label: 'Business address', type: 'text', who: 'resident', required: true, placeholder: 'House no. / street' },
      { key: 'BUSINESS_TYPE', label: 'Nature of business', type: 'text', who: 'resident', required: true, placeholder: 'e.g. Sari-sari store, Carinderia' },
      DATE_ISSUED],
  },
  {
    id: 'lot-occupancy', file: 'lot-occupancy.docx', match: /lot\s*(occupancy|cert)/i,
    fixedPurpose: 'Lot occupancy certification',
    fields: [name('OCCUPANT_NAME', "Occupant's full name"),
      { key: 'LOT_ADDRESS', label: 'Lot address', type: 'text', who: 'resident', required: true, placeholder: 'House no. / street' },
      { key: 'LOT_NUMBER', label: 'Lot number', type: 'text', who: 'resident', required: true },
      { key: 'LOT_AREA', label: 'Lot area', type: 'text', who: 'resident', required: true, placeholder: 'e.g. 120 sq. m.' },
      { key: 'OCCUPANCY_START_DATE', label: 'Occupying the lot since', type: 'date', who: 'resident', required: true, past: true },
      DATE_ISSUED],
  },
];

// PURPOSE is a field of every template that has purpose choices
const PURPOSE_FIELD = { key: 'PURPOSE', label: 'Purpose', type: 'text', who: 'resident' };

/** The template for a document name, or null when none matches. Business closure/endorsement are checked before clearance. */
function templateFor(documentName) {
  const n = String(documentName || '');
  return TEMPLATES.find(t => t.match.test(n)) || null;
}

/** All fields of a template, PURPOSE included, in the order staff see them. */
function allFields(t) {
  if (!t) return [];
  if (!t.purposes) return t.fields;
  const out = [...t.fields];
  out.splice(out.length - 1, 0, PURPOSE_FIELD); // just before "Date issued"
  return out;
}

/** What the request form needs for one document — no file, no office fields. */
function residentForm(t) {
  if (!t) return null;
  return {
    purposes: t.purposes || null,
    fixed_purpose: t.fixedPurpose || null,
    fields: t.fields.filter(f => f.who === 'resident').map(publicField),
  };
}
function publicField(f) {
  const { key, label, type, required, options, suggest, placeholder, past, upper } = f;
  return { key, label, type, required: !!required, options, suggest, placeholder, past: !!past, upper: !!upper };
}

/* ── Values ────────────────────────────────────────────────────────────── */
const ISO = /^\d{4}-\d{2}-\d{2}$/;
function isRealDate(iso) {
  if (!ISO.test(iso || '')) return false;
  const d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}
const todayPH = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();

/**
 * Checks one field's value. Returns { value } or { error }.
 * `strict` = the resident's form (required fields must be filled).
 */
function checkValue(f, raw, { strict }) {
  let v = f.type === 'textarea' ? String(raw ?? '').trim().replace(/[ \t]+/g, ' ') : clean(raw);
  if (!v) return f.required && strict ? { error: `Please fill in "${f.label}".` } : { value: '' };
  if (f.type === 'date') {
    if (!isRealDate(v)) return { error: `"${f.label}" is not a valid date.` };
    if (f.past && v > todayPH()) return { error: `"${f.label}" can't be in the future.` };
    if (v < '1900-01-01') return { error: `"${f.label}" is not a valid date.` };
    return { value: v };
  }
  if (f.type === 'money') {
    const n = Number(v.replace(/[₱,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0 || n > 10000000) return { error: `"${f.label}" must be an amount in pesos.` };
    return { value: String(Math.round(n * 100) / 100) };
  }
  if (f.type === 'select' && f.options && !f.options.includes(v)) return { error: `Please choose a valid "${f.label}".` };
  const max = MAX_LEN[f.type] || MAX_LEN.text;
  if (v.length > max) return { error: `"${f.label}" must be ${max} characters or fewer.` };
  if (f.upper) v = v.toUpperCase();
  return { value: v };
}

/**
 * Validates the resident's form. Returns { values, purpose } or { error, field }.
 * `input` = { PURPOSE_CHOICE, PURPOSE_OTHER, <KEY>: value }
 */
function validateResidentInput(t, input = {}) {
  const values = {};
  let purpose;
  if (t.purposes) {
    const choice = clean(input.PURPOSE_CHOICE);
    if (!choice) return { error: 'Please choose the purpose of your request.', field: 'purpose' };
    if (!t.purposes.includes(choice)) return { error: 'Please choose one of the listed purposes.', field: 'purpose' };
    if (choice === OTHERS) {
      const other = clean(input.PURPOSE_OTHER);
      if (other.length < 3) return { error: 'Please describe the purpose of your request.', field: 'purpose_other' };
      if (other.length > 150) return { error: 'The purpose must be 150 characters or fewer.', field: 'purpose_other' };
      purpose = other;
    } else purpose = choice;
    // Reads as part of a sentence: "issued … for employment."
    values.PURPOSE = /^[A-Z][a-z]/.test(purpose) ? purpose[0].toLowerCase() + purpose.slice(1) : purpose;
  } else purpose = t.fixedPurpose;

  for (const f of t.fields.filter(x => x.who === 'resident')) {
    const r = checkValue(f, input[f.key], { strict: true });
    if (r.error) return { error: r.error, field: f.key };
    values[f.key] = r.value;
  }
  return { values, purpose };
}

/** Validates staff edits: any field may be changed, nothing is required (blank prints as a line). Only the fields sent are returned. */
function validateStaffInput(t, input = {}) {
  const values = {};
  for (const f of allFields(t)) {
    if (!Object.prototype.hasOwnProperty.call(input, f.key)) continue; // not sent → keep the saved value
    const r = checkValue(f, input[f.key], { strict: false });
    if (r.error) return { error: r.error, field: f.key };
    values[f.key] = r.value;
  }
  return { values };
}

function fullName(p) {
  return [p.first_name, p.middle_name, p.last_name, p.suffix].map(clean).filter(Boolean).join(' ');
}
/** "111 Otero Avenue, Mabayuan, Olongapo City" → "111 Otero Avenue" (the template adds the barangay and city). */
function streetOnly(address) {
  return clean(address)
    .replace(/[,\s]*(zambales|philippines)\b.*$/i, '')
    .replace(/[,\s]*olongapo(\s+city)?\b.*$/i, '')
    .replace(/[,\s]*(brgy\.?|barangay)?\s*mabayuan\b.*$/i, '')
    .replace(/[,\s]+$/, '');
}
function ageOn(birthDate, onIso) {
  if (!birthDate) return '';
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return '';
  // birth_date comes back as a JS Date at midnight Philippine time
  const bIso = new Date(b.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const [by, bm, bd] = bIso.split('-').map(Number);
  const [ty, tm, td] = onIso.split('-').map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age--;
  return age >= 0 && age < 130 ? String(age) : '';
}

/**
 * The complete set of values for the printed document: what is already saved, then the
 * resident's profile for 'auto' fields, then office defaults. Saved values always win.
 * @param request row with document_name, purpose, document_fields
 * @param resident row with first_name, middle_name, last_name, suffix, address, birth_date
 */
function buildValues(t, request, resident, { issuedOn = todayPH() } = {}) {
  const saved = request.document_fields || {};
  const date = isRealDate(saved.DATE) ? saved.DATE : issuedOn;
  const street = streetOnly(resident.address);
  const auto = {
    name: fullName(resident),
    street,
    fullAddress: street ? `${street}, Barangay Mabayuan, Olongapo City` : 'Barangay Mabayuan, Olongapo City',
    age: ageOn(resident.birth_date, date),
  };
  const out = {};
  for (const f of allFields(t)) {
    if (Object.prototype.hasOwnProperty.call(saved, f.key)) { out[f.key] = saved[f.key]; continue; }
    if (f.key === 'DATE') out.DATE = date;
    else if (f.key === 'PURPOSE') out.PURPOSE = clean(request.purpose);
    else if (f.who === 'auto') out[f.key] = auto[f.from] || '';
    else if (f.who === 'office') out[f.key] = f.default || '';
    else out[f.key] = '';
  }
  return out;
}

const longDate = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
const pesoText = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Values as they read on paper. Blank values print as a line to fill in by hand. */
function printableValues(t, values) {
  const out = {};
  for (const f of allFields(t)) {
    const v = values[f.key];
    if (v === undefined || v === null || v === '') { out[f.key] = BLANK; continue; }
    if (f.type === 'date' && isRealDate(v)) out[f.key] = longDate(v);
    else if (f.type === 'money' && Number.isFinite(Number(v))) out[f.key] = pesoText(v);
    else out[f.key] = String(v);
  }
  return out;
}

/** Builds the filled .docx. Returns a Buffer. */
function renderDocx(t, values) {
  const zip = new PizZip(fs.readFileSync(path.join(TEMPLATE_DIR, t.file)));
  const doc = new Docxtemplater(zip, {
    delimiters: { start: '[', end: ']' },
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => BLANK,
  });
  doc.render(printableValues(t, values));
  return doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** Safe download name, e.g. "Barangay Clearance - Dela Cruz, Juan - TXN-2026-0001.docx" */
function downloadName(request) {
  const base = [request.document_name, request.resident_name, request.transaction_no].filter(Boolean).join(' - ');
  return base.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 150) + '.docx';
}

/** Field list for the staff editor (labels, types and who fills each one). */
function staffFields(t) {
  return allFields(t).map(f => ({ ...publicField(f), who: f.who, required: false }));
}

module.exports = {
  TEMPLATES,
  templateFor,
  allFields,
  residentForm,
  staffFields,
  validateResidentInput,
  validateStaffInput,
  buildValues,
  printableValues,
  renderDocx,
  downloadName,
  streetOnly,
  ageOn,
  todayPH,
};

/* ── Saved on the request ─────────────────────────────────────────────── */
const pool = require('../db');
const PRINTABLE_STATUSES = ['Approved', 'Ready for Pickup', 'Claimed'];

/**
 * Fills every template value for a request and saves it (called when the Captain approves).
 * Already-saved values (the resident's answers, earlier staff edits) are kept.
 * Returns the template, or null when the document has no template.
 */
async function generateForRequest(request, { db = pool } = {}) {
  const t = templateFor(request.document_name);
  if (!t) return null;
  const values = buildValues(t, request, request);
  await db.query(
    `UPDATE requests SET document_fields = $2::jsonb, document_generated_at = COALESCE(document_generated_at, NOW()) WHERE request_id = $1`,
    [request.request_id, JSON.stringify(values)]);
  return t;
}

module.exports.PRINTABLE_STATUSES = PRINTABLE_STATUSES;
module.exports.generateForRequest = generateForRequest;
