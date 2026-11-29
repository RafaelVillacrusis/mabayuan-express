require('dotenv').config();

const otpStore = new Map();

function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Send OTP via Brevo API (no SMTP - works on Render free tier)
 */
async function sendOTP(email) {
  const code = generateOTP();
  const key = email.toLowerCase().trim();
  // Keep earlier codes that haven't expired, so a code from an earlier email still works after "Resend"
  const now = Date.now();
  const earlier = (otpStore.get(key)?.codes || []).filter(c => c.expiresAt > now).slice(-4);
  otpStore.set(key, { codes: [...earlier, { code, expiresAt: now + 10 * 60 * 1000 }] });

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'api-key': process.env.BREVO_API_KEY,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      sender: {
        name: 'Mabayuan Express',
        email: process.env.BREVO_FROM
      },
      to: [{ email }],
      subject: 'Mabayuan Express — Password Reset OTP',
      htmlContent: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #e5e7eb;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#1e293b;">Password Reset</h2>
        <p style="color:#64748b;margin:0 0 24px;">Use the code below to reset your password. Expires in <strong>10 minutes</strong>.</p>
        <div style="font-size:36px;font-weight:700;letter-spacing:8px;text-align:center;padding:20px;background:#f1f5f9;border-radius:8px;color:#0f172a;">${code}</div>
        <p style="color:#94a3b8;font-size:13px;margin-top:24px;">If you did not request this, ignore this email.</p>
      </div>`
    })
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Brevo API error: ${response.status} - ${err}`);
  }

  return true;
}

function verifyOTP(email, code) {
  const key = String(email || '').toLowerCase().trim();
  const entry = otpStore.get(key);
  if (!entry) return { valid: false, reason: 'No OTP found. Please request a new one.' };
  const live = entry.codes.filter(c => c.expiresAt > Date.now());
  if (!live.length) {
    otpStore.delete(key);
    return { valid: false, reason: 'OTP has expired. Please request a new one.' };
  }
  const entered = String(code || '').replace(/\D/g, '');
  if (!live.some(c => c.code === entered)) return { valid: false, reason: 'Incorrect OTP code.' };
  otpStore.delete(key);
  return { valid: true };
}

module.exports = { sendOTP, verifyOTP };
