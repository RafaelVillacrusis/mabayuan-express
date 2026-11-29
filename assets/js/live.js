/**
 * Live updates for any page.
 *
 *   mxLive.on(refreshFn)            call refreshFn whenever relevant data changes
 *   mxLive.on(refreshFn, { events: ['public:refresh'] })   only for some events
 *
 * - Connects once per page (the server puts this browser in the right rooms from its login).
 * - Several quick changes trigger one refresh (debounced).
 * - Waits while the user is typing in a form, then refreshes when they leave the field.
 * - Refreshes after reconnecting and when the tab becomes visible again, so nothing is missed.
 */
(function () {
  if (window.mxLive) return;
  const handlers = [];
  const DEFAULT_EVENTS = ['dashboard:refresh', 'notification:new', 'public:refresh'];
  let socket = null;
  let timer = null;
  let pendingEvents = new Set();
  let hiddenSince = null;

  const typing = () => {
    const el = document.activeElement;
    return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)) || el.tagName === 'SELECT' || el.isContentEditable);
  };

  function run() {
    timer = null;
    if (typing()) {                                   // don't pull the rug while someone types
      document.addEventListener('focusout', () => setTimeout(schedule, 50), { once: true });
      return;
    }
    const events = pendingEvents;
    pendingEvents = new Set();
    handlers.forEach(h => {
      if (h.events.some(e => events.has(e) || events.has('*'))) {
        try { Promise.resolve(h.fn()).catch(err => console.warn('[live] refresh failed', err)); }
        catch (err) { console.warn('[live] refresh failed', err); }
      }
    });
  }
  function schedule(eventName) {
    if (eventName) pendingEvents.add(eventName);
    if (!pendingEvents.size) return;
    clearTimeout(timer);
    timer = setTimeout(run, 350);
  }

  function connect() {
    if (socket || typeof io !== 'function') return;
    socket = io({ transports: ['websocket', 'polling'] });
    DEFAULT_EVENTS.forEach(ev => socket.on(ev, () => schedule(ev)));
    let first = true;
    socket.on('connect', () => { if (!first) schedule('*'); first = false; });   // caught up after a reconnect
  }

  function ensureSocketLib() {
    if (typeof io === 'function') return connect();
    if (document.querySelector('script[data-mx-socket]')) return;
    const s = document.createElement('script');
    s.src = '/socket.io/socket.io.js';
    s.dataset.mxSocket = '1';
    s.onload = connect;
    document.head.appendChild(s);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenSince = Date.now(); return; }
    if (hiddenSince && Date.now() - hiddenSince > 20000) schedule('*');
    hiddenSince = null;
  });

  window.mxLive = {
    on(fn, opts = {}) {
      handlers.push({ fn, events: opts.events || DEFAULT_EVENTS });
      ensureSocketLib();
    },
    get socket() { return socket; },
  };
})();
