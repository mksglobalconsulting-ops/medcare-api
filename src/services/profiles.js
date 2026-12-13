const db = require('../db');

/** Profil métier (ligne doctors ou patients) lié à un compte. */
async function profileOf(user) {
  if (user.role === 'doctor') return db.one('SELECT * FROM doctors WHERE user_id = $1', [user.id]);
  if (user.role === 'patient') return db.one('SELECT * FROM patients WHERE user_id = $1', [user.id]);
  return null;
}

/** Réponse publique d'un utilisateur (jamais le hash du mot de passe). */
async function publicUser(user) {
  const profile = await profileOf(user);
  const out = { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone };
  if (user.role === 'patient' && profile) Object.assign(out, { age: profile.age, gender: profile.gender, address: profile.address });
  if (user.role === 'doctor' && profile) Object.assign(out, { specialization: profile.specialization, verified: profile.verified, verification_status: profile.verification_status });
  return { user: out, profile };
}

/** Le médecin a-t-il (ou a-t-il eu) un rendez-vous actif avec ce patient ? Base de l'accès aux dossiers. */
async function doctorTreats(doctorId, patientId) {
  const r = await db.one("SELECT 1 AS ok FROM appointments WHERE doctor_id = $1 AND patient_id = $2 AND status <> 'annule' LIMIT 1", [doctorId, patientId]);
  return !!r;
}

module.exports = { profileOf, publicUser, doctorTreats };
