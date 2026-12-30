CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','doctor','patient')),
  phone         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS doctors (
  id               SERIAL PRIMARY KEY,
  user_id          INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  specialization   TEXT NOT NULL,
  license_number   TEXT,
  experience_years INTEGER NOT NULL DEFAULT 0,
  consultation_fee INTEGER NOT NULL DEFAULT 0,
  verified         BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS patients (
  id      SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  age     INTEGER,
  gender  TEXT,
  address TEXT
);

CREATE TABLE IF NOT EXISTS triage_logs (
  id         SERIAL PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  symptoms   TEXT NOT NULL,
  urgency    TEXT NOT NULL,
  specialty  TEXT NOT NULL,
  summary    TEXT,
  source     TEXT NOT NULL DEFAULT 'rules',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id               SERIAL PRIMARY KEY,
  patient_id       INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id        INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_date TEXT NOT NULL,
  appointment_time TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'en_attente' CHECK (status IN ('en_attente','confirme','termine','annule')),
  reason           TEXT,
  mode             TEXT NOT NULL DEFAULT 'video' CHECK (mode IN ('video','chat')),
  triage_id        INTEGER REFERENCES triage_logs(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS appt_slot_idx ON appointments (doctor_id, appointment_date, appointment_time) WHERE status <> 'annule';
CREATE INDEX IF NOT EXISTS appt_patient_idx ON appointments (patient_id);

CREATE TABLE IF NOT EXISTS consultation_messages (
  id             SERIAL PRIMARY KEY,
  appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  sender_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text           TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS msg_appt_idx ON consultation_messages (appointment_id, id);

CREATE TABLE IF NOT EXISTS medical_records (
  id             SERIAL PRIMARY KEY,
  patient_id     INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id      INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  diagnosis      TEXT NOT NULL,
  notes          TEXT,
  follow_up_date TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id              SERIAL PRIMARY KEY,
  record_id       INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE CASCADE,
  medication_name TEXT NOT NULL,
  dosage          TEXT,
  frequency       TEXT,
  duration        TEXT,
  instructions    TEXT
);

CREATE TABLE IF NOT EXISTS invoices (
  id               SERIAL PRIMARY KEY,
  patient_id       INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  consultation_fee INTEGER NOT NULL DEFAULT 0,
  medication_cost  INTEGER NOT NULL DEFAULT 0,
  lab_test_cost    INTEGER NOT NULL DEFAULT 0,
  discount         INTEGER NOT NULL DEFAULT 0,
  total_amount     INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'impayee' CHECK (status IN ('impayee','payee','annulee')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type           TEXT NOT NULL,
  title          TEXT NOT NULL,
  body           TEXT,
  data           TEXT,
  appointment_id INTEGER REFERENCES appointments(id) ON DELETE CASCADE,
  dedupe_key     TEXT,
  read_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notif_user_idx ON notifications (user_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS notif_dedupe_idx ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- ===== Vérification des médecins par documents légaux =====
-- Statuts : incomplete (documents à fournir) · pending (en cours d'examen) · approved · rejected (à corriger) · suspended
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'incomplete';
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS verification_note TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS reviewed_by INTEGER;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS documents_consent_at TIMESTAMPTZ;
-- Médecins déjà validés avant l'arrivée de cette fonction : conservés comme approuvés
UPDATE doctors SET verification_status = 'approved' WHERE verified = TRUE AND verification_status = 'incomplete';

CREATE TABLE IF NOT EXISTS doctor_documents (
  id            SERIAL PRIMARY KEY,
  doctor_id     INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  doc_type      TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL,
  content       BYTEA NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS docdoc_idx ON doctor_documents (doctor_id);

-- Fiche santé du patient (ajouts sans perte sur une base existante)
ALTER TABLE patients ADD COLUMN IF NOT EXISTS health JSONB;
