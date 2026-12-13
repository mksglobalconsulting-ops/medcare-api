const router = require('express').Router();
const jwt = require('jsonwebtoken');
const db = require('../db');
const { config } = require('../config');
const { auth, requireRole, wrap } = require('../middleware/auth');
const { profileOf } = require('../services/profiles');
const { notify, notifyAdmins, userOfDoctor } = require('../services/notify');
const { DOC_TYPES, REQUIRED, MAX_DOCS, MAX_OTHER, decodeUpload, userError } = require('../services/files');

const EDITABLE = ['incomplete', 'rejected']; // le médecin ne peut modifier son dossier que dans ces états
const DOC_COLS = 'id, doc_type, original_name, mime_type, size_bytes, created_at'; // jamais la colonne « content » dans les listes

// ---------------------------------------------------------------- Annuaire
// Patients / médecins : uniquement les médecins validés. Admin : tous, avec l'état du dossier.
router.get('/', auth, wrap(async (req, res) => {
  const all = req.user.role === 'admin';
  res.json(await db.many(
    `SELECT d.id, u.name, u.phone, d.specialization, d.experience_years, d.consultation_fee, d.verified
            ${all ? `, d.license_number, u.email, d.verification_status, d.submitted_at,
                     (SELECT COUNT(*)::int FROM doctor_documents x WHERE x.doctor_id = d.id) AS docs_count` : ''}
     FROM doctors d JOIN users u ON u.id = d.user_id
     ${all ? '' : 'WHERE d.verified = TRUE'}
     ORDER BY ${all ? "(d.verification_status = 'pending') DESC, d.verified ASC," : ''} u.name`
  ));
}));

// ---------------------------------------------------------------- Espace du médecin
async function myDoctor(req) {
  const d = await profileOf(req.user);
  if (!d) throw userError(403, 'Réservé aux médecins.');
  return d;
}
const statusPayload = async (d) => ({
  status: d.verification_status,
  note: d.verification_note,
  submitted_at: d.submitted_at,
  required: REQUIRED,
  types: DOC_TYPES,
  documents: await db.many(`SELECT ${DOC_COLS} FROM doctor_documents WHERE doctor_id = $1 ORDER BY id`, [d.id]),
});

router.get('/me/verification', auth, requireRole('doctor'), wrap(async (req, res) => {
  res.json(await statusPayload(await myDoctor(req)));
}));

router.post('/me/documents', auth, requireRole('doctor'), wrap(async (req, res) => {
  const d = await myDoctor(req);
  if (!EDITABLE.includes(d.verification_status)) throw userError(409, "Votre dossier est en cours d'examen ou déjà traité : modification impossible.");
  const docType = req.body?.docType;
  if (!DOC_TYPES[docType]) throw userError(400, 'Type de document inconnu.');
  const file = decodeUpload({ fileName: req.body?.fileName, dataBase64: req.body?.dataBase64 });

  const existing = await db.many('SELECT id, doc_type FROM doctor_documents WHERE doctor_id = $1', [d.id]);
  if (docType !== 'other') {
    for (const old of existing.filter((e) => e.doc_type === docType)) await db.query('DELETE FROM doctor_documents WHERE id = $1', [old.id]); // un seul document par type : le nouveau remplace l'ancien
  } else if (existing.filter((e) => e.doc_type === 'other').length >= MAX_OTHER) {
    throw userError(400, `${MAX_OTHER} documents « autres » au maximum.`);
  }
  if (existing.filter((e) => docType === 'other' || e.doc_type !== docType).length >= MAX_DOCS) throw userError(400, `${MAX_DOCS} documents au maximum.`);

  const row = await db.one(
    `INSERT INTO doctor_documents (doctor_id, doc_type, original_name, mime_type, size_bytes, content) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${DOC_COLS}`,
    [d.id, docType, file.name, file.mime, file.buf.length, file.buf]
  );
  res.status(201).json(row);
}));

router.delete('/me/documents/:id', auth, requireRole('doctor'), wrap(async (req, res) => {
  const d = await myDoctor(req);
  if (!EDITABLE.includes(d.verification_status)) throw userError(409, 'Dossier verrouillé : suppression impossible.');
  const r = await db.one('DELETE FROM doctor_documents WHERE id = $1 AND doctor_id = $2 RETURNING id', [parseInt(req.params.id, 10) || 0, d.id]);
  if (!r) throw userError(404, 'Document introuvable.');
  res.json({ id: r.id });
}));

router.post('/me/submit', auth, requireRole('doctor'), wrap(async (req, res) => {
  const d = await myDoctor(req);
  if (!EDITABLE.includes(d.verification_status)) throw userError(409, 'Dossier déjà envoyé ou traité.');
  if (req.body?.consent !== true) throw userError(400, "Vous devez autoriser Medcare à conserver vos documents pour vérifier votre identité et votre inscription à l'Ordre.");
  const have = new Set((await db.many('SELECT doc_type FROM doctor_documents WHERE doctor_id = $1', [d.id])).map((r) => r.doc_type));
  const missing = REQUIRED.filter((t) => !have.has(t));
  if (missing.length) throw userError(400, `Documents manquants : ${missing.map((t) => DOC_TYPES[t]).join(' ; ')}.`);

  await db.query(
    "UPDATE doctors SET verification_status = 'pending', verification_note = NULL, submitted_at = NOW(), documents_consent_at = NOW() WHERE id = $1",
    [d.id]
  );
  await notifyAdmins({ type: 'doctor_pending', title: 'Dossier médecin à examiner', body: `${req.user.name} · ${d.specialization} · n° ${d.license_number || '—'}`, data: { screen: 'Doctors', doctorId: d.id } });
  res.json({ status: 'pending' });
}));

