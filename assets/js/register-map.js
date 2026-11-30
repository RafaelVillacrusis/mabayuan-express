/* Registration — the address must be inside Barangay Mabayuan.
 * The typed address is looked up on OpenStreetMap (Nominatim) and pinned on the map; the resident can
 * tap or drag the pin to their house. The pin must be inside the Mabayuan boundary to continue,
 * and the server checks the same thing (actions/geo.actions.js). */
(function () {
  const $ = id => document.getElementById(id);
  const input = $('addressField'), latEl = $('addrLat'), lngEl = $('addrLng'), statusEl = $('addrStatus');
  if (!input || !$('addrMap')) return;

  const EDGE_TOLERANCE_M = 200;   // same as the server: the outline is approximate
  const CENTER = [14.8480, 120.2822];
  const SEARCH_BOX = '120.262,14.868,120.302,14.828';   // around Mabayuan, for the first lookup
  const OTHER_BARANGAYS = ['Asinan', 'Banicain', 'Barretto', 'Baretto', 'East Bajac-Bajac', 'West Bajac-Bajac', 'Bajac-Bajac', 'Bajac Bajac',
    'East Tapinac', 'West Tapinac', 'Tapinac', 'Gordon Heights', 'Kalaklan', 'New Kalalake', 'Kalalake', 'New Cabalan', 'Old Cabalan', 'Cabalan',
    'New Ilalim', 'Ilalim', 'New Kababae', 'Kababae', 'Pag-asa', 'Pag asa', 'Santa Rita', 'Sta. Rita', 'Sta Rita'];

  let ring = null, map = null, marker = null, area = null;
  let checkedText = null;      // the address text the last lookup was for
  let foundOutside = null;     // place name when the typed address was found outside Mabayuan
  let lookup = null;           // the running lookup (promise)
  let lastLookupAt = 0;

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
  function inside(lat, lng) {
    if (!ring) return false;
    return pointInRing(lng, lat) || distanceToRing(lng, lat) <= EDGE_TOLERANCE_M;
  }
  function otherBarangayIn(text) {
    const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9.\- ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
    for (const name of OTHER_BARANGAYS) {
      const re = new RegExp('(^|[^a-z])' + name.toLowerCase().replace(/[.\-]/g, m => '\\' + m).replace(/ /g, '[ -]?') + '([^a-z]|$)');
      if (re.test(t)) return name;
    }
    return null;
  }

  // ── Status line ────────────────────────────────────────────────────────
  function status(kind, text) {
    statusEl.className = 'rg-addr-status ' + kind;
    statusEl.textContent = text;
    statusEl.hidden = !text;
  }
  function pinState() {
    const lat = parseFloat(latEl.value), lng = parseFloat(lngEl.value);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    return inside(lat, lng);
  }
  function refreshStatus() {
    const other = otherBarangayIn(input.value);
    if (other) return status('bad', `This address is in ${other}, not Barangay Mabayuan. Only Mabayuan residents can register.`);
    if (foundOutside) return status('bad', `This address was found in ${foundOutside}, outside Barangay Mabayuan. Please enter your address in Mabayuan.`);
    const text = input.value.trim();
    if (text.length >= 5 && !/mabayuan/i.test(text)) return status('bad', 'Add “Mabayuan” to your address. Only residents of Barangay Mabayuan can register.');
    const pin = pinState();
    if (pin === true) return status('ok', 'Your pin is inside Barangay Mabayuan.');
    if (pin === false) return status('bad', 'Your pin is outside Barangay Mabayuan. Move it to your house inside the shaded area.');
    if (checkedText != null && checkedText === input.value.trim()) return status('info', 'We couldn’t find the exact spot. Tap your house on the map to pin it.');
    status('info', 'Type your address, then tap “Find on map”. You can also tap your house on the map.');
  }

  function current() { const s = input.closest('.rg-step'); return s && !s.hidden ? 2 : 0; }

  // ── Map ────────────────────────────────────────────────────────────────
  function setPin(lat, lng, pan) {
    latEl.value = lat.toFixed(6);
    lngEl.value = lng.toFixed(6);
    if (map) {
      if (!marker) {
        marker = L.marker([lat, lng], { draggable: true, keyboard: true, title: 'Your house' }).addTo(map);
        marker.on('dragend', () => { const p = marker.getLatLng(); setPin(p.lat, p.lng, false); });
      } else marker.setLatLng([lat, lng]);
      if (pan) map.setView([lat, lng], Math.max(map.getZoom(), 16));
    }
    $('addrMap').classList.toggle('is-out', pinState() === false);
    refreshStatus();
    const banner = $('errorBanner');
    if (banner && window.mxAddress && current() === 2 && !window.mxAddress.problem()) banner.style.display = 'none';
  }
  function initMap() {
    if (map || typeof L === 'undefined' || !ring) return;
    map = L.map('addrMap', { scrollWheelZoom: false, tap: true }).setView(CENTER, 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    area = L.polygon(ring.map(([x, y]) => [y, x]), { color: '#8b1a22', weight: 2, fillColor: '#b03040', fillOpacity: 0.12 }).addTo(map);
    area.bindTooltip('Barangay Mabayuan (approximate)', { sticky: true });
    map.fitBounds(area.getBounds(), { padding: [16, 16] });
    map.on('click', e => setPin(e.latlng.lat, e.latlng.lng, false));
    const lat = parseFloat(latEl.value), lng = parseFloat(lngEl.value);
    if (isFinite(lat) && isFinite(lng)) setPin(lat, lng, true);
  }

  // ── Address lookup (OpenStreetMap Nominatim; at most one request per second) ──
  async function nominatim(params) {
    const wait = 1100 - (Date.now() - lastLookupAt);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastLookupAt = Date.now();
    const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams(Object.assign({ format: 'jsonv2', limit: '1', countrycodes: 'ph', addressdetails: '1' }, params));
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    if (!res.ok) throw new Error('lookup failed');
    return (await res.json())[0] || null;
  }
  // "Blk 2 Lot 5, 12 Otero Avenue, Mabayuan" → ["…full…, Olongapo City", "Otero, Mabayuan, Olongapo City"]
  function variants(text) {
    const parts = text.split(',').map(s => s.trim()).filter(p => p && !/olongapo|zambales|philippines|^\d{4}$/i.test(p));
    const out = [parts.join(', ') + ', Olongapo City'];
    const clean = p => p.replace(/\b(blk|block|lot|lt|bldg|building|unit|house|no|ph|phase)\.?\s*#?\s*[\w-]+/gi, ' ')
      .replace(/#\s*[\w-]+/g, ' ').replace(/^\s*\d+[\w-]*\s+/, '').replace(/\s+/g, ' ').trim();
    const street = parts.map(clean).find(p => /[a-z]{3}/i.test(p) && !/mabayuan|^purok|^sitio|^zone/i.test(p));
    if (street) {
      const bare = street.replace(/\s+\b(street|st|avenue|ave|road|rd|drive|dr|extension|ext|highway|hwy)\.?$/i, '').trim();
      if (bare) out.push(bare + ', Mabayuan, Olongapo City');
    }
    return [...new Set(out)];
  }
  function isGenericMabayuan(hit) {
    return hit.category === 'place' && /^mabayuan$/i.test(String(hit.name || '').trim());
  }
  function placeName(hit) {
    const a = hit.address || {};
    return [a.quarter || a.suburb || a.village || a.neighbourhood, a.city || a.town || a.municipality || a.state].filter(Boolean).join(', ') || hit.display_name.split(',').slice(0, 2).join(',');
  }
  function check() {
    const text = input.value.trim();
    if (text.length < 5 || otherBarangayIn(text)) { refreshStatus(); return Promise.resolve(); }
    if (checkedText === text) return Promise.resolve();
    if (lookup && lookup.text === text) return lookup;
    status('info', 'Looking up your address…');
    $('addrFind').disabled = true;
    const run = (async () => {
      try {
        // Try the full address near Mabayuan, then shorter versions (house numbers and lots are rarely mapped).
        let hit = null, near = false;
        for (const q of variants(text)) {
          hit = await nominatim({ q, viewbox: SEARCH_BOX, bounded: '1' });
          if (hit) { near = true; break; }
        }
        if (hit && isGenericMabayuan(hit)) { hit = null; near = true; }   // matched only "Mabayuan": let them tap the house
        if (!hit && !near) hit = await nominatim({ q: text });
        if (input.value.trim() !== text) return;   // the address changed while looking it up
        checkedText = text;
        foundOutside = null;
        if (hit) {
          const lat = parseFloat(hit.lat), lng = parseFloat(hit.lon);
          if (inside(lat, lng)) setPin(lat, lng, true);
          else if (!near) {
            foundOutside = placeName(hit);
            latEl.value = ''; lngEl.value = '';
            if (marker) { map.removeLayer(marker); marker = null; }
            if (map) map.setView([lat, lng], 13);
          } else if (map) map.setView([lat, lng], 16);   // a nearby street outside: let them pin the house
        } else if (map && area && pinState() !== true) {
          map.fitBounds(area.getBounds(), { padding: [16, 16] });   // not found: show Mabayuan so they can tap the house
        }
      } catch {
        checkedText = text;   // lookup unavailable: the resident pins the house by hand
      } finally {
        $('addrFind').disabled = false;
        lookup = null;
        refreshStatus();
      }
    })();
    lookup = run; lookup.text = text;
    return run;
  }

  let typingTimer = null;
  input.addEventListener('input', () => {
    foundOutside = null;
    clearTimeout(typingTimer);
    refreshStatus();
    typingTimer = setTimeout(() => { if (input.value.trim().length >= 8) check(); }, 1500);
  });
  input.addEventListener('blur', () => { if (input.value.trim().length >= 5) check(); });
  $('addrFind').addEventListener('click', () => { clearTimeout(typingTimer); checkedText = null; check(); });

  // ── Used by the registration form ──────────────────────────────────────
  window.mxAddress = {
    shown() { initMap(); if (map) setTimeout(() => map.invalidateSize(), 50); },
    needsCheck() { const t = input.value.trim(); return t.length >= 5 && /mabayuan/i.test(t) && !otherBarangayIn(t) && checkedText !== t; },
    check,
    // Returns an error message, or '' when the address can be used
    problem() {
      const text = input.value.trim();
      if (text.length < 5) return 'Please enter your complete address in Barangay Mabayuan.';
      if (!/mabayuan/i.test(text)) return 'Include “Mabayuan” in your address (e.g. 12 Otero Ave., Mabayuan, Olongapo City).';
      const other = otherBarangayIn(text);
      if (other) return `Your address mentions ${other}. Only residents of Barangay Mabayuan can register.`;
      if (foundOutside) return `This address was found in ${foundOutside}, outside Barangay Mabayuan. Only Mabayuan residents can register.`;
      const pin = pinState();
      if (pin === null) return 'Pin your house on the map. Tap the spot where you live inside Barangay Mabayuan.';
      if (pin === false) return 'Your pin is outside Barangay Mabayuan. Move it to your house inside the shaded area.';
      return '';
    },
    restored() { checkedText = input.value.trim(); if (map) { const la = parseFloat(latEl.value), ln = parseFloat(lngEl.value); if (isFinite(la) && isFinite(ln)) setPin(la, ln, true); } refreshStatus(); },
  };

  fetch('/assets/data/mabayuan-boundary.json')
    .then(r => r.json())
    .then(g => { ring = g.geometry.coordinates[0]; if (!$('addrMap').closest('[hidden]')) initMap(); refreshStatus(); })
    .catch(() => status('bad', 'The map could not load. Check your connection and refresh the page.'));
  refreshStatus();
})();
