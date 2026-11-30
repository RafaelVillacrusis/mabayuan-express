const pool = require('../db');

/**
 * Idempotent schema updates, run once on server start.
 * The same statements are in resident_verification_migration.sql and ai_migration.sql
 * for running manually in the Supabase SQL editor.
 */
async function ensureSchema() {
  try {
    await pool.query(`
      ALTER TABLE residents ADD COLUMN IF NOT EXISTS valid_id_type VARCHAR(80);
      ALTER TABLE residents ADD COLUMN IF NOT EXISTS residency_cert_path TEXT;
      ALTER TABLE residents ADD COLUMN IF NOT EXISTS gender VARCHAR(20);
      ALTER TABLE residents ADD COLUMN IF NOT EXISTS address_lat DOUBLE PRECISION;
      ALTER TABLE residents ADD COLUMN IF NOT EXISTS address_lng DOUBLE PRECISION;
      ALTER TABLE requests  ADD COLUMN IF NOT EXISTS valid_id_path TEXT;
      ALTER TABLE requests  ADD COLUMN IF NOT EXISTS valid_id_type VARCHAR(80);
      ALTER TABLE requests  ADD COLUMN IF NOT EXISTS release_time TIME;

      -- Official document: values for the Word template, filled when the Captain approves
      ALTER TABLE requests  ADD COLUMN IF NOT EXISTS document_fields       JSONB;
      ALTER TABLE requests  ADD COLUMN IF NOT EXISTS document_generated_at TIMESTAMPTZ;
      ALTER TABLE requests  ADD COLUMN IF NOT EXISTS document_updated_at   TIMESTAMPTZ;
      ALTER TABLE requests  ADD COLUMN IF NOT EXISTS document_updated_by   INTEGER;

      -- Announcements: schedule in advance and expire on a chosen date
      ALTER TABLE captain_messages ADD COLUMN IF NOT EXISTS publish_at  TIMESTAMPTZ;
      ALTER TABLE captain_messages ADD COLUMN IF NOT EXISTS expires_at  TIMESTAMPTZ;
      ALTER TABLE captain_messages ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;
      ALTER TABLE captain_messages ADD COLUMN IF NOT EXISTS image_path  TEXT;
      UPDATE captain_messages SET publish_at = created_at, notified_at = created_at WHERE publish_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_captain_messages_publish ON captain_messages (publish_at DESC);

      CREATE TABLE IF NOT EXISTS profile_verifications (
        verification_id   SERIAL PRIMARY KEY,
        resident_id       INTEGER     NOT NULL,
        purpose           VARCHAR(20) NOT NULL,          -- 'email' | 'password'
        new_email         VARCHAR(160),
        new_password_hash TEXT,
        code_hash         TEXT        NOT NULL,
        attempts          INTEGER     NOT NULL DEFAULT 0,
        expires_at        TIMESTAMPTZ NOT NULL,
        consumed_at       TIMESTAMPTZ,
        created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_profile_verif_resident ON profile_verifications (resident_id, purpose);

      CREATE TABLE IF NOT EXISTS ai_inquiries (
        inquiry_id   SERIAL PRIMARY KEY,
        resident_id  INTEGER,
        user_id      INTEGER,
        source       VARCHAR(20)  NOT NULL DEFAULT 'chatbot',
        message      TEXT         NOT NULL,
        category     VARCHAR(60),
        subcategory  VARCHAR(120),
        intent       VARCHAR(200),
        created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_inquiries_created ON ai_inquiries (created_at DESC);

      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        log_id        SERIAL PRIMARY KEY,
        feature       VARCHAR(30)  NOT NULL,
        status        VARCHAR(20)  NOT NULL,
        error_code    VARCHAR(40),
        cached        BOOLEAN      NOT NULL DEFAULT FALSE,
        latency_ms    INTEGER,
        ui_render_ms  INTEGER,
        attempts      INTEGER      NOT NULL DEFAULT 0,
        created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage_logs (created_at DESC);
    `);
  } catch (err) {
    console.error('Schema migration failed:', err.message);
  }
}

module.exports = { ensureSchema };
