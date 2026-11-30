/* Barangay Mabayuan boundary checks for resident addresses.
 * The outline in assets/data/mabayuan-boundary.json is simplified (PSA 2023 data), so points a short
 * distance outside it are still accepted (EDGE_TOLERANCE_M). Replace that file with a more detailed
 * outline any time; the client map and this check both read it. */
const path = require('path');

const BOUNDARY = require(path.join(__dirname, '../assets/data/mabayuan-boundary.json'));
const RING = BOUNDARY.geometry.coordinates[0];   // [lng, lat] pairs
const EDGE_TOLERANCE_M = 200;

// The other barangays of Olongapo City. An address that names one of them is not in Mabayuan.
const OTHER_BARANGAYS = ['Asinan', 'Banicain', 'Barretto', 'Baretto', 'East Bajac-Bajac', 'West Bajac-Bajac', 'Bajac-Bajac', 'Bajac Bajac',
  'East Tapinac', 'West Tapinac', 'Tapinac', 'Gordon Heights', 'Kalaklan', 'New Kalalake', 'Kalalake', 'New Cabalan', 'Old Cabalan', 'Cabalan',
  'New Ilalim', 'Ilalim', 'New Kababae', 'Kababae', 'Pag-asa', 'Pag asa', 'Santa Rita', 'Sta. Rita', 'Sta Rita'];

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Distance in metres from a point to the outline (local flat projection; fine at barangay scale).
function distanceToRing(lng, lat, ring) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540;
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const ax = (ring[i][0] - lng) * kx, ay = (ring[i][1] - lat) * ky;
    const bx = (ring[i + 1][0] - lng) * kx, by = (ring[i + 1][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

function isInsideMabayuan(lat, lng) {
  lat = Number(lat); lng = Number(lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return pointInRing(lng, lat, RING) || distanceToRing(lng, lat, RING) <= EDGE_TOLERANCE_M;
}

// Returns the other barangay the address names, or null.
function otherBarangayIn(address) {
  const text = ' ' + String(address || '').toLowerCase().replace(/[^a-z0-9.\- ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  for (const name of OTHER_BARANGAYS) {
    const n = name.toLowerCase();
    const re = new RegExp('(^|[^a-z])' + n.replace(/[.\-]/g, m => '\\' + m).replace(/ /g, '[ -]?') + '([^a-z]|$)');
    if (re.test(text)) return name;
  }
  return null;
}

// ── Complete address: house/lot no. + street (+ purok), barangay fixed to Mabayuan ──
// Street lists come from OpenStreetMap (assets/data/mabayuan-streets.json):
//   inside        streets in Mabayuan (shown as suggestions; OSM does not have every street)
//   outside_keys  streets found only elsewhere in Olongapo/Subic, so they are refused
const STREETS = require(path.join(__dirname, '../assets/data/mabayuan-streets.json'));
const OUTSIDE = new Set(STREETS.outside_keys);
const FILLER = new Set(['street', 'st', 'road', 'rd', 'avenue', 'ave', 'none', 'na', 'n a', 'wala', 'unknown', 'test', 'sample', 'asdf', 'qwerty',
  'address', 'home', 'house', 'mabayuan', 'olongapo', 'olongapo city', 'zambales', 'purok', 'sitio', 'barangay', 'brgy', 'philippines', 'xxx']);
const SUFFIX = /\s+(street|st|avenue|ave|road|rd|drive|dr|extension|ext|highway|hwy|lane|ln|place|pl|boulevard|blvd)\.?$/;

function streetKey(name) {
  let k = String(name || '').toLowerCase().replace(/ñ/g, 'n').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (let prev; prev !== k;) { prev = k; k = k.replace(SUFFIX, '').trim(); }
  return k;
}
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

// Returns { error } or { address, house, street, purok }
function checkAddressParts({ house, street, purok }) {
  house = clean(house); street = clean(street); purok = clean(purok);
  if (!house) return { error: 'Enter your house number, or your block and lot number.' };
  if (house.length > 40 || !/\d/.test(house) || !/^[A-Za-z0-9ÑñÉé #.,\-\/]+$/.test(house))
    return { error: 'House no. / Block & Lot must include a number (e.g. 12, or Blk 3 Lot 5).' };
  if (!street) return { error: 'Enter your street.' };
  const key = streetKey(street);
  const letters = (street.match(/[A-Za-zÑñ]/g) || []).length;
  if (street.length > 60 || letters < 3 || !/^[A-Za-z0-9ÑñÉé .,'\-]+$/.test(street) || !/[aeiou]/i.test(street) || /(.)\1{3,}/i.test(street) || FILLER.has(key) || key.length < 3)
    return { error: 'Enter the real name of your street (e.g. Otero Street).' };
  if (/mabayuan|olongapo|barangay|brgy/i.test(street)) return { error: 'Enter only the street name. Barangay Mabayuan is added for you.' };
  if (purok && (purok.length > 40 || !/^[A-Za-z0-9ÑñÉé #.,'\-\/]+$/.test(purok))) return { error: 'Check your purok / sitio / subdivision.' };
  const other = otherBarangayIn(`${house} ${street} ${purok}`);
  if (other) return { error: `Your address mentions ${other}. Only residents of Barangay Mabayuan can register.` };
  if (OUTSIDE.has(key)) return { error: `${street} is not in Barangay Mabayuan. Only Mabayuan residents can register. If your street is in Mabayuan, check the spelling or visit the Barangay Hall.` };
  return { house, street, purok, address: `${house} ${street}${purok ? ', ' + purok : ''}, Mabayuan, Olongapo City` };
}

module.exports = { BOUNDARY, EDGE_TOLERANCE_M, OTHER_BARANGAYS, STREETS, isInsideMabayuan, otherBarangayIn, streetKey, checkAddressParts };
