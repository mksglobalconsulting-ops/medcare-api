const router = require('express').Router();
const db = require('../db');
const { auth, requireRole, wrap } = require('../middleware/auth');
const { profileOf, doctorTreats } = require('../services/profiles');
const { saveHealth } = require('../services/health');
const { notify, userOfPatient } = require('../services/notify');

/** Qui peut lire le dossier d'un patient : lui-même, l'admin, ou un médecin qui le suit. */
async function canAccessPatient(user, patientId) {
  if (user.role === 'admin') return true;
  const profile = await profileOf(user);
  if (!profile) return false;
  if (user.role === 'patient') return profile.id === patientId;
  return doctorTreats(profile.id, patientId);
}

router.put('/health/me', auth, requireRole('patient'), wrap(async (req, res) => {
  res.json(await saveHealth(req.user.id, req.body));
}));

router.get('/patient/:pid/health', auth, wrap(async (req, res) => {
  const pid = parseInt(req.params.pid, 10) || 0;
  if (!(await canAccessPatient(req.user, pid))) return res.status(403).json({ message: 'Accès refusé.' });
  const row = await db.one('SELECT health FROM patients WHERE id = $1', [pid]);
  res.json(row?.health || null);
}));

router.get('/patient/:pid', auth, wrap(async (req, res) => {
  const pid = parseInt(req.params.pid, 10) || 0;
  if (!(await canAccessPatient(req.user, pid))) return res.status(403).json({ message: 'Accès refusé.' });
  const records = await db.many(
    `SELECT r.id, r.diagnosis, r.notes, r.follow_up_date, r.created_at, u.name AS doctor_name
     FROM medical_records r JOIN doctors d ON d.id = r.doctor_id JOIN users u ON u.id = d.user_id
     WHERE r.patient_id = $1 ORDER BY r.created_at DESC, r.id DESC`, [pid]);
  for (const r of records) {
    r.prescriptions = await db.many('SELECT id, medication_name, dosage, frequency, duration, instructions FROM prescriptions WHERE record_id = $1 ORDER BY id', [r.id]);
  }
  res.json(records);
}));

router.post('/', auth, requireRole('doctor'), wrap(async (req, res) => {
  const { patientId, diagnosis, notes, followUpDate, prescriptions } = req.body || {};
  const pid = parseInt(patientId, 10) || 0;
  if (!diagnosis || !String(diagnosis).trim()) return res.status(400).json({ message: 'Le diagnostic est requis.' });
  const doctor = await profileOf(req.user);
  if (!(await doctorTreats(doctor.id, pid))) return res.status(403).json({ message: "Vous n'avez pas de rendez-vous avec ce patient." });

  const rec = await db.one(
    'INSERT INTO medical_records (patient_id, doctor_id, diagnosis, notes, follow_up_date) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [pid, doctor.id, String(diagnosis).slice(0, 2000), notes ? String(notes).slice(0, 4000) : null, /^\d{4}-\d{2}-\d{2}$/.test(followUpDate || '') ? followUpDate : null]
  );
  let rxCount = 0;
  for (const p of (Array.isArray(prescriptions) ? prescriptions : []).slice(0, 30)) {
    if (!p?.medicationName || !String(p.medicationName).trim()) continue;
    rxCount++;
    await db.query(
      'INSERT INTO prescriptions (record_id, medication_name, dosage, frequency, duration, instructions) VALUES ($1,$2,$3,$4,$5,$6)',
      [rec.id, String(p.medicationName).slice(0, 120), p.dosage ? String(p.dosage).slice(0, 80) : null, p.frequency ? String(p.frequency).slice(0, 80) : null, p.duration ? String(p.duration).slice(0, 80) : null, p.instructions ? String(p.instructions).slice(0, 400) : null]
    );
  }
  await notify(await userOfPatient(pid), rxCount > 0
    ? { type: 'prescription', title: 'Ordonnance disponible', body: `Dr ${req.user.name} a ajouté une ordonnance (${rxCount} médicament${rxCount > 1 ? 's' : ''}).`, data: { screen: 'MedicalRecords' } }
    : { type: 'record', title: 'Nouveau compte rendu', body: `Dr ${req.user.name} a mis à jour votre dossier médical.`, data: { screen: 'MedicalRecords' } });
  res.status(201).json({ id: rec.id });
}));

module.exports = router;
