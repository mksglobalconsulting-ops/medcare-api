const router = require('express').Router();
const db = require('../db');
const { auth, requireRole, wrap } = require('../middleware/auth');
const { profileOf, doctorTreats } = require('../services/profiles');
const { notify, userOfPatient } = require('../services/notify');

const SELECT = `SELECT i.id, i.consultation_fee, i.medication_cost, i.lab_test_cost, i.discount, i.total_amount, i.status, i.created_at, u.name AS patient_name
                FROM invoices i JOIN patients p ON p.id = i.patient_id JOIN users u ON u.id = p.user_id`;
const amount = (v) => Math.min(Math.max(parseInt(v, 10) || 0, 0), 100000000);

router.get('/', auth, requireRole('admin'), wrap(async (_req, res) => {
  res.json(await db.many(`${SELECT} ORDER BY i.created_at DESC, i.id DESC`));
}));

router.get('/patient/:pid', auth, wrap(async (req, res) => {
  const pid = parseInt(req.params.pid, 10) || 0;
  if (req.user.role !== 'admin') {
    const profile = await profileOf(req.user);
    const ok = profile && (req.user.role === 'patient' ? profile.id === pid : req.user.role === 'doctor' && (await doctorTreats(profile.id, pid)));
    if (!ok) return res.status(403).json({ message: 'Accès refusé.' });
  }
  res.json(await db.many(`${SELECT} WHERE i.patient_id = $1 ORDER BY i.created_at DESC, i.id DESC`, [pid]));
}));

router.post('/', auth, requireRole('admin', 'doctor'), wrap(async (req, res) => {
  const pid = parseInt(req.body?.patientId, 10) || 0;
  if (!(await db.one('SELECT 1 AS x FROM patients WHERE id = $1', [pid]))) return res.status(404).json({ message: 'Patient introuvable.' });
  if (req.user.role === 'doctor') {
    const doc = await profileOf(req.user);
    if (!(await doctorTreats(doc.id, pid))) return res.status(403).json({ message: "Vous n'avez pas de rendez-vous avec ce patient." });
  }
  const fee = amount(req.body.consultationFee), med = amount(req.body.medicationCost), lab = amount(req.body.labTestCost), disc = amount(req.body.discount);
  const total = Math.max(fee + med + lab - disc, 0); // calculé par le serveur, jamais fourni par l'app
  const row = await db.one(
    'INSERT INTO invoices (patient_id, consultation_fee, medication_cost, lab_test_cost, discount, total_amount) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, total_amount',
    [pid, fee, med, lab, disc, total]
  );
  await notify(await userOfPatient(pid), { type: 'invoice_new', title: 'Nouvelle facture', body: `Montant à régler : ${total} FCFA.`, data: { screen: 'Invoices' } });
  res.status(201).json(row);
}));

router.put('/:id/status', auth, requireRole('admin'), wrap(async (req, res) => {
  const status = req.body?.status;
  if (!['impayee', 'payee', 'annulee'].includes(status)) return res.status(400).json({ message: 'Statut invalide.' });
  const r = await db.one('UPDATE invoices SET status = $1 WHERE id = $2 RETURNING id, status, patient_id', [status, parseInt(req.params.id, 10) || 0]);
  if (!r) return res.status(404).json({ message: 'Facture introuvable.' });
  if (status === 'payee') await notify(await userOfPatient(r.patient_id), { type: 'invoice_paid', title: 'Paiement enregistré', body: `Facture n°${r.id} réglée. Merci.`, data: { screen: 'Invoices' } });
  res.json({ id: r.id, status: r.status });
}));

module.exports = router;
