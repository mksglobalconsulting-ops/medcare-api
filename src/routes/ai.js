const router = require('express').Router();
const db = require('../db');
const { auth, requireRole, wrap } = require('../middleware/auth');
const { profileOf } = require('../services/profiles');
const { classify } = require('../services/triage');
const { findAvailableDoctors } = require('../services/slots');

router.post('/triage', auth, requireRole('patient'), wrap(async (req, res) => {
  const symptoms = String(req.body?.symptoms || '').trim().slice(0, 1500);
  if (symptoms.length < 5) return res.status(400).json({ message: 'Décrivez vos symptômes en quelques mots.' });
  const patient = await profileOf(req.user);
  const specialties = (await db.many('SELECT DISTINCT specialization FROM doctors WHERE verified = TRUE')).map((r) => r.specialization);
  if (!specialties.includes('Médecine générale')) specialties.push('Médecine générale');

  const result = await classify(
    { symptoms, duration: String(req.body?.duration || '').slice(0, 60), age: patient.age, gender: patient.gender },
    specialties
  );
  const emergency = result.urgency === 'emergency';
  const doctors = emergency ? [] : await findAvailableDoctors({ specialty: result.specialty, limit: 3, slotsPerDoctor: 6 });

  const log = await db.one(
    'INSERT INTO triage_logs (patient_id, symptoms, urgency, specialty, summary, source) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [patient.id, symptoms, result.urgency, result.specialty, result.summary, result.source]
  );
  res.json({ triageId: log.id, emergency, urgency: result.urgency, specialty: result.specialty, summary: result.summary, advice: result.advice, doctors });
}));

module.exports = router;
