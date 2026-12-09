const router = require('express').Router();
const db = require('../db');
const { auth, requireRole, wrap } = require('../middleware/auth');
const { profileOf } = require('../services/profiles');

// Admin : tous les patients. Médecin : uniquement ses propres patients (rendez-vous non annulés).
router.get('/', auth, requireRole('admin', 'doctor'), wrap(async (req, res) => {
  const base = 'SELECT p.id, u.name, u.phone, p.age, p.gender, p.address FROM patients p JOIN users u ON u.id = p.user_id';
  if (req.user.role === 'admin') return res.json(await db.many(`${base} ORDER BY u.name`));
  const doc = await profileOf(req.user);
  res.json(await db.many(
    `${base} WHERE p.id IN (SELECT patient_id FROM appointments WHERE doctor_id = $1 AND status <> 'annule') ORDER BY u.name`,
    [doc.id]
  ));
}));

module.exports = router;
