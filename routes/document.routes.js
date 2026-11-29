/**
 * Official documents generated from the Word templates. Staff and Captain only —
 * residents never see the templates or the generated file.
 *
 *   GET  /api/{staff|captain}/requests/:id/document        values + field list (JSON)
 *   GET  /api/{staff|captain}/requests/:id/document.docx   the filled Word file (after approval)
 *   PUT  /api/staff/requests/:id/document                  staff edits the values
 *   GET  /{staff|captain}/request/:id/print                print-ready view of the file
 */
const express = require('express');
const path = require('path');
const pool = require('../db');
const { requireRole } = require('../middleware/auth');
const { getRequestById, createRequestLog } = require('../actions/request.actions');
const { createAuditLog } = require('../actions/audit.actions');
const { refreshRoleDashboards } = require('../actions/notification.actions');
const T = require('../actions/document-template.actions');

const router = express.Router();
const ROLES = ['staff', 'captain'];

async function loadRequest(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(404).json({ error: 'Request not found.' }); return null; }
  const request = await getRequestById(id);
  if (!request) { res.status(404).json({ error: 'Request not found.' }); return null; }
  return request;
}

function documentPayload(request, role) {
  const t = T.templateFor(request.document_name);
  if (!t) return { available: false, document_name: request.document_name };
  const printable = T.PRINTABLE_STATUSES.includes(request.status);
  return {
    available: true,
    template: t.id,
    document_name: request.document_name,
    status: request.status,
    printable,
    can_edit: role === 'staff' && printable && request.status !== 'Claimed',
    generated_at: request.document_generated_at,
    updated_at: request.document_updated_at,
    fields: T.staffFields(t),
    values: T.buildValues(t, request, request),
  };
}

for (const role of ROLES) {
  router.get(`/api/${role}/requests/:id/document`, requireRole(role), async (req, res) => {
    try {
      const request = await loadRequest(req, res);
      if (request) res.json(documentPayload(request, role));
    } catch (err) {
      console.error('Document details error:', err);
      res.status(500).json({ error: 'Could not load the document details.' });
    }
  });

  router.get(`/api/${role}/requests/:id/document.docx`, requireRole(role), async (req, res) => {
    try {
      const request = await loadRequest(req, res);
      if (!request) return;
      const t = T.templateFor(request.document_name);
      if (!t) return res.status(404).json({ error: 'There is no template for this document.' });
      if (!T.PRINTABLE_STATUSES.includes(request.status)) {
        return res.status(403).json({ error: 'The document is generated once the Captain approves the request.' });
      }
      const buf = T.renderDocx(t, T.buildValues(t, request, request));
      const name = T.downloadName(request);
      res.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${name.replace(/[^\x20-\x7e]/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'Cache-Control': 'no-store',
      });
      res.send(buf);
    } catch (err) {
      console.error('Document generate error:', err);
      if (!res.headersSent) res.status(500).json({ error: 'Could not generate the document.' });
    }
  });

  router.get(`/${role}/request/:id/print`, requireRole(role), (req, res) =>
    res.sendFile(path.join(__dirname, '../dashboards/document_print.html')));
}

router.put('/api/staff/requests/:id/document', requireRole('staff'), async (req, res) => {
  try {
    const request = await loadRequest(req, res);
    if (!request) return;
    const t = T.templateFor(request.document_name);
    if (!t) return res.status(404).json({ error: 'There is no template for this document.' });
    if (!T.PRINTABLE_STATUSES.includes(request.status) || request.status === 'Claimed') {
      return res.status(409).json({ error: request.status === 'Claimed'
        ? 'This document has already been claimed and can no longer be edited.'
        : 'The document can be edited once the Captain approves the request.' });
    }
    const v = T.validateStaffInput(t, (req.body && req.body.values) || {});
    if (v.error) return res.status(400).json({ error: v.error, field: v.field });

    const before = T.buildValues(t, request, request);
    const merged = { ...before, ...v.values };
    const changed = Object.keys(v.values).filter(k => String(before[k] ?? '') !== String(v.values[k] ?? ''));
    if (!changed.length) return res.json({ ok: true, changed: [] });

    await pool.query(
      `UPDATE requests SET document_fields = $2::jsonb, document_updated_at = NOW(), document_updated_by = $3,
              document_generated_at = COALESCE(document_generated_at, NOW())
       WHERE request_id = $1`,
      [request.request_id, JSON.stringify(merged), req.session.user.user_id]);

    const labels = Object.fromEntries(T.allFields(t).map(f => [f.key, f.label]));
    const summary = `Edited the ${request.document_name}: ${changed.map(k => labels[k] || k).join(', ')}.`;
    await createRequestLog({
      requestId: request.request_id, actionType: 'DOCUMENT_EDITED',
      oldStatus: request.status, newStatus: request.status,
      remarks: summary, changedByUserId: req.session.user.user_id, changedByRole: 'staff',
    });
    await createAuditLog({
      actorUserId: req.session.user.user_id, actorRole: 'staff', targetType: 'request', targetId: request.request_id,
      action: 'DOCUMENT_EDITED', description: summary,
      metadata: { transaction_no: request.transaction_no, fields: changed },
    }).catch(() => {});
    refreshRoleDashboards('staff', 'captain');
    res.json({ ok: true, changed });
  } catch (err) {
    console.error('Document edit error:', err);
    res.status(500).json({ error: 'Could not save the document. Please try again.' });
  }
});

module.exports = router;
