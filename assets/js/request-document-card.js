/* Official document card on the staff and captain request pages.
 * Staff: preview, print, download and edit the values printed on the document.
 * Captain: see the resident's answers while reviewing; preview/print after approval. */
(function () {
  const role = location.pathname.split('/')[1];                 // 'staff' | 'captain'
  const requestId = location.pathname.split('/').filter(Boolean).pop();
  const api = `/api/${role}/requests/${requestId}/document`;
  const $ = id => document.getElementById(id);
  let data = null;
  let editing = false;
  let lastStamp = '';

  const GROUPS = [
    ['resident', 'From the resident'],
    ['auto', 'From the resident profile'],
    ['office', 'Filled by the office'],
  ];

  function longDate(iso) {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso || '')
      ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })
      : iso;
  }
  function shown(f, v) {
    if (v === undefined || v === null || v === '') return '<span class="doc-blank">Blank — prints as a line</span>';
    if (f.type === 'date') return escapeHtml(longDate(v));
    if (f.type === 'money') return escapeHtml(peso(v));
    return escapeHtml(v);
  }

  function inputFor(f, v) {
    const id = `docf_${f.key}`;
    const val = escapeHtml(v ?? '');
    const common = `id="${id}" name="${f.key}"`;
    if (f.type === 'select') {
      const opts = [...(f.options || [])];
      if (v && !opts.includes(v)) opts.unshift(v);
      return `<select class="select" ${common}><option value="">—</option>${opts.map(o => `<option${o === v ? ' selected' : ''}>${escapeHtml(o)}</option>`).join('')}</select>`;
    }
    if (f.type === 'textarea') return `<textarea class="textarea" ${common} rows="2" maxlength="300">${val}</textarea>`;
    if (f.type === 'date') return `<input class="input" type="date" ${common} value="${val}">`;
    if (f.type === 'money') return `<input class="input" type="number" min="0" step="0.01" ${common} value="${val}">`;
    const list = f.suggest ? ` list="${id}_l"` : '';
    return `<input class="input" type="text" ${common} value="${val}" maxlength="150"${list}>` +
      (f.suggest ? `<datalist id="${id}_l">${f.suggest.map(o => `<option value="${escapeHtml(o)}">`).join('')}</datalist>` : '');
  }

  function render() {
    const card = $('docCard');
    if (!data || !data.available) {
      card.hidden = !data;
      if (data) {
        $('docStatus').textContent = `There is no template for "${data.document_name}", so it can't be generated.`;
        ['docActions', 'docForm', 'docValues', 'docPreviewWrap'].forEach(id => { $(id).hidden = true; });
      }
      return;
    }
    card.hidden = false;
    // Status line
    let status;
    if (!data.printable) status = data.status === 'Declined'
      ? 'This request was declined, so no document was generated.'
      : 'The document is generated automatically once the Captain approves this request.';
    else if (data.updated_at) status = `Ready to print · last edited ${formatDateTime(data.updated_at)}`;
    else if (data.generated_at) status = `Ready to print · generated ${formatDateTime(data.generated_at)}`;
    else status = 'Ready to print.';
    if (data.status === 'Claimed') status += ' · Claimed, so it can no longer be edited.';
    $('docStatus').textContent = status;

    // Actions
    $('docActions').hidden = !data.printable;
    $('docEditBtn').hidden = !data.can_edit || editing;
    $('docPrintBtn').href = `/${role}/request/${requestId}/print?print=1`;
    $('docOpenBtn').href = `/${role}/request/${requestId}/print`;
    $('docDownloadBtn').href = `${api}.docx?download=1`;

    // Values (read-only list) — shown to the captain before approval, and to anyone not editing
    const list = data.fields.filter(f => f.key !== 'DATE' || data.printable);
    $('docValues').hidden = editing;
    $('docValues').innerHTML = GROUPS.map(([who, title]) => {
      const rows = list.filter(f => (f.key === 'PURPOSE' ? 'resident' : f.who) === who);
      if (!rows.length) return '';
      return `<div class="doc-group"><h4>${title}</h4><dl>${rows.map(f =>
        `<div><dt>${escapeHtml(f.label)}</dt><dd>${shown(f, data.values[f.key])}</dd></div>`).join('')}</dl></div>`;
    }).join('');

    // Editor
    $('docForm').hidden = !editing;
    if (editing && !$('docFields').childElementCount) {
      $('docFields').innerHTML = GROUPS.map(([who, title]) => {
        const rows = data.fields.filter(f => (f.key === 'PURPOSE' ? 'resident' : f.who) === who);
        if (!rows.length) return '';
        return `<fieldset class="doc-group"><legend>${title}</legend><div class="doc-grid">${rows.map(f =>
          `<div class="doc-field${f.type === 'textarea' ? ' wide' : ''}"><label class="form-label" for="docf_${f.key}">${escapeHtml(f.label)}</label>${inputFor(f, data.values[f.key])}</div>`).join('')}</div></fieldset>`;
      }).join('');
    }

    // Preview — reloads only when the document changed
    $('docPreviewWrap').hidden = !data.printable || editing;
    const stamp = `${data.updated_at || ''}|${data.generated_at || ''}|${data.status}`;
    if (data.printable && !editing && stamp !== lastStamp) {
      lastStamp = stamp;
      $('docPreview').src = `/${role}/request/${requestId}/print?embed=1&t=${Date.now()}`;
    }
  }

  async function load() {
    try {
      const res = await fetch(api, { cache: 'no-store' });
      if (!res.ok) return;
      data = await res.json();
      render();
    } catch { /* keep what is shown */ }
  }

  function setError(msg, key) {
    const box = $('docError');
    box.textContent = msg || '';
    box.hidden = !msg;
    document.querySelectorAll('#docFields .bad').forEach(el => el.classList.remove('bad'));
    if (key && $(`docf_${key}`)) { $(`docf_${key}`).classList.add('bad'); $(`docf_${key}`).focus(); }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!$('docCard')) return;
    load();

    $('docEditBtn').addEventListener('click', () => {
      editing = true; $('docFields').innerHTML = ''; setError(''); render();
      $('docFields').querySelector('input,select,textarea')?.focus();
    });
    $('docCancelBtn').addEventListener('click', () => { editing = false; setError(''); render(); });

    $('docForm').addEventListener('submit', async e => {
      e.preventDefault();
      setError('');
      const values = {};
      new FormData($('docForm')).forEach((v, k) => { values[k] = String(v); });
      const btn = $('docSaveBtn');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        const res = await fetch(api, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }) });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) { setError(json.error || 'Could not save the document.', json.field); return; }
        editing = false;
        await load();
        if (typeof loadRequest === 'function') loadRequest({ keepForm: true }); // history shows the edit
        const msg = $('docSaved');
        msg.textContent = json.changed && json.changed.length ? 'Saved. The document has been updated.' : 'No changes to save.';
        msg.hidden = false; setTimeout(() => { msg.hidden = true; }, 4000);
      } catch {
        setError('Could not reach the server. Please try again.');
      } finally {
        btn.disabled = false; btn.textContent = 'Save changes';
      }
    });

    // The preview frame tells us how tall the document is
    window.addEventListener('message', e => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'doc-preview-height') return;
      $('docPreview').style.height = Math.min(Math.max(e.data.height, 320), 2400) + 'px';
    });

    // Live updates: approved by the captain, or edited by another staff member
    if (window.mxLive) mxLive.on(() => { if (!editing) load(); });
  });
})();
