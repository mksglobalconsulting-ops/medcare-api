const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { config } = require('../config');
const { auth, signToken, wrap } = require('../middleware/auth');
const { saveHealth } = require('../services/health');
const { publicUser } = require('../services/profiles');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const int = (v, d = 0) => (Number.isFinite(parseInt(v, 10)) ? Math.max(0, parseInt(v, 10)) : d);
const clean = (v, max = 200) => (v == null ? null : String(v).trim().slice(0, max) || null);

router.post('/register', wrap(async (req, res) => {
  const b = req.body || {};
  const role = b.role;
  // SÉCURITÉ : on ne crée jamais d'administrateur depuis l'extérieur
  if (role !== 'patient' && role !== 'doctor') return res.status(403).json({ message: 'Ce type de compte ne peut pas être créé ici.' });

  const name = clean(b.name, 100);
  const email = clean(b.email, 150)?.toLowerCase();
  const password = String(b.password || '');
  if (!name || !email || !password) return res.status(400).json({ message: 'Merci de remplir les champs obligatoires.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ message: 'Adresse email invalide.' });
  if (password.length < 8) return res.status(400).json({ message: 'Le mot de passe doit contenir au moins 8 caractères.' });
  if (role === 'doctor' && (!clean(b.specialization) || !clean(b.licenseNumber))) {
    return res.status(400).json({ message: "La spécialité et le numéro d'ordre sont requis pour un médecin." });
  }
  if (await db.one('SELECT 1 AS x FROM users WHERE LOWER(email) = $1', [email])) {
    return res.status(409).json({ message: 'Un compte existe déjà avec cet email.' });
  }
  if (role === 'doctor' && (await db.one('SELECT 1 AS x FROM doctors WHERE UPPER(license_number) = $1', [clean(b.licenseNumber, 40).toUpperCase()]))) {
    return res.status(409).json({ message: "Ce numéro d'ordre est déjà enregistré. Contactez l'administration si c'est une erreur." });
  }

  const hash = await bcrypt.hash(password, 10);
  const user = await db.one(
    'INSERT INTO users (name, email, password_hash, role, phone) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, email, role, phone',
    [name, email, hash, role, clean(b.phone, 30)]
  );
  try {
    if (role === 'doctor') {
      await db.query(
        'INSERT INTO doctors (user_id, specialization, license_number, experience_years, consultation_fee, verified, verification_status) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [user.id, clean(b.specialization, 80), clean(b.licenseNumber, 40), int(b.experienceYears), int(b.consultationFee), config.autoVerifyDoctors, config.autoVerifyDoctors ? 'approved' : 'incomplete']
      );
    } else {
      await db.query('INSERT INTO patients (user_id, age, gender, address) VALUES ($1,$2,$3,$4)', [user.id, b.age ? int(b.age) : null, clean(b.gender, 20), clean(b.address, 200)]);
      await saveHealth(user.id, { ...b, ageDate: new Date().toISOString() });
    }
  } catch (e) {
    await db.query('DELETE FROM users WHERE id = $1', [user.id]);
    throw e;
  }
  const { user: out } = await publicUser(user);
  res.status(201).json({ token: signToken(user), user: out });
}));

router.post('/login', wrap(async (req, res) => {
  const email = clean(req.body?.email, 150)?.toLowerCase();
  const password = String(req.body?.password || '');
  const row = email ? await db.one('SELECT * FROM users WHERE LOWER(email) = $1', [email]) : null;
  // Même message dans tous les cas : on ne révèle pas si l'email existe
  if (!row || !(await bcrypt.compare(password, row.password_hash))) return res.status(401).json({ message: 'Email ou mot de passe incorrect.' });
  const { user } = await publicUser(row);
  res.json({ token: signToken(row), user });
}));

router.get('/me', auth, wrap(async (req, res) => {
  const { user, profile } = await publicUser(req.user);
  res.json({ user, profile });
}));

module.exports = router;