// ---------------------------------------------------------------- Examen par l'administrateur
router.get('/:id/verification', auth, requireRole('admin'), wrap(async (req, res) => {
  const d = await db.one(
    `SELECT d.*, u.name, u.email, u.phone FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = $1`, [parseInt(req.params.id, 10) || 0]);
  if (!d) throw userError(404, 'Médecin introuvable.');
  res.json({
    doctor: { id: d.id, name: d.name, email: d.email, phone: d.phone, specialization: d.specialization, license_number: d.license_number, experience_years: d.experience_years, consultation_fee: d.consultation_fee },
    ...(await statusPayload(d)),
  });
}));

router.put('/:id/review', auth, requireRole('admin'), wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const decision = req.body?.decision;
  const note = req.body?.note ? String(req.body.note).trim().slice(0, 500) : null;
  const d = await db.one('SELECT * FROM doctors WHERE id = $1', [id]);
  if (!d) throw userError(404, 'Médecin introuvable.');
  const to = await userOfDoctor(id);

  if (decision === 'approve') {
    if (!['pending', 'suspended'].includes(d.verification_status)) throw userError(409, "Seul un dossier « en attente d'examen » (ou suspendu) peut être approuvé.");
    const have = new Set((await db.many('SELECT doc_type FROM doctor_documents WHERE doctor_id = $1', [id])).map((r) => r.doc_type));
    if (REQUIRED.some((t) => !have.has(t))) throw userError(409, 'Dossier incomplet : documents obligatoires manquants.');
    await db.query("UPDATE doctors SET verified = TRUE, verification_status = 'approved', verification_note = NULL, reviewed_at = NOW(), reviewed_by = $2 WHERE id = $1", [id, req.user.id]);
    await notify(to, { type: 'doctor_verified', title: 'Profil validé', body: 'Vos documents ont été vérifiés. Les patients peuvent désormais vous consulter.', data: { screen: 'Dashboard' } });
    return res.json({ status: 'approved' });
  }
  if (decision === 'reject') {
    if (d.verification_status !== 'pending') throw userError(409, "Seul un dossier « en attente d'examen » peut être refusé.");
    if (!note) throw userError(400, 'Indiquez le motif du refus : le médecin pourra corriger son dossier.');
    await db.query("UPDATE doctors SET verified = FALSE, verification_status = 'rejected', verification_note = $2, reviewed_at = NOW(), reviewed_by = $3 WHERE id = $1", [id, note, req.user.id]);
    await notify(to, { type: 'doctor_rejected', title: 'Dossier à corriger', body: `Motif : ${note}`, data: { screen: 'Dashboard' } });
    return res.json({ status: 'rejected' });
  }
  if (decision === 'suspend') {
    if (d.verification_status !== 'approved') throw userError(409, 'Seul un médecin validé peut être suspendu.');
    if (!note) throw userError(400, 'Indiquez le motif de la suspension.');
    await db.query("UPDATE doctors SET verified = FALSE, verification_status = 'suspended', verification_note = $2, reviewed_at = NOW(), reviewed_by = $3 WHERE id = $1", [id, note, req.user.id]);
    await notify(to, { type: 'doctor_unverified', title: 'Validation retirée', body: `Votre profil n'apparaît plus dans les orientations. Motif : ${note}`, data: { screen: 'Dashboard' } });
    return res.json({ status: 'suspended' });
  }
  throw userError(400, 'Décision invalide (approve, reject ou suspend).');
}));

// ---------------------------------------------------------------- Consultation d'un document
// Lien temporaire (5 min) lié à UN document et à l'utilisateur qui le demande : il permet d'ouvrir le fichier
// dans le navigateur ou le lecteur PDF du téléphone, sans exposer le jeton de connexion.
router.get('/documents/:docId/link', auth, wrap(async (req, res) => {
  const docId = parseInt(req.params.docId, 10) || 0;
  const doc = await db.one('SELECT id, doctor_id FROM doctor_documents WHERE id = $1', [docId]);
  if (!doc) throw userError(404, 'Document introuvable.');
  if (req.user.role !== 'admin') {
    const me = req.user.role === 'doctor' ? await profileOf(req.user) : null;
    if (!me || me.id !== doc.doctor_id) throw userError(403, 'Accès refusé.');
  }
  const token = jwt.sign({ purpose: 'doc', doc: docId, uid: req.user.id }, config.jwtSecret, { expiresIn: '5m' });
  res.json({ path: `/doctors/documents/${docId}/file?t=${token}`, expires_in: 300 });
}));

router.get('/documents/:docId/file', wrap(async (req, res) => {
  let p;
  try { p = jwt.verify(String(req.query.t || ''), config.jwtSecret); } catch { throw userError(401, 'Lien expiré. Rouvrez le document depuis l’application.'); }
  const docId = parseInt(req.params.docId, 10) || 0;
  if (p.purpose !== 'doc' || p.doc !== docId) throw userError(403, 'Lien invalide.');
  const doc = await db.one('SELECT original_name, mime_type, content FROM doctor_documents WHERE id = $1', [docId]);
  if (!doc) throw userError(404, 'Document introuvable.');
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.original_name)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(doc.content));
}));

module.exports = router;
