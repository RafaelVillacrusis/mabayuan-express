/* AI Report Generator page (staff & captain) */
(function () {
  // [href, label, icon, short label for the phone tab bar, badge?]
  const NAV = {
    staff: [
      ['/staff/dashboard', 'Dashboard', '🏠', 'Home'], ['/staff/residents', 'Residents', '👥', 'Residents'],
      ['/staff/report', 'Reports', '📊', 'Reports'], ['/staff/inbox', 'Messages', '📨', 'Messages', 'staff_inbox_last_seen'],
      ['/staff/ai-assistant', 'AI Assistant', '🤖', 'AI'],
    ],
    captain: [
      ['/captain/dashboard', 'Dashboard', '🏠', 'Home', 'pending'], ['/captain/analytics', 'Analytics', '📈', 'Analytics'],
      ['/captain/messages', 'Announcements', '📢', 'Announce'], ['/captain/documents', 'Documents', '📄', 'Docs'], ['/captain/rbac', 'Access', '🔐', null], ['/captain/audit-trail', 'Audit Trail', '📋', 'Audit'],
      ['/captain/ai-assistant', 'AI Assistant', '🤖', 'AI'],
    ],
  };

  const $ = id => document.getElementById(id);
  const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ── Shared request helper with consistent error handling ────────────────────
  async function callApi(url, options = {}) {
    if (!navigator.onLine) throw new Error('You appear to be offline. Please check your internet connection.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    let res;
    try {
      res = await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      throw new Error(err.name === 'AbortError'
        ? 'The report took too long to generate. Please try again in a moment.'
        : 'Connection error. Please check your internet connection and try again.');
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON */ }
    if (res.status === 403) throw new Error('You are not allowed to use this feature.');
    if (!res.ok || !data || data.ok === false) throw new Error((data && data.message) || 'Something went wrong. Please try again later.');
    return data;
  }
  function postJson(url, body) {
    return callApi(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  function reportRender(logId, startedAt) {
    if (!logId) return;
    requestAnimationFrame(() => {
      fetch('/api/ai/metrics', {
        method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ log_id: logId, ui_render_ms: Math.round(performance.now() - startedAt) }),
      }).catch(() => {});
    });
  }
  function showError(el, msg) { el.textContent = msg; el.hidden = !msg; }
  function copyText(text, btn) {
    const done = () => { const t = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = t), 1500); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done).catch(() => {});
  }

  // ── Report as tables ────────────────────────────────────────────────────────
  const REPORT_CSS = `
    .rp-doc { background:#fff; border:1px solid var(--border,#e9e5e5); border-radius:14px; padding:28px 30px; color:#1f1b1c; font:14px/1.55 Inter,'Segoe UI',Arial,sans-serif; outline:none; }
    .rp-doc:focus { box-shadow:0 0 0 3px rgba(155,63,74,.15); }
    .rp-head { display:flex; align-items:center; gap:14px; border-bottom:2px solid #7a2d38; padding-bottom:14px; margin-bottom:18px; }
    .rp-head img { width:54px; height:54px; }
    .rp-head small { display:block; font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:#7a7173; }
    .rp-head h2 { margin:2px 0 0; font-size:20px; letter-spacing:-.01em; color:#1f1b1c; }
    .rp-doc h3 { font-size:12px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:#7a2d38; margin:22px 0 8px; }
    .rp-doc p { margin:0; color:#3d3537; }
    .rp-table { width:100%; border-collapse:collapse; font-size:13.5px; }
    .rp-table th, .rp-table td { border:1px solid #e6dcdd; padding:8px 11px; text-align:left; vertical-align:top; }
    .rp-table th { background:#f6eff0; font-size:11.5px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:#5b4648; }
    .rp-table tbody tr:nth-child(even) td { background:#fcf9f9; }
    .rp-table .r { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
    .rp-table .c { text-align:center; width:42px; }
    .rp-table tfoot td { font-weight:700; background:#f6eff0; }
    .rp-meta td:first-child { width:190px; font-weight:600; color:#5b4648; background:#fcf9f9; }
    .rp-note { margin-top:20px !important; font-size:12.5px; color:#7a7173 !important; border-top:1px solid #eee4e5; padding-top:10px; }
    @media (max-width:640px) { .rp-doc { padding:18px 14px; } .rp-table th, .rp-table td { padding:7px 8px; } .rp-meta td:first-child { width:auto; } }
  `;
  (function () { const st = document.createElement('style'); st.textContent = REPORT_CSS; document.head.appendChild(st); })();

  function tableHtml(columns, rows, align = [], total = null, cls = 'rp-table') {
    const td = (v, i, tag = 'td') => `<${tag}${align[i] === 'r' ? ' class="r"' : align[i] === 'c' ? ' class="c"' : ''}>${escapeHtml(v ?? '')}</${tag}>`;
    return `<table class="${cls}">`
      + (columns ? `<thead><tr>${columns.map((h, i) => td(h, i, 'th')).join('')}</tr></thead>` : '')
      + `<tbody>${rows.map(r => `<tr>${r.map((v, i) => td(v, i)).join('')}</tr>`).join('')}</tbody>`
      + (total ? `<tfoot><tr>${total.map((v, i) => td(v, i)).join('')}</tr></tfoot>` : '')
      + '</table>';
  }
  function reportHtml(doc) {
    return `<div class="rp-head"><img src="/assets/img/logo-96.png" alt=""><div><small>Republic of the Philippines · Barangay Mabayuan</small><h2>${escapeHtml(doc.title)}</h2></div></div>`
      + tableHtml(null, doc.meta, [], null, 'rp-table rp-meta')
      + doc.blocks.map(b => `<h3>${escapeHtml(b.heading)}</h3>`
        + (b.text != null ? `<p>${escapeHtml(b.text)}</p>` : tableHtml(b.columns, b.rows, b.align, b.total))).join('')
      + `<p class="rp-note">Note: ${escapeHtml(doc.note)}</p>`;
  }
  let docEdited = false;
  function showReport(data) {
    const asTables = !!data.doc;
    $('reportDoc').hidden = !asTables;
    $('reportOutput').hidden = asTables;
    if (asTables) { $('reportDoc').innerHTML = reportHtml(data.doc); docEdited = false; }
    else $('reportOutput').value = data.report;
  }
  const reportIsTables = () => !$('reportDoc').hidden;

  // ── Nav ─────────────────────────────────────────────────────────────────────
  callApi('/api/ai/me').then(me => {
    const items = NAV[me.role] || [];
    const roleName = me.role === 'captain' ? 'Captain Portal' : 'Staff Portal';
    $('brandRole').textContent = roleName;
    $('rsBrand').href = items[0] ? items[0][0] : '/';
    const link = ([href, label, icon, short, seenKey], mobile) =>
      `<a href="${href}"${href.endsWith('/ai-assistant') ? ' aria-current="page"' : ''}>${mobile ? `<span class="rs-ico" aria-hidden="true">${icon}</span>` : ''}${mobile ? short : label}` +
      (seenKey ? `<span class="rs-badge" data-seen-key="${seenKey}" hidden></span>` : '') + '</a>';
    $('rsNav').innerHTML = items.map(i => link(i, false)).join('');
    $('rsBottom').innerHTML = items.filter(i => i[3] !== null).map(i => link(i, true)).join(''); // null short label = top nav only

    const name = me.full_name || (me.role === 'captain' ? 'Captain' : 'Staff');
    const parts = name.trim().split(/\s+/);
    $('rsAvatar').textContent = ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
    $('rsUserName').textContent = parts[0];
    $('rsMenuName').textContent = name;
    $('rsMenuRole').textContent = me.role === 'captain' ? 'Barangay Captain' : 'Barangay Staff';

    // captain: requests waiting for a decision
    if (me.role === 'captain') {
      fetch('/api/captain/counts').then(r => r.ok ? r.json() : {}).then(c => {
        const n = Number(c.pending_approval || 0);
        document.querySelectorAll('[data-seen-key="pending"]').forEach(b => { b.textContent = n > 9 ? '9+' : n; b.hidden = n === 0; });
      }).catch(() => {});
    }
    // unread staff messages badge
    if (me.role === 'staff') {
      fetch('/api/staff/inbox').then(r => r.ok ? r.json() : []).then(msgs => {
        let seen = 0; try { seen = parseInt(localStorage.getItem('staff_inbox_last_seen') || '0', 10) || 0; } catch {}
        const n = msgs.filter(m => m.message_id > seen).length;
        document.querySelectorAll('[data-seen-key]').forEach(b => { b.textContent = n > 9 ? '9+' : n; b.hidden = n === 0; });
      }).catch(() => {});
    }
  }).catch(() => { window.location.href = '/login'; });

  // Account menu
  (function () {
    const btn = $('rsUserBtn'), menu = $('rsUserMenu');
    btn.addEventListener('click', e => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
    document.addEventListener('click', e => { if (!menu.contains(e.target)) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  })();

  // ── Report generator ────────────────────────────────────────────────────────
  const today = new Date();
  function setRange(fromDate, toDate, presetBtn) {
    $('dateFrom').value = isoDate(fromDate);
    $('dateTo').value = isoDate(toDate);
    document.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('on', b === presetBtn));
  }
  const PRESETS = {
    '30d': () => [new Date(today.getTime() - 29 * 86400000), today],
    month: () => [new Date(today.getFullYear(), today.getMonth(), 1), today],
    lastmonth: () => [new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 0)],
    year: () => [new Date(today.getFullYear(), 0, 1), today],
  };
  document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
    const [f, t] = PRESETS[b.dataset.preset]();
    setRange(f, t, b);
  }));
  setRange(...PRESETS['30d'](), document.querySelector('[data-preset="30d"]'));
  $('dateTo').max = isoDate(today);
  $('dateFrom').max = isoDate(today);
  ['dateFrom', 'dateTo'].forEach(id => $(id).addEventListener('change', () =>
    document.querySelectorAll('[data-preset]').forEach(b => b.classList.remove('on'))));

  // ── Request report filters: sections, documents, statuses ────────────────
  const rfChecks = id => [...document.querySelectorAll(`#${id} input[type=checkbox]:not([data-all])`)];
  const rfChecked = id => rfChecks(id).filter(c => c.checked).map(c => c.value);
  function rfAllBox(id, label) {
    const wrap = $(id);
    const all = document.createElement('label');
    all.className = 'rf-chip rf-all';
    all.innerHTML = `<input type="checkbox" data-all checked>${label}`;
    wrap.prepend(all);
    const allBox = all.querySelector('input');
    allBox.addEventListener('change', () => { rfChecks(id).forEach(c => { c.checked = allBox.checked; }); rfCounts(); });
    wrap.addEventListener('change', e => { if (!e.target.dataset.all) { allBox.checked = rfChecks(id).every(c => c.checked); rfCounts(); } });
  }
  const SECTION_PRESETS = { documents: 'Requests per document only', status: 'Requests by status only', 'documents,status,volume': 'Counts only' };
  function rfCounts() {
    const set = (btn, text) => { const t = $(btn).querySelector('.rf-btn-text'); t.textContent = text; $(btn).title = text; };
    const label = c => c.parentElement.textContent.trim();
    // sections
    const secAll = rfChecks('rfSections'), secOn = secAll.filter(c => c.checked);
    const now = secOn.map(c => c.value).join(',');
    set('rfSectionBtn', secOn.length === secAll.length ? 'Full report (all sections)' : SECTION_PRESETS[now]
      || (secOn.length === 0 ? 'Nothing selected' : secOn.length === 1 ? label(secOn[0]) : `${secOn.length} sections`));
    document.querySelectorAll('[data-sections]').forEach(b => b.classList.toggle('on',
      b.dataset.sections === now || (b.dataset.sections === 'all' && secOn.length === secAll.length)));
    // documents and statuses
    const many = (id, btn, all, one, noun) => {
      const boxes = rfChecks(id), on = boxes.filter(c => c.checked);
      if (!boxes.length) return set(btn, all);
      set(btn, on.length === boxes.length ? all : on.length === 0 ? 'Nothing selected' : on.length === 1 ? label(on[0]) : `${on.length} ${noun}`);
    };
    many('rfDocs', 'rfDocBtn', 'All documents', null, 'documents');
    many('rfStatuses', 'rfStatusBtn', 'All statuses', null, 'statuses');
  }
  // dropdown open / close
  function rfClose(except) {
    document.querySelectorAll('.rf-dd').forEach(dd => {
      if (dd === except) return;
      dd.querySelector('.rf-panel').hidden = true;
      dd.querySelector('.rf-btn').setAttribute('aria-expanded', 'false');
    });
  }
  document.querySelectorAll('.rf-dd').forEach(dd => {
    const btn = dd.querySelector('.rf-btn'), panel = dd.querySelector('.rf-panel');
    btn.addEventListener('click', () => {
      const open = panel.hidden;
      rfClose(dd);
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) { const first = panel.querySelector('.rf-search, input[type=checkbox]'); if (first) first.focus(); }
    });
    panel.querySelector('[data-close]').addEventListener('click', () => { rfClose(); btn.focus(); });
    dd.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); rfClose(); btn.focus(); } });
  });
  document.addEventListener('click', e => { if (!e.target.closest('.rf-dd')) rfClose(); });
  $('rfDocSearch').addEventListener('input', () => {
    const q = $('rfDocSearch').value.trim().toLowerCase();
    document.querySelectorAll('#rfDocs .rf-chip:not(.rf-all)').forEach(l => { l.hidden = !!q && !l.textContent.toLowerCase().includes(q); });
  });
  $('rfDocSearch').addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
  const chip = (value, label) => {
    const l = document.createElement('label');
    l.className = 'rf-chip';
    l.innerHTML = '<input type="checkbox" checked>';
    l.firstChild.value = value;
    l.append(label);
    return l;
  };
  $('rfSections').addEventListener('change', rfCounts);
  document.querySelectorAll('[data-sections]').forEach(b => b.addEventListener('click', () => {
    const want = b.dataset.sections === 'all' ? null : b.dataset.sections.split(',');
    rfChecks('rfSections').forEach(c => { c.checked = !want || want.includes(c.value); });
    rfCounts();
  }));
  (async () => {
    try {
      const res = await fetch('/api/ai/report/options', { headers: { Accept: 'application/json' } });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || 'Could not load the document list.');
      $('rfDocs').innerHTML = '';
      data.documents.forEach(d => $('rfDocs').append(chip(d, d)));
      data.statuses.forEach(s => $('rfStatuses').append(chip(s.value, s.label)));
      rfAllBox('rfDocs', 'All documents');
      rfAllBox('rfStatuses', 'All statuses');
    } catch (err) {
      $('rfDocs').innerHTML = `<span class="rf-loading">${escapeHtml(err.message)} All documents will be included.</span>`;
    }
    rfCounts();
  })();

  function syncReportFields() {
    const isAnn = $('reportType').value === 'announcement';
    document.querySelectorAll('[data-for="requests"]').forEach(el => { el.hidden = $('reportType').value !== 'requests'; });
    document.querySelectorAll('[data-for="range"]').forEach(el => { el.hidden = isAnn; });
    document.querySelectorAll('[data-for="announcement"]').forEach(el => { el.hidden = !isAnn; });
    $('reportBtn').textContent = isAnn ? 'Draft announcement' : 'Generate report';
  }
  $('reportType').addEventListener('change', syncReportFields);
  syncReportFields();

  // ── AI commentary (loads after the exact figures are already shown) ─────────
  let commentaryRun = 0;
  function setAiNote(ok, message) {
    const note = $('reportNote');
    note.className = ok ? 'ai-note ok' : 'ai-note';
    note.innerHTML = ok
      ? '<strong>Figures are exact:</strong> calculated directly from the records. The overview, observations, and recommendations were written by AI, so review them before use.'
      : `ℹ️ <strong>Figures are exact:</strong> calculated directly from the records. ${escapeHtml(message || '')}`;
  }
  async function loadCommentary(key, originalReport) {
    const run = ++commentaryRun;
    const note = $('reportNote');
    note.className = 'ai-note';
    note.innerHTML = '<span class="ai-spinner" style="display:inline-block;vertical-align:-3px"></span> <strong>Figures are ready and exact.</strong> Adding AI commentary in the background, so you can already read, copy, or print the report.';
    try {
      const data = await postJson('/api/ai/report/commentary', { key });
      if (run !== commentaryRun) return;               // a newer report was generated meanwhile
      if (!docEdited && (reportIsTables() || $('reportOutput').value === originalReport)) {
        showReport(data);
        setAiNote(true);
      } else {
        // the user already edited the report — don't overwrite their changes
        note.className = 'ai-note ok';
        note.innerHTML = '<strong>AI commentary is ready.</strong> You have edited the report, so it was not replaced automatically. <button type="button" class="btn btn-small" id="insertAi" style="margin-left:6px">Replace with AI version</button>';
        $('insertAi').addEventListener('click', () => { showReport(data); setAiNote(true); });
      }
    } catch (err) {
      if (run !== commentaryRun) return;
      setAiNote(false, err.message);
    }
  }

  $('reportForm').addEventListener('submit', async e => {
    e.preventDefault();
    const type = $('reportType').value;
    const body = { type };
    if (type === 'announcement') {
      body.topic = $('annTopic').value.trim();
      body.details = $('annDetails').value.trim();
      body.audience = $('audience').value;
      if (body.topic.length < 5) return showError($('reportError'), 'Please enter an announcement topic (at least 5 characters).');
    } else {
      body.date_from = $('dateFrom').value;
      body.date_to = $('dateTo').value;
      if (!body.date_from || !body.date_to) return showError($('reportError'), 'Please choose a date range.');
      if (body.date_from > body.date_to) return showError($('reportError'), 'The start date must be before the end date.');
      if (body.date_to > isoDate(today)) return showError($('reportError'), 'The end date cannot be in the future.');
      if (type === 'requests') {
        body.sections = rfChecked('rfSections');
        if (!body.sections.length) return showError($('reportError'), 'Choose at least one thing to include in the report.');
        const docs = rfChecks('rfDocs');
        if (docs.length) {
          const picked = rfChecked('rfDocs');
          if (!picked.length) return showError($('reportError'), 'Choose at least one document.');
          if (picked.length < docs.length) body.documents = picked;
        }
        const statuses = rfChecks('rfStatuses');
        if (statuses.length) {
          const picked = rfChecked('rfStatuses');
          if (!picked.length) return showError($('reportError'), 'Choose at least one request status.');
          if (picked.length < statuses.length) body.statuses = picked;
        }
      }
    }
    showError($('reportError'), '');
    commentaryRun++;
    $('reportBtn').disabled = true;
    $('reportLoading').hidden = false;
    $('reportLoadingText').textContent = type === 'announcement' ? 'Drafting announcement…' : 'Calculating figures…';
    const slow = setTimeout(() => { $('reportLoadingText').textContent = type === 'announcement' ? 'Still drafting, the AI service is busy…' : 'Still calculating…'; }, 4000);
    const t0 = performance.now();
    try {
      const data = await postJson('/api/ai/report', body);
      const received = performance.now();
      showReport(data);
      $('reportOutputWrap').hidden = false;
      const note = $('reportNote');
      if (type === 'announcement') {
        note.className = 'ai-note';
        note.innerHTML = '<strong>AI-generated draft.</strong> Check the details and fill in any [PLACEHOLDERS] before posting it.';
      } else if (data.no_commentary) {
        note.className = 'ai-note ok';
        note.innerHTML = '<strong>Figures are exact:</strong> calculated directly from the records.';
      } else if (data.ai_used) {
        setAiNote(true);
      } else if (data.commentary_key) {
        loadCommentary(data.commentary_key, data.report);
      } else {
        setAiNote(false, 'AI commentary is not available, so a plain summary was used.');
      }
      $('reportMeta').textContent = `Generated in ${((received - t0) / 1000).toFixed(1)}s${data.cached ? ' (from cache)' : ''}`;
      $('reportOutputWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
      reportRender(data.log_id, received);
    } catch (err) {
      showError($('reportError'), err.message);
    } finally {
      clearTimeout(slow);
      $('reportBtn').disabled = false;
      $('reportLoading').hidden = true;
    }
  });
  $('reportDoc').addEventListener('input', () => { docEdited = true; });
  $('copyReport').addEventListener('click', e => {
    const btn = e.currentTarget;
    if (!reportIsTables()) return copyText($('reportOutput').value, btn);
    // Copies as tables (pastes into Word, Google Docs or Excel), with a plain-text fallback
    const html = `<style>${REPORT_CSS}</style><div class="rp-doc">${$('reportDoc').innerHTML}</div>`;
    const text = $('reportDoc').innerText;
    const done = () => { const t = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = t), 1500); };
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })])
        .then(done).catch(() => copyText(text, btn));
    } else copyText(text, btn);
  });
  $('printReport').addEventListener('click', () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const body = reportIsTables()
      ? `<div class="rp-doc">${$('reportDoc').innerHTML.split('src="/assets/').join(`src="${location.origin}/assets/`)}</div>`
      : `<pre style="font:13px/1.6 ui-monospace,Consolas,monospace;white-space:pre-wrap;margin:0">${escapeHtml($('reportOutput').value)}</pre>`;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Mabayuan Express Report</title><style>${REPORT_CSS}
      body { margin:28px; background:#fff; } .rp-doc { border:0; padding:0; border-radius:0; }
      @page { size:A4; margin:16mm; } .rp-table tr { page-break-inside:avoid; } h3 { page-break-after:avoid; }
      </style></head><body>${body}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);   // let the seal image load
  });
})();
