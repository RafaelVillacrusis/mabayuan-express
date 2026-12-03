require('dotenv').config();

const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { Server } = require('socket.io');

// Ensure upload directories exist on startup
fs.mkdirSync(path.join(__dirname, 'uploads/ids'), { recursive: true });
const authRoutes = require('./routes/auth.routes');
const residentRoutes = require('./routes/resident.routes');
const systemAdminRoutes = require('./routes/systemAdmin.routes');
const captainRoutes = require('./routes/captain.routes');
const staffRoutes = require('./routes/staff.routes');
const helpRoutes = require('./routes/help.routes');
const aiRoutes = require('./routes/ai.routes');
const documentRoutes = require('./routes/document.routes');
const { initRealtime } = require('./node/realtime');

const app = express();
const server = http.createServer(app);
const io = new Server(server);


app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.set('trust proxy', 1);
const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || 'change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: true, sameSite: 'lax' }
});
app.use(sessionMiddleware);

// Real-time updates share the login session, so each browser only joins its own rooms
initRealtime(io, sessionMiddleware);

app.use('/assets', express.static(path.join(__dirname, 'assets')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
// Renders the filled Word document in the browser for printing (staff/captain print page)
app.use('/vendor/docx-preview', express.static(path.join(__dirname, 'node_modules/docx-preview/dist')));
// Map on the registration page (address must be inside Barangay Mabayuan)
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules/leaflet/dist')));
// Report Generator downloads (PDF / Excel), loaded only when used
app.use('/vendor/jspdf', express.static(path.join(__dirname, 'node_modules/jspdf/dist')));
app.use('/vendor/jspdf-autotable', express.static(path.join(__dirname, 'node_modules/jspdf-autotable/dist')));
app.use('/vendor/exceljs', express.static(path.join(__dirname, 'node_modules/exceljs/dist')));
app.use('/vendor/jszip', express.static(path.join(__dirname, 'node_modules/jszip/dist')));

app.use(authRoutes);
app.use(residentRoutes);
app.use(systemAdminRoutes);
app.use(captainRoutes);
app.use(staffRoutes);
app.use(helpRoutes);
app.use(aiRoutes);
app.use(documentRoutes);

app.use((req, res) => {
  res.status(404).send('Page not found.');
});

// Ensure new columns/tables exist (see resident_verification_migration.sql, ai_migration.sql)
require('./actions/schema.actions').ensureSchema()
  .then(() => require('./actions/notification.actions').startAnnouncementScheduler());

const port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
