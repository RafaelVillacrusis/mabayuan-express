/**
 * Real-time updates (Socket.IO).
 *
 * Rooms are assigned by the SERVER from the logged-in session — a browser can't
 * join another resident's room or a staff/captain room just by asking:
 *   public              every visitor (landing page, help pages)
 *   role:<role>         staff · captain · system_admin · resident
 *   resident:<id>       one resident's own updates
 *
 * Events sent to browsers:
 *   dashboard:refresh   data for a role changed — reload what's on screen
 *   notification:new    a notification for this resident / role
 *   public:refresh      public data changed (announcements, document list)
 */
let ioInstance = null;

function roomsForSession(session) {
  const rooms = ['public'];
  if (session && session.resident && session.resident.resident_id) {
    rooms.push(`resident:${session.resident.resident_id}`, 'role:resident');
  } else if (session && session.user && session.user.role) {
    rooms.push(`role:${session.user.role}`);
  }
  return rooms;
}

function initRealtime(io, sessionMiddleware) {
  ioInstance = io;
  // Give sockets access to the same express-session as normal requests
  if (sessionMiddleware) io.engine.use(sessionMiddleware);

  io.on('connection', (socket) => {
    const session = socket.request && socket.request.session;
    const allowed = new Set(roomsForSession(session));
    allowed.forEach(room => socket.join(room));

    // Older pages still ask to join rooms — only honour rooms this session is allowed in
    socket.on('join:resident', (residentId) => {
      const room = `resident:${residentId}`;
      if (allowed.has(room)) socket.join(room);
    });
    socket.on('join:role', (role) => {
      const room = `role:${role}`;
      if (allowed.has(room)) socket.join(room);
    });
  });
}

function emitResidentNotification(residentId, payload) {
  if (!ioInstance || !residentId) return;
  ioInstance.to(`resident:${residentId}`).emit('notification:new', payload);
}

function emitRoleRefresh(role, payload = {}) {
  if (!ioInstance || !role) return;
  ioInstance.to(`role:${role}`).emit('dashboard:refresh', payload);
  // Anything residents can see may also be on the public pages (announcements, documents)
  if (role === 'resident') ioInstance.to('public').emit('public:refresh', payload);
}

function emitRoleNotification(role, payload) {
  if (!ioInstance || !role) return;
  ioInstance.to(`role:${role}`).emit('notification:new', payload);
}

/** Announcement for everyone: logged-in users get the notification, visitors get a refresh. */
function emitBroadcastNotification(payload) {
  if (!ioInstance) return;
  ['role:resident', 'role:staff', 'role:captain', 'role:system_admin'].forEach(r => ioInstance.to(r).emit('notification:new', payload));
  ioInstance.to('public').emit('public:refresh', { topic: 'announcements' });
}

module.exports = { initRealtime, emitResidentNotification, emitRoleRefresh, emitRoleNotification, emitBroadcastNotification };
