/* Report Generator — Download as PDF or Excel.
 * Both files are built from the report as it is on screen (#reportDoc), so edits are kept.
 * The libraries load the first time they are needed: /vendor/jspdf, /vendor/jspdf-autotable, /vendor/exceljs. */
(function () {
  const $ = id => document.getElementById(id);
  const btn = $('downloadBtn'), menu = $('downloadMenu');
  if (!btn || !menu) return;

  const MAROON = [122, 45, 56], HEAD_BG = [246, 239, 240], HEAD_TX = [91, 70, 72], LINE = [230, 220, 221];
  const loaded = {};
  function loadScript(src) {
    if (!loaded[src]) loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => { delete loaded[src]; reject(new Error('Could not load the download tool. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }

  // ── Read the report from the page ───────────────────────────────────────
  const isTables = () => !$('reportDoc').hidden;
  function readTable(t) {
    const rowsOf = sel => [...t.querySelectorAll(sel)].map(tr => [...tr.cells].map(c => ({ text: c.textContent.replace(/\s+/g, ' ').trim(), align: c.classList.contains('r') ? 'right' : c.classList.contains('c') ? 'center' : 'left' })));
    return { head: rowsOf(':scope > thead > tr')[0] || null, body: rowsOf(':scope > tbody > tr'), foot: rowsOf(':scope > tfoot > tr')[0] || null };
  }
  function readReport() {
    const root = $('reportDoc');
    const out = { title: (root.querySelector('.rp-head h2') || {}).innerText || 'Report', meta: [], blocks: [], note: '' };
    let heading = null;
    for (const el of root.children) {
      if (el.matches('.rp-head')) continue;
      if (el.matches('table.rp-meta')) out.meta = readTable(el).body.map(r => r.map(c => c.text));
      else if (el.matches('h3')) heading = el.innerText.trim();
      else if (el.matches('p.rp-note')) out.note = el.innerText.trim();
      else if (el.matches('table')) { out.blocks.push({ heading, table: readTable(el) }); heading = null; }
      else if (el.matches('p')) { out.blocks.push({ heading, text: el.innerText.trim() }); heading = null; }
    }
    return out;
  }
  const fileBase = title => `${String(title).replace(/[\\/:*?"<>|]+/g, '').trim() || 'Report'} - ${new Date().toISOString().slice(0, 10)}`;
  async function logoDataUrl() {
    try {
      const blob = await (await fetch('/assets/img/logo-96.png')).blob();
      return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(null); fr.readAsDataURL(blob); });
    } catch { return null; }
  }
  // jsPDF's built-in fonts only know basic Latin characters
  const pdfText = s => String(s ?? '').replace(/₱/g, 'PHP ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');

  // ── PDF ─────────────────────────────────────────────────────────────────
  async function savePdf() {
    await loadScript('/vendor/jspdf/jspdf.umd.min.js');
    await loadScript('/vendor/jspdf-autotable/jspdf.plugin.autotable.min.js');
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), M = 15;
    let y = M;
    const logo = await logoDataUrl();
    const ensure = need => { if (y + need > H - 18) { pdf.addPage(); y = M; } };

    if (!isTables()) {   // announcement / plain text
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(11);
      const lines = pdf.splitTextToSize(pdfText($('reportOutput').value), W - 2 * M);
      lines.forEach(line => { ensure(6); pdf.text(line, M, y); y += 5.5; });
      footer(pdf, W, H, M);
      pdf.save(`${fileBase('Announcement')}.pdf`);
      return;
    }

    const r = readReport();
    // header
    if (logo) pdf.addImage(logo, 'PNG', M, y, 16, 16);
    const tx = logo ? M + 20 : M;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(122, 113, 115);
    pdf.text('REPUBLIC OF THE PHILIPPINES  ·  BARANGAY MABAYUAN, OLONGAPO CITY'.replace('·', '-'), tx, y + 5);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.setTextColor(31, 27, 28);
    pdf.text(pdfText(r.title), tx, y + 12);
    y += 19;
    pdf.setDrawColor(...MAROON); pdf.setLineWidth(0.7); pdf.line(M, y, W - M, y);
    y += 5;

    const common = {
      margin: { left: M, right: M, bottom: 20 },
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 2.2, lineColor: LINE, lineWidth: 0.2, textColor: [31, 27, 28], overflow: 'linebreak' },
      headStyles: { fillColor: HEAD_BG, textColor: HEAD_TX, fontStyle: 'bold', fontSize: 8 },
      footStyles: { fillColor: HEAD_BG, textColor: [31, 27, 28], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [252, 249, 249] },
      theme: 'grid',
    };
    if (r.meta.length) {
      pdf.autoTable({ ...common, startY: y, body: r.meta.map(row => row.map(pdfText)),
        columnStyles: { 0: { cellWidth: 48, fontStyle: 'bold', textColor: HEAD_TX, fillColor: [252, 249, 249] } }, alternateRowStyles: {} });
      y = pdf.lastAutoTable.finalY + 6;
    }
    for (const b of r.blocks) {
      ensure(18);
      if (b.heading) {
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9.5); pdf.setTextColor(...MAROON);
        pdf.text(pdfText(b.heading).toUpperCase(), M, y);
        y += 3;
      }
      if (b.text != null) {
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.setTextColor(61, 53, 55);
        const lines = pdf.splitTextToSize(pdfText(b.text), W - 2 * M);
        y += 2;
        lines.forEach(line => { ensure(5.5); pdf.text(line, M, y); y += 5; });
        y += 4;
        continue;
      }
      const t = b.table;
      const align = (t.head || t.body[0] || []).map((c, i) => (t.body[0] && t.body[0][i] ? t.body[0][i].align : c.align));
      const columnStyles = Object.fromEntries(align.map((a, i) => [i, { halign: a }]));
      pdf.autoTable({
        ...common, startY: y, columnStyles,
        head: t.head ? [t.head.map(c => pdfText(c.text))] : undefined,
        body: t.body.map(row => row.map(c => pdfText(c.text))),
        foot: t.foot ? [t.foot.map(c => pdfText(c.text))] : undefined,
        showFoot: 'lastPage',
        didParseCell: d => { if (d.section !== 'body' && align[d.column.index]) d.cell.styles.halign = align[d.column.index]; },
      });
      y = pdf.lastAutoTable.finalY + 7;
    }
    if (r.note) {
      ensure(14);
      pdf.setDrawColor(238, 228, 229); pdf.setLineWidth(0.3); pdf.line(M, y, W - M, y); y += 5;
      pdf.setFont('helvetica', 'italic'); pdf.setFontSize(8.5); pdf.setTextColor(122, 113, 115);
      pdf.splitTextToSize(pdfText(r.note), W - 2 * M).forEach(line => { ensure(5); pdf.text(line, M, y); y += 4.2; });
    }
    footer(pdf, W, H, M);
    pdf.save(`${fileBase(r.title)}.pdf`);
  }
  function footer(pdf, W, H, M) {
    const n = pdf.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      pdf.setPage(i);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(150, 140, 142);
      pdf.text('Mabayuan Express - Barangay Mabayuan, Olongapo City', M, H - 9);
      pdf.text(`Page ${i} of ${n}`, W - M, H - 9, { align: 'right' });
    }
  }

  // ── Excel ───────────────────────────────────────────────────────────────
  // "19" → 19, "51.4%" → 0.514 (as %), "PHP 2,590.00" → 2590 (as money); everything else stays text
  function cellValue(text) {
    const t = String(text).trim();
    if (/^-?\d{1,3}(,\d{3})*(\.\d+)?$|^-?\d+(\.\d+)?$/.test(t)) return { v: Number(t.replace(/,/g, '')), fmt: t.includes('.') ? '#,##0.0' : '#,##0' };
    let m = t.match(/^(-?\d+(?:\.\d+)?)%$/);
    if (m) return { v: Number(m[1]) / 100, fmt: '0.0%' };
    m = t.match(/^(?:PHP|₱)\s?(-?[\d,]+(?:\.\d+)?)$/);
    if (m) return { v: Number(m[1].replace(/,/g, '')), fmt: '"PHP" #,##0.00' };
    return { v: t };
  }
  async function saveExcel() {
    if (!isTables()) throw new Error('Excel is available for report summaries. Use PDF for announcements.');
    await loadScript('/vendor/exceljs/exceljs.min.js');
    const r = readReport();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Mabayuan Express';
    wb.created = new Date();
    const ws = wb.addWorksheet('Report', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }, views: [{ showGridLines: false }] });
    const maxCols = Math.max(2, ...r.blocks.filter(b => b.table).map(b => (b.table.head || b.table.body[0] || []).length));
    const widths = new Array(maxCols).fill(10);
    const border = { style: 'thin', color: { argb: 'FFE6DCDD' } };
    const boxed = cell => { cell.border = { top: border, left: border, bottom: border, right: border }; };
    const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const track = (i, text) => { widths[i] = Math.min(60, Math.max(widths[i], String(text).length + 2)); };

    let row = ws.addRow(['Republic of the Philippines · Barangay Mabayuan, Olongapo City']);
    row.font = { size: 9, color: { argb: 'FF7A7173' } };
    row = ws.addRow([r.title]);
    row.font = { size: 16, bold: true, color: { argb: 'FF1F1B1C' } };
    row.height = 24;
    ws.addRow([]);
    r.meta.forEach(([k, v]) => {
      const rr = ws.addRow([k, v]);
      rr.getCell(1).font = { bold: true, color: { argb: 'FF5B4648' } };
      rr.getCell(1).fill = fill('FFFCF9F9');
      ws.mergeCells(rr.number, 2, rr.number, maxCols);
      [1, 2].forEach(c => boxed(rr.getCell(c)));
      track(0, k);
    });

    for (const b of r.blocks) {
      ws.addRow([]);
      if (b.heading) {
        const h = ws.addRow([b.heading.toUpperCase()]);
        h.font = { bold: true, size: 11, color: { argb: 'FF7A2D38' } };
      }
      if (b.text != null) {
        const tr = ws.addRow([b.text]);
        ws.mergeCells(tr.number, 1, tr.number, maxCols);
        tr.getCell(1).alignment = { wrapText: true, vertical: 'top' };
        tr.height = Math.min(160, 15 * Math.ceil(b.text.length / 95));
        continue;
      }
      const t = b.table;
      const align = (t.body[0] || t.head || []).map(c => c.align);
      if (t.head) {
        const hr = ws.addRow(t.head.map(c => c.text));
        hr.eachCell((c, i) => { c.font = { bold: true, size: 9, color: { argb: 'FF5B4648' } }; c.fill = fill('FFF6EFF0'); boxed(c); c.alignment = { horizontal: align[i - 1] || 'left', vertical: 'middle', wrapText: true }; track(i - 1, c.value); });
      }
      const addCells = (cells, isFoot) => {
        const values = cells.map(c => cellValue(c.text));
        const rr = ws.addRow(values.map(x => x.v));
        values.forEach((x, i) => {
          const c = rr.getCell(i + 1);
          if (x.fmt) c.numFmt = x.fmt;
          c.alignment = { horizontal: align[i] || 'left', vertical: 'top', wrapText: true };
          boxed(c);
          if (isFoot) { c.font = { bold: true }; c.fill = fill('FFF6EFF0'); }
          track(i, cells[i].text);
        });
      };
      t.body.forEach(cells => addCells(cells, false));
      if (t.foot) addCells(t.foot, true);
    }
    if (r.note) {
      ws.addRow([]);
      const nr = ws.addRow([r.note]);
      ws.mergeCells(nr.number, 1, nr.number, maxCols);
      nr.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF7A7173' } };
      nr.getCell(1).alignment = { wrapText: true };
      nr.height = 30;
    }
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    // long text in the first rows must not stretch column A
    ws.getColumn(1).width = Math.min(widths[0], 46);

    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${fileBase(r.title)}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // ── Dropdown ────────────────────────────────────────────────────────────
  function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  function sync() { $('dlExcel').disabled = !isTables(); $('dlExcel').title = isTables() ? '' : 'Excel is available for report summaries'; }
  btn.addEventListener('click', () => {
    const open = menu.hidden;
    sync();
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button:not(:disabled)').focus();
  });
  document.addEventListener('click', e => { if (!e.target.closest('.dl-wrap')) close(); });
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll('button:not(:disabled)')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    if (e.key === 'Escape') { close(); btn.focus(); }
  });
  async function run(kind) {
    close();
    const label = btn.querySelector('.dl-label');
    const before = label.textContent;
    btn.disabled = true;
    label.textContent = kind === 'pdf' ? 'Preparing PDF…' : 'Preparing Excel…';
    try {
      if (kind === 'pdf') await savePdf(); else await saveExcel();
      label.textContent = 'Downloaded ✓';
      setTimeout(() => { label.textContent = before; }, 1600);
    } catch (err) {
      console.error(err);
      label.textContent = before;
      const box = $('reportError');
      if (box) { box.textContent = err.message || 'The download failed. Please try again.'; box.hidden = false; }
    } finally {
      btn.disabled = false;
    }
  }
  $('dlPdf').addEventListener('click', () => run('pdf'));
  $('dlExcel').addEventListener('click', () => run('excel'));
})();
