const router = require('express').Router();
const db = require('../db');
const { auth, requireRole, wrap } = require('../middleware/auth');

// Patients / médecins : uniquement les médecins vérifiés. Admin : tous, avec l'état de vérification.
router.get('/', auth, wrap(async (req, res) => {
  const all = req.user.role === 'admin';
  res.json(await db.many(
    `SELECT d.id, u.name, u.phone, d.specialization, d.experience_years, d.consultation_fee, d.verified
            ${all ? ', d.license_number, u.email' : ''}
     FROM doctors d JOIN users u ON u.id = d.user_id
     ${all ? '' : 'WHERE d.verified = TRUE'}
     ORDER BY d.verified ASC, u.name`
  ));
}));

// Validation d'un médecin par un administrateur (après contrôle du numéro d'ordre)
router.put('/:id/verify', auth, requireRole('admin'), wrap(async (req, res) => {
  const verified = req.body?.verified !== false;
  const r = await db.one('UPDATE doctors SET verified = $1 WHERE id = $2 RETURNING id, verified', [verified, parseInt(req.params.id, 10) || 0]);
  if (!r) return res.status(404).json({ message: 'Médecin introuvable.' });
  res.json(r);
}));

module.exports = router;
