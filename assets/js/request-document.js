/* Request a Document — the purpose choices and questions change with the chosen document */
document.addEventListener('DOMContentLoaded', async () => {
  const $ = id => document.getElementById(id);
  const form = $('requestForm');
  const select = $('documentSelect');
  const other = $('purposeDetails');
  const phone = $('contactNumber');
  const errorBox = $('formError');
  const submitBtn = $('submitBtn');
  let docs = [];
  let forms = {};          // document_id → { purposes, fixed_purpose, fields }
  let shownFor = null;     // document_id the questions are drawn for
  const answers = {};      // typed answers kept while switching documents
  const todayPH = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

  function showError(msg, focusEl) {
    errorBox.textContent = msg;
    errorBox.hidden = !msg;
    document.querySelectorAll('.rq-field.bad').forEach(el => el.classList.remove('bad'));
    if (focusEl) {
      focusEl.closest('.rq-field')?.classList.add('bad');
      focusEl.focus();
    }
  }

  const currentForm = () => forms[select.value] || null;
  function selectedPurpose() {
    const checked = form.querySelector('input[name="purpose"]:checked');
    return checked ? checked.value : '';
  }
  function purposeText() {
    const f = currentForm();
    if (f && f.fixed_purpose) return f.fixed_purpose;
    const p = selectedPurpose();
    return p === 'Others' ? (other.value.trim() || 'Others') : p;
  }

  function formatRelease(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toLocaleDateString('en-PH', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
  }

  /* ── Purpose + questions for the chosen document ──────────────────── */
  function fieldHtml(f) {
    const id = `fld_${f.key}`;
    const val = escapeHtml(answers[f.key] || '');
    const req = f.required ? ' <span class="rq-req" aria-hidden="true">*</span>' : '';
    const common = `id="${id}" data-key="${f.key}" ${f.required ? 'required aria-required="true"' : ''}`;
    let input;
    if (f.type === 'select') {
      input = `<select class="select" ${common}><option value="">Select…</option>${(f.options || []).map(o =>
        `<option${answers[f.key] === o ? ' selected' : ''}>${escapeHtml(o)}</option>`).join('')}</select>`;
    } else if (f.type === 'textarea') {
      input = `<textarea class="textarea" ${common} maxlength="300" rows="3">${val}</textarea>`;
    } else if (f.type === 'date') {
      input = `<input class="input" type="date" ${common} value="${val}" min="1900-01-01"${f.past ? ` max="${todayPH}"` : ''}>`;
    } else if (f.type === 'money') {
      input = `<div class="rq-peso"><span>₱</span><input class="input" type="number" inputmode="decimal" min="0" step="0.01" ${common} value="${val}" placeholder="0.00"></div>`;
    } else {
      const list = f.suggest ? ` list="${id}_list"` : '';
      input = `<input class="input" type="text" ${common} value="${val}" maxlength="150"${list}${f.placeholder ? ` placeholder="${escapeHtml(f.placeholder)}"` : ''}${f.upper ? ' style="text-transform:uppercase"' : ''} autocomplete="off">`
        + (f.suggest ? `<datalist id="${id}_list">${f.suggest.map(o => `<option value="${escapeHtml(o)}">`).join('')}</datalist>` : '');
    }
    const wide = f.type === 'textarea' ? ' wide' : '';
    return `<div class="rq-field${wide}"><label class="form-label" for="${id}">${escapeHtml(f.label)}${req}</label>${input}</div>`;
  }

  function drawQuestions() {
    if (shownFor === select.value) return;
    shownFor = select.value;
    const f = currentForm();
    const purposeSection = $('purposeSection');
    const detailsSection = $('detailsSection');
    const prevPurpose = selectedPurpose();

    // Purpose
    purposeSection.hidden = !select.value;
    const opts = (f && f.purposes) || (f ? null : ['Employment', 'School requirement', 'Government transaction', 'Others']);
    $('purposeOptions').hidden = !opts;
    $('purposeOptions').innerHTML = (opts || []).map(p =>
      `<label><input type="radio" name="purpose" value="${escapeHtml(p)}"${p === prevPurpose ? ' checked' : ''}><span>${escapeHtml(p)}</span></label>`).join('');
    $('purposeFixed').hidden = !(f && f.fixed_purpose);
    $('purposeFixed').textContent = f && f.fixed_purpose ? f.fixed_purpose : '';
    $('purposeOtherWrap').hidden = selectedPurpose() !== 'Others';

    // Details
    const fields = (f && f.fields) || [];
    detailsSection.hidden = !fields.length;
    $('docFields').innerHTML = fields.map(fieldHtml).join('');

    // Step numbers follow what is shown
    let n = 2;
    purposeSection.querySelector('.rq-step-num').textContent = n; if (!purposeSection.hidden) n++;
    detailsSection.querySelector('.rq-step-num').textContent = n; if (!detailsSection.hidden) n++;
    $('contactStepNum').textContent = select.value ? n : 2;
  }

  function updateSummary() {
    const doc = docs.find(d => String(d.document_id) === select.value);
    const desc = $('docDescription');
    if (doc) {
      const days = Number(doc.processing_days) || 0;
      const price = Number(doc.price) || 0;
      $('sumDocument').textContent = doc.document_name;
      $('processingDays').textContent = days ? `${days} working day${days === 1 ? '' : 's'}` : 'Same day';
      $('suggestedRelease').textContent = formatRelease(days);
      $('documentPrice').textContent = price > 0 ? peso(price) : 'Free';
      desc.textContent = doc.description || '';
      desc.hidden = !doc.description;
    } else {
      ['sumDocument', 'processingDays', 'suggestedRelease', 'documentPrice'].forEach(id => { $(id).textContent = '—'; });
      desc.hidden = true;
    }
    drawQuestions();
    $('purposeOtherWrap').hidden = selectedPurpose() !== 'Others';
    $('sumPurpose').textContent = select.value ? (purposeText() || '—') : '—';
  }

  // ── Load documents and their questions ─────────────────────────────────
  async function loadForms() {
    try {
      const res = await fetch('/api/resident/document-forms');
      if (res.ok) forms = await res.json();
    } catch { /* fall back to the general purposes */ }
  }
  const optionsHtml = () => '<option value="">Select a document…</option>' + docs.map(d => {
    const price = Number(d.price) > 0 ? peso(d.price) : 'Free';
    return `<option value="${d.document_id}">${escapeHtml(d.document_name)} — ${price}</option>`;
  }).join('');

  try {
    const [res] = await Promise.all([fetch('/api/public/documents'), loadForms()]);
    docs = await res.json();
    select.innerHTML = optionsHtml();
    if (!docs.length) showError('No documents are available for online request right now. Please contact the barangay office.');
  } catch {
    showError('Could not load the list of documents. Please check your connection and refresh the page.');
  }

  // Preselect a document when coming from another page (?document=<id>)
  const preselect = new URLSearchParams(window.location.search).get('document');
  if (preselect && [...select.options].some(o => o.value === preselect)) select.value = preselect;

  updateSummary();

  // Prefill the mobile number from the resident's profile (doesn't hold up the form)
  fetch('/api/resident/profile').then(res => (res.ok ? res.json() : null)).then(profile => {
    const num = (profile && profile.phone_number || '').replace(/\D/g, '').replace(/^63/, '').replace(/^0/, '');
    if (!phone.value && /^9\d{9}$/.test(num)) { phone.value = num; phPhoneValidate(phone); }
  }).catch(() => { /* leave empty */ });
  select.addEventListener('change', () => { showError(''); updateSummary(); });
  form.addEventListener('change', e => {
    if (e.target.name === 'purpose') { showError(''); updateSummary(); if (selectedPurpose() === 'Others') other.focus(); }
  });
  other.addEventListener('input', updateSummary);
  $('docFields').addEventListener('input', e => {
    const k = e.target.dataset.key;
    if (k) { answers[k] = e.target.value; e.target.closest('.rq-field')?.classList.remove('bad'); }
  });
  $('docFields').addEventListener('change', e => { const k = e.target.dataset.key; if (k) answers[k] = e.target.value; });

  // Live updates: the captain changed a fee, processing time or availability
  if (window.mxLive) mxLive.on(async () => {
    const res = await fetch('/api/public/documents');
    if (!res.ok) return;
    docs = await res.json();
    await loadForms();
    const keep = select.value;
    select.innerHTML = optionsHtml();
    if ([...select.options].some(o => o.value === keep)) select.value = keep;
    else if (keep) showError('The document you selected is no longer available. Please choose another one.');
    shownFor = null; // redraw with the latest questions; typed answers are kept
    updateSummary();
  }, { events: ['public:refresh', 'dashboard:refresh'] });

  // ── Validate & submit ───────────────────────────────────────────────────
  function collectAnswers() {
    const out = {};
    $('docFields').querySelectorAll('[data-key]').forEach(el => { out[el.dataset.key] = el.value.trim(); });
    return out;
  }
  function checkFields(f) {
    for (const fld of (f && f.fields) || []) {
      const el = $(`fld_${fld.key}`);
      const v = el ? el.value.trim() : '';
      if (fld.required && !v) return [`Please fill in "${fld.label}".`, el];
      if (v && fld.type === 'date' && fld.past && v > todayPH) return [`"${fld.label}" can't be in the future.`, el];
      if (v && fld.type === 'money' && !(Number(v) >= 0)) return [`"${fld.label}" must be an amount in pesos.`, el];
    }
    return null;
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    showError('');
    if (!select.value) return showError('Please choose the document you need.', select);
    const f = currentForm();
    if (!(f && f.fixed_purpose)) {
      const purpose = selectedPurpose();
      if (!purpose) return showError('Please choose the purpose of your request.', form.querySelector('input[name="purpose"]'));
      if (purpose === 'Others' && other.value.trim().length < 3) return showError('Please describe the purpose of your request.', other);
    }
    const problem = checkFields(f);
    if (problem) return showError(problem[0], problem[1]);
    if (!/^9\d{9}$/.test(phone.value)) {
      phPhoneValidate(phone);
      return showError('Please enter a valid mobile number (10 digits starting with 9).', phone);
    }

    const data = new FormData(form);
    data.set('contact_number', '0' + phone.value); // stored as 09XXXXXXXXX, same as the profile
    if (selectedPurpose() !== 'Others') data.delete('purpose_details');
    // The question inputs have no name attribute; they travel together as one JSON field
    data.set('document_fields', JSON.stringify(collectAnswers()));
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting…';
    try {
      const res = await fetch(form.action, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) { window.location.href = json.redirect || '/resident/dashboard?submitted=1'; return; }
      if (res.status === 401 || res.redirected) { window.location.href = '/login'; return; }
      const focus = { document_id: select, contact_number: phone, purpose_other: other, purpose: form.querySelector('input[name="purpose"]') }[json.field]
        || (json.field ? $(`fld_${json.field}`) : null);
      showError(json.error || 'Could not submit your request. Please try again.', focus);
    } catch {
      showError('Could not reach the server. Please check your connection and try again.');
    }
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit request';
  });

  // If the page is restored from the back/forward cache after submitting, reset the button
  window.addEventListener('pageshow', () => {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit request';
  });
});
