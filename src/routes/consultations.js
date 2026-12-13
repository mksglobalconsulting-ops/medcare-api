const router = require('express').Router();
const crypto = require('crypto');
const db = require('../db');
const { config } = require('../config');
const { auth, wrap } = require('../middleware/auth');
const { notify } = require('../services/notify');

/** Seuls le patient et le médecin du rendez-vous, et seulement si celui-ci est confirmé. */
const guard = wrap(async (req, res, next) => {
  const appt = await db.one(
    `SELECT a.id, a.status, pu.id AS patient_user_id, du.id AS doctor_user_id
     FROM appointments a
     JOIN patients p ON p.id = a.patient_id JOIN users pu ON pu.id = p.user_id
     JOIN doctors d ON d.id = a.doctor_id JOIN users du ON du.id = d.user_id
     WHERE a.id = $1`, [parseInt(req.params.id, 10) || 0]);
  if (!appt || (appt.patient_user_id !== req.user.id && appt.doctor_user_id !== req.user.id)) return res.status(403).json({ message: 'Accès refusé.' });
  if (appt.status !== 'confirme') return res.status(409).json({ message: "La consultation n'est pas confirmée." });
  req.appt = appt;
  next();
});

router.get('/:id/messages', auth, guard, wrap(async (req, res) => {
  res.json(await db.many(
    'SELECT id, sender_id, text, created_at FROM consultation_messages WHERE appointment_id = $1 AND id > $2 ORDER BY id LIMIT 200',
    [req.appt.id, parseInt(req.query.after, 10) || 0]
  ));
}));

router.post('/:id/messages', auth, guard, wrap(async (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 2000);
  if (!text) return res.status(400).json({ message: 'Message vide.' });
  const row = await db.one(
    'INSERT INTO consultation_messages (appointment_id, sender_id, text) VALUES ($1,$2,$3) RETURNING id, sender_id, text, created_at',
    [req.appt.id, req.user.id, text]
  );
  const to = req.appt.patient_user_id === req.user.id ? req.appt.doctor_user_id : req.appt.patient_user_id;
  const pending = await db.one("SELECT 1 AS x FROM notifications WHERE user_id = $1 AND type = 'message' AND appointment_id = $2 AND read_at IS NULL", [to, req.appt.id]);
  if (!pending) await notify(to, { type: 'message', title: `Nouveau message de ${req.user.name}`, body: text.slice(0, 100), appointmentId: req.appt.id, data: { screen: 'AppointmentsTab', appointmentId: req.appt.id } });
  res.status(201).json(row);
}));

// Salle vidéo : nom impossible à deviner (HMAC du rendez-vous avec un secret serveur)
router.get('/:id/room', auth, guard, (req, res) => {
  const room = 'medcare-' + crypto.createHmac('sha256', config.roomSecret).update(String(req.appt.id)).digest('hex').slice(0, 24);
  res.json({ url: `${config.videoBaseUrl}/${room}` });
});

module.exports = router;
