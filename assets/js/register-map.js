/* Registration — complete address inside Barangay Mabayuan.
 * The resident enters House/Lot no. + Street (+ Purok); "Mabayuan, Olongapo City" is fixed.
 * The street is looked up on OpenStreetMap (Nominatim) and pinned on the map; the resident taps or drags
 * the pin to the house. To continue:
 *   - house no. has a number, the street is a real-looking name, no other barangay is named
 *   - the street is not one that only exists outside Mabayuan (assets/data/mabayuan-streets.json)
 *   - the pin is inside Mabayuan, and near the street when the street is on the map
 * The server repeats the same checks (actions/geo.actions.js). */
(function () {
  const $ = id => document.getElementById(id);
  const houseEl = $('addrHouse'), streetEl = $('addrStreet'), purokEl = $('addrPurok'), addressEl = $('addressField');
  const latEl = $('addrLat'), lngEl = $('addrLng'), statusEl = $('addrStatus');
  if (!houseEl || !streetEl || !$('addrMap')) return;

  const EDGE_TOLERANCE_M = 200;    // same as the server: the outline is approximate
  const NEAR_STREET_M = 700;       // the pin must be this close to the street found on the map
  const CENTER = [14.8480, 120.2822];
  const SEARCH_BOX = '120.262,14.868,120.302,14.828';
  const OTHER_BARANGAYS = ['Asinan', 'Banicain', 'Barretto', 'Baretto', 'East Bajac-Bajac', 'West Bajac-Bajac', 'Bajac-Bajac', 'Bajac Bajac',
    'East Tapinac', 'West Tapinac', 'Tapinac', 'Gordon Heights', 'Kalaklan', 'New Kalalake', 'Kalalake', 'New Cabalan', 'Old Cabalan', 'Cabalan',
    'New Ilalim', 'Ilalim', 'New Kababae', 'Kababae', 'Pag-asa', 'Pag asa', 'Santa Rita', 'Sta. Rita', 'Sta Rita'];
  const FILLER = new Set(['street', 'st', 'road', 'rd', 'avenue', 'ave', 'none', 'na', 'n a', 'wala', 'unknown', 'test', 'sample', 'asdf', 'qwerty',
    'address', 'home', 'house', 'mabayuan', 'olongapo', 'olongapo city', 'zambales', 'purok', 'sitio', 'barangay', 'brgy', 'philippines', 'xxx']);
  const SUFFIX = /\s+(street|st|avenue|ave|road|rd|drive|dr|extension|ext|highway|hwy|lane|ln|place|pl|boulevard|blvd)\.?$/;

  let ring = null, map = null, marker = null, area = null;
  let outsideKeys = new Set();
  let checkedStreet = null;   // street key the last lookup was for
  let streetPoint = null;     // {lat, lng} of the street when found on the map in Mabayuan
  let lookup = null, lastLookupAt = 0;

  // ── Text rules (same as the server) ────────────────────────────────────
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  function streetKey(name) {
    let k = String(name || '').toLowerCase().replace(/ñ/g, 'n').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (let prev; prev !== k;) { prev = k; k = k.replace(SUFFIX, '').trim(); }
    return k;
  }
  function otherBarangayIn(text) {
    const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9.\- ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
    for (const name of OTHER_BARANGAYS) {
      const re = new RegExp('(^|[^a-z])' + name.toLowerCase().replace(/[.\-]/g, m => '\\' + m).replace(/ /g, '[ -]?') + '([^a-z]|$)');
      if (re.test(t)) return name;
    }
    return null;
  }
  // Returns [message, element] or null
  function textProblem() {
    const house = clean(houseEl.value), street = clean(streetEl.value), purok = clean(purokEl.value);
    if (!house) return ['Enter your house number, or your block and lot number.', houseEl];
    if (house.length > 40 || !/\d/.test(house) || !/^[A-Za-z0-9ÑñÉé #.,\-\/]+$/.test(house))
      return ['House no. / Block & Lot must include a number (e.g. 12, or Blk 3 Lot 5).', houseEl];
    if (!street) return ['Enter your street.', streetEl];
    const key = streetKey(street);
    const letters = (street.match(/[A-Za-zÑñ]/g) || []).length;
    if (street.length > 60 || letters < 3 || !/^[A-Za-z0-9ÑñÉé .,'\-]+$/.test(street) || !/[aeiou]/i.test(street) || /(.)\1{3,}/i.test(street) || FILLER.has(key) || key.length < 3)
      return ['Enter the real name of your street (e.g. Otero Street).', streetEl];
    if (/mabayuan|olongapo|barangay|brgy/i.test(street)) return ['Enter only the street name. Barangay Mabayuan is added for you.', streetEl];
    if (purok && (purok.length > 40 || !/^[A-Za-z0-9ÑñÉé #.,'\-\/]+$/.test(purok))) return ['Check your purok / sitio / subdivision.', purokEl];
    const other = otherBarangayIn(`${house} ${street} ${purok}`);
    if (other) return [`Your address mentions ${other}. Only residents of Barangay Mabayuan can register.`, other && otherBarangayIn(purok) ? purokEl : streetEl];
    if (outsideKeys.has(key)) return [`${street} is not in Barangay Mabayuan. Only Mabayuan residents can register. If your street is in Mabayuan, check the spelling or visit the Barangay Hall.`, streetEl];
    return null;
  }
  function compose() {
    const house = clean(houseEl.value), street = clean(streetEl.value), purok = clean(purokEl.value);
    addressEl.value = house && street ? `${house} ${street}${purok ? ', ' + purok : ''}, Mabayuan, Olongapo City` : '';
  }

  // ── Geometry ───────────────────────────────────────────────────────────
  function pointInRing(lng, lat) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function distanceToRing(lng, lat) {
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
  const inside = (lat, lng) => !!ring && (pointInRing(lng, lat) || distanceToRing(lng, lat) <= EDGE_TOLERANCE_M);
  const metres = (a, b) => Math.hypot((a.lat - b.lat) * 110540, (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180));
  function pin() {
    const lat = parseFloat(latEl.value), lng = parseFloat(lngEl.value);
    return isFinite(lat) && isFinite(lng) ? { lat, lng } : null;
  }
  // Returns a message, or '' when the pin is fine
  function pinProblem() {
    const p = pin();
    if (!p) return 'Pin your house on the map. Tap the spot where you live inside Barangay Mabayuan.';
    if (!inside(p.lat, p.lng)) return 'Your pin is outside Barangay Mabayuan. Move it to your house inside the shaded area.';
    if (streetPoint && metres(p, streetPoint) > NEAR_STREET_M) return `Your pin is far from ${clean(streetEl.value)}. Move the pin to your house on that street.`;
    return '';
  }

  // ── Status line ────────────────────────────────────────────────────────
  function status(kind, text) {
    statusEl.className = 'rg-addr-status ' + kind;
    statusEl.textContent = text;
    statusEl.hidden = !text;
  }
  function refreshStatus() {
    const tp = textProblem();
    if (tp && clean(streetEl.value)) return status('bad', tp[0]);   // once they have typed a street
    if (lookup) return status('info', 'Finding your street on the map…');
    const pp = pinProblem();
    if (!pp) return status('ok', streetPoint ? `Your pin is on ${clean(streetEl.value)}, inside Barangay Mabayuan.` : 'Your pin is inside Barangay Mabayuan.');
    if (pin()) return status('bad', pp);
    if (checkedStreet && checkedStreet === streetKey(streetEl.value))
      return status('info', streetPoint ? 'Drag the pin to your exact house.' : `${clean(streetEl.value)} isn’t on the map yet. Tap your house on the map to pin it.`);
    status('info', 'Enter your house no. and street, then tap your house on the map (or drag the pin).');
  }
  function current() { const s = houseEl.closest('.rg-step'); return s && !s.hidden; }

  // ── Map ────────────────────────────────────────────────────────────────
  function setPin(lat, lng, pan) {
    latEl.value = lat.toFixed(6);
    lngEl.value = lng.toFixed(6);
    if (map) {
      if (!marker) {
        marker = L.marker([lat, lng], { draggable: true, keyboard: true, title: 'Your house' }).addTo(map);
        marker.on('dragend', () => { const p = marker.getLatLng(); setPin(p.lat, p.lng, false); fillFromPin(p.lat, p.lng); });
      } else marker.setLatLng([lat, lng]);
      if (pan) map.setView([lat, lng], Math.max(map.getZoom(), 17));
    }
    $('addrMap').classList.toggle('is-out', !!pinProblem());
    refreshStatus();
    const banner = $('errorBanner');
    if (banner && current() && !window.mxAddress.problem()) banner.style.display = 'none';
  }
  function initMap() {
    if (map || typeof L === 'undefined' || !ring) return;
    map = L.map('addrMap', { scrollWheelZoom: false }).setView(CENTER, 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    area = L.polygon(ring.map(([x, y]) => [y, x]), { color: '#8b1a22', weight: 2, fillColor: '#b03040', fillOpacity: 0.12 }).addTo(map);
    area.bindTooltip('Barangay Mabayuan (approximate)', { sticky: true });
    map.fitBounds(area.getBounds(), { padding: [16, 16] });
    map.on('click', e => { setPin(e.latlng.lat, e.latlng.lng, false); fillFromPin(e.latlng.lat, e.latlng.lng); });
    const p = pin();
    if (p) setPin(p.lat, p.lng, true);
  }

  // ── Street lookup (OpenStreetMap Nominatim; at most one request per second) ──
  let queue = Promise.resolve();
  function nominatim(q) {
    return nominatimGet('search', { format: 'jsonv2', limit: '1', countrycodes: 'ph', viewbox: SEARCH_BOX, bounded: '1', q }).then(r => (r && r[0]) || null);
  }
  function nominatimGet(endpoint, params) {
    const run = queue.then(() => nominatimFetch(endpoint, params));
    queue = run.catch(() => {});
    return run;
  }
  async function nominatimFetch(endpoint, params) {
    const wait = 1100 - (Date.now() - lastLookupAt);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastLookupAt = Date.now();
    const url = `https://nominatim.openstreetmap.org/${endpoint}?` + new URLSearchParams(params);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);   // a slow lookup must not hold up the form
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' }, signal: ctl.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) throw new Error('lookup failed');
    return res.json();
  }

  // ── Pin → address: fill the boxes from the spot the resident pinned ──────
  let reverseTimer = null, reverseSeq = 0;
  function fillFromPin(lat, lng) {
    clearTimeout(reverseTimer);
    if (!inside(lat, lng)) return;
    const seq = ++reverseSeq;
    status('info', 'Getting the address of your pin\u2026');
    reverseTimer = setTimeout(async () => {
      let a = null;
      try { a = ((await nominatimGet('reverse', { format: 'jsonv2', lat: String(lat), lon: String(lng), zoom: '18', addressdetails: '1' })) || {}).address || null; }
      catch { /* lookup unavailable: they type the address */ }
      if (seq !== reverseSeq) return;   // the pin moved again
      const road = a && clean(a.road || a.pedestrian || a.footway || a.residential || '');
      const area = a && clean(a.neighbourhood || a.hamlet || a.residential || '');
      if (road && !/mabayuan|olongapo/i.test(road)) {
        streetEl.value = road;
        checkedStreet = streetKey(road);
        streetPoint = { lat, lng };
      }
      if (a && a.house_number && !clean(houseEl.value)) houseEl.value = clean(a.house_number);
      if (area && area !== road && !clean(purokEl.value) && !/mabayuan|olongapo/i.test(area) && !otherBarangayIn(area)) purokEl.value = area;
      compose();
      refreshStatus();
      if (road) note(`Filled in from your pin: ${road}. Check it, and add your house no.${clean(houseEl.value) ? '' : ' (required)'}.`);
      else note('The map has no street name for this spot. Please type your street.');
      const banner = $('errorBanner');
      if (banner && current() && !window.mxAddress.problem()) banner.style.display = 'none';
    }, 500);
  }
  function note(text) {
    const el = $('addrNote');
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
  }
  function check() {
    const street = clean(streetEl.value), key = streetKey(street);
    const tp = textProblem();
    if (tp && tp[1] !== houseEl) { refreshStatus(); return Promise.resolve(); }
    if (!key || checkedStreet === key) return Promise.resolve();
    if (lookup && lookup.key === key) return lookup;
    const run = (async () => {
      let point = null;
      try {
        // "Otero Avenue" is mapped as "Otero Street": try the name as typed, then without "Street/Avenue/…"
        for (const q of [...new Set([street, key])]) {
          const hit = await nominatim(`${q}, Mabayuan, Olongapo City`);
          if (hit && !(hit.category === 'place' && /^mabayuan$/i.test(String(hit.name || '').trim()))) {
            const lat = parseFloat(hit.lat), lng = parseFloat(hit.lon);
            if (inside(lat, lng)) { point = { lat, lng }; break; }
          }
        }
      } catch { /* lookup unavailable: the resident pins the house by hand */ }
      if (streetKey(streetEl.value) !== key) return;   // the street changed meanwhile
      checkedStreet = key;
      streetPoint = point;
      lookup = null;
      const p = pin();
      if (point && (!p || metres(p, point) > NEAR_STREET_M)) setPin(point.lat, point.lng, true);
      else if (p) setPin(p.lat, p.lng, false);
      else if (map && area) map.fitBounds(area.getBounds(), { padding: [16, 16] });
      refreshStatus();
    })().finally(() => { if (lookup && lookup.key === key) lookup = null; refreshStatus(); });
    lookup = run; lookup.key = key;
    refreshStatus();
    return run;
  }

  let typingTimer = null;
  [houseEl, streetEl, purokEl].forEach(el => el.addEventListener('input', () => { compose(); refreshStatus(); }));
  streetEl.addEventListener('input', () => {
    clearTimeout(typingTimer);
    if (checkedStreet !== streetKey(streetEl.value)) streetPoint = null;
    typingTimer = setTimeout(check, 1200);
  });
  streetEl.addEventListener('change', check);
  streetEl.addEventListener('blur', () => setTimeout(() => { closeSuggest(); check(); }, 150));
  [houseEl, purokEl].forEach(el => el.addEventListener('input', () => note('')));
  streetEl.addEventListener('input', () => note(''));

  // ── Street dropdown: known Mabayuan streets, filtered as you type ──────
  let streetNames = [], active = -1;
  const box = $('addrSuggest');
  function closeSuggest() { if (box) { box.hidden = true; streetEl.setAttribute('aria-expanded', 'false'); } active = -1; }
  function openSuggest() {
    if (!box) return;
    const q = clean(streetEl.value).toLowerCase();
    const words = q.split(' ').filter(Boolean);
    const hits = streetNames
      .filter(n => words.every(w => n.toLowerCase().includes(w)))
      .sort((a, b) => (a.toLowerCase().startsWith(q) ? 0 : 1) - (b.toLowerCase().startsWith(q) ? 0 : 1) || a.localeCompare(b));
    active = -1;
    if (!hits.length) {
      box.innerHTML = q ? '<li class="rg-suggest-empty">Not in the list \u2014 you can still type your street.</li>' : '';
      box.hidden = !q;
    } else {
      const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const mark = n => { let out = esc(n); words.forEach(w => { out = out.replace(new RegExp('(' + esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); }); return out; };
      box.innerHTML = hits.map((n, i) => `<li role="option" id="addrOpt${i}" data-value="${esc(n)}">${mark(n)}</li>`).join('');
      box.hidden = false;
    }
    streetEl.setAttribute('aria-expanded', String(!box.hidden));
  }
  function choose(value) {
    streetEl.value = value;
    closeSuggest();
    streetEl.dispatchEvent(new Event('input', { bubbles: true }));
    closeSuggest();
    clearTimeout(typingTimer);
    check();
  }
  function move(step) {
    const items = [...box.querySelectorAll('li[data-value]')];
    if (!items.length) return;
    active = (active + step + items.length) % items.length;
    items.forEach((li, i) => li.classList.toggle('active', i === active));
    items[active].scrollIntoView({ block: 'nearest' });
    streetEl.setAttribute('aria-activedescendant', items[active].id);
  }
  if (box) {
    streetEl.addEventListener('input', openSuggest);
    streetEl.addEventListener('focus', openSuggest);
    streetEl.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (box.hidden) openSuggest(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' && !box.hidden && active >= 0) { e.preventDefault(); e.stopPropagation(); choose(box.querySelectorAll('li[data-value]')[active].dataset.value); }
      else if (e.key === 'Escape') closeSuggest();
    });
    box.addEventListener('mousedown', e => {
      const li = e.target.closest('li[data-value]');
      if (li) { e.preventDefault(); choose(li.dataset.value); }
    });
  }

  // ── Used by the registration form ──────────────────────────────────────
  window.mxAddress = {
    shown() { initMap(); if (map) setTimeout(() => map.invalidateSize(), 50); },
    needsCheck() { const tp = textProblem(); return !tp && checkedStreet !== streetKey(streetEl.value); },
    check,
    problem() { const tp = textProblem(); return tp ? tp[0] : pinProblem(); },
    field() { const tp = textProblem(); return tp ? tp[1] : houseEl; },
    restored() { compose(); checkedStreet = null; if (map) { const p = pin(); if (p) setPin(p.lat, p.lng, true); } check(); },
  };

  Promise.all([
    fetch('/assets/data/mabayuan-boundary.json').then(r => r.json()),
    fetch('/assets/data/mabayuan-streets.json').then(r => r.json()).catch(() => null),
  ]).then(([g, streets]) => {
    ring = g.geometry.coordinates[0];
    if (streets) {
      outsideKeys = new Set(streets.outside_keys || []);
      streetNames = (streets.inside || []).slice().sort((a, b) => a.localeCompare(b));
    }
    if (!$('addrMap').closest('[hidden]')) initMap();
    refreshStatus();
  }).catch(() => status('bad', 'The map could not load. Check your connection and refresh the page.'));
  compose();
  refreshStatus();
})();
