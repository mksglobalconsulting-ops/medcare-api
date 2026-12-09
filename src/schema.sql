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
