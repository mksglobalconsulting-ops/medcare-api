const router = require('express').Router();
const db = require('../db');
const { config } = require('../config');
const { auth, requireRole, wrap } = require('../middleware/auth');
const { profileOf } = require('../services/profiles');
const { isFuture, isWorkingSlot } = require('../services/slots');
const { notify, modeLabel, whenLabel } = require('../services/notify');

const SELECT = `
  SELECT a.id, a.appointment_date, a.appointment_time, a.status, a.reason, a.mode, a.triage_id,
         du.name AS doctor_name, d.specialization, pu.name AS patient_name, pu.phone AS patient_phone
  FROM appointments a
  JOIN doctors d ON d.id = a.doctor_id JOIN users du ON du.id = d.user_id
  JOIN patients p ON p.id = a.patient_id JOIN users pu ON pu.id = p.user_id`;

router.get('/mine', auth, wrap(async (req, res) => {
  const params = [];
  const where = [];
  if (req.user.role !== 'admin') {
    const profile = await profileOf(req.user);
    if (!profile) return res.json([]);
    params.push(profile.id);
    where.push(req.user.role === 'doctor' ? `a.doctor_id = $${params.length}` : `a.patient_id = $${params.length}`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '')) {
    params.push(req.query.date);
    where.push(`a.appointment_date = $${params.length}`);
  }
  res.json(await db.many(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.appointment_date, a.appointment_time`, params));
}));

router.post('/', auth, requireRole('patient'), wrap(async (req, res) => {
  const { doctorId, date, time, reason, mode, triageId } = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return res.status(400).json({ message: 'Date ou heure invalide.' });
  const m = mode === 'chat' ? 'chat' : 'video';
  if (!isFuture(date, time)) return res.status(400).json({ message: 'Choisissez un créneau dans le futur.' });
  if (!isWorkingSlot(date, time)) return res.status(400).json({ message: `Créneau hors horaires de consultation (${config.workStart}h–${config.workEnd}h).` });

  const doctor = await db.one('SELECT id FROM doctors WHERE id = $1 AND verified = TRUE', [parseInt(doctorId, 10) || 0]);
  if (!doctor) return res.status(404).json({ message: 'Médecin introuvable ou non disponible.' });
  const patient = await profileOf(req.user);

  // On ne rattache que l'analyse IA de CE patient
  let tId = null;
  if (triageId) {
    const t = await db.one('SELECT id FROM triage_logs WHERE id = $1 AND patient_id = $2', [parseInt(triageId, 10) || 0, patient.id]);
    tId = t ? t.id : null;
  }
  try {
    const row = await db.one(
      `INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, status, reason, mode, triage_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [patient.id, doctor.id, date, time, config.autoConfirm ? 'confirme' : 'en_attente', reason ? String(reason).slice(0, 600) : null, m, tId]
    );
    const doc = await db.one('SELECT du.id AS uid, du.name FROM doctors d JOIN users du ON du.id = d.user_id WHERE d.id = $1', [doctor.id]);
    const when = whenLabel(date, time);
    await notify(doc.uid, { type: 'appointment_new', title: 'Nouveau rendez-vous', body: `${req.user.name} · ${when} · ${modeLabel(m)}`, appointmentId: row.id, data: { screen: 'AppointmentsTab', appointmentId: row.id } });
    await notify(req.user.id, config.autoConfirm
      ? { type: 'appointment_confirmed', title: 'Rendez-vous confirmé', body: `Dr ${doc.name} · ${when} · ${modeLabel(m)}`, appointmentId: row.id, data: { screen: 'AppointmentsTab', appointmentId: row.id } }
      : { type: 'appointment_pending', title: 'Rendez-vous en attente', body: `Dr ${doc.name} · ${when}. Le médecin doit confirmer.`, appointmentId: row.id, data: { screen: 'AppointmentsTab', appointmentId: row.id } });
    res.status(201).json({ id: row.id });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ message: "Ce créneau vient d'être réservé. Choisissez-en un autre." });
    throw e;
  }
}));

router.put('/:id/status', auth, wrap(async (req, res) => {
  const status = req.body?.status;
  if (!['en_attente', 'confirme', 'termine', 'annule'].includes(status)) return res.status(400).json({ message: 'Statut invalide.' });
  const id = parseInt(req.params.id, 10) || 0;
  const appt = await db.one('SELECT id, doctor_id, patient_id FROM appointments WHERE id = $1', [id]);
  if (!appt) return res.status(404).json({ message: 'Rendez-vous introuvable.' });

  const profile = await profileOf(req.user);
  const isOwnerDoctor = req.user.role === 'doctor' && profile?.id === appt.doctor_id;
  const isOwnerPatient = req.user.role === 'patient' && profile?.id === appt.patient_id;
  const allowed = req.user.role === 'admin' || isOwnerDoctor || (isOwnerPatient && status === 'annule'); // un patient peut seulement annuler
  if (!allowed) return res.status(403).json({ message: 'Action non autorisée.' });

  try {
    await db.query('UPDATE appointments SET status = $1 WHERE id = $2', [status, id]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ message: 'Ce créneau est déjà pris par un autre rendez-vous.' });
    throw e;
  }
  const info = await db.one(
    `SELECT a.appointment_date AS d, a.appointment_time AS t, pu.id AS pid, pu.name AS pname, du.id AS did, du.name AS dname
     FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN users pu ON pu.id = p.user_id
     JOIN doctors d ON d.id = a.doctor_id JOIN users du ON du.id = d.user_id WHERE a.id = $1`, [id]);
  const when = whenLabel(info.d, info.t);
  const base = { appointmentId: id, data: { screen: 'AppointmentsTab', appointmentId: id } };
  if (status === 'annule') {
    if (req.user.id !== info.pid) await notify(info.pid, { ...base, type: 'appointment_cancelled', title: 'Rendez-vous annulé', body: `Votre rendez-vous du ${when} avec Dr ${info.dname} a été annulé.` });
    if (req.user.id !== info.did) await notify(info.did, { ...base, type: 'appointment_cancelled', title: 'Rendez-vous annulé', body: `Le rendez-vous du ${when} avec ${info.pname} a été annulé.` });
  } else if (status === 'confirme' && req.user.id !== info.pid) {
    await notify(info.pid, { ...base, type: 'appointment_confirmed', title: 'Rendez-vous confirmé', body: `Dr ${info.dname} · ${when}` });
  } else if (status === 'termine' && req.user.id !== info.pid) {
    await notify(info.pid, { ...base, type: 'appointment_done', title: 'Consultation terminée', body: `Avec Dr ${info.dname} · ${when}. Retrouvez votre dossier dans « Mon dossier ».` });
  }
  res.json({ id, status });
}));

module.exports = router;
