/**
 * NOTIFICATIONS INTERNES (cloche de l'application)
 * Règle d'or : une notification ne doit JAMAIS faire échouer l'action qui l'a déclenchée.
 * Toutes les fonctions avalent donc leurs erreurs (journalisées) et ne lèvent rien.
 */
const db = require('../db');

const MODE_LABEL = { video: 'appel vidéo', chat: 'chat' };
const modeLabel = (m) => MODE_LABEL[m] || 'consultation';
/** "2026-11-24", "09:30" → "24/11 à 09:30" */
const whenLabel = (date, time) => `${String(date).slice(8, 10)}/${String(date).slice(5, 7)} à ${time}`;

/**
 * Crée une notification. `dedupeKey` (facultatif) empêche les doublons pour un même utilisateur
 * (ex. un seul rappel par rendez-vous). Renvoie true si elle a été créée.
 */
async function notify(userId, { type, title, body = '', data = {}, appointmentId = null, dedupeKey = null }) {
  if (!userId) return false;
  try {
    const r = await db.query(
      `INSERT INTO notifications (user_id, type, title, body, data, appointment_id, dedupe_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
      [userId, type, String(title).slice(0, 120), String(body).slice(0, 300), JSON.stringify(data), appointmentId, dedupeKey]
    );
    return r.rows.length > 0;
  } catch (e) {
    console.error('[notify] échec :', e.message);
    return false;
  }
}

async function notifyAdmins(payload) {
  try {
    const admins = await db.many("SELECT id FROM users WHERE role = 'admin'");
    for (const a of admins) await notify(a.id, payload);
  } catch (e) {
    console.error('[notifyAdmins] échec :', e.message);
  }
}

const userOfPatient = async (patientId) => (await db.one('SELECT user_id FROM patients WHERE id = $1', [patientId]))?.user_id;
const userOfDoctor = async (doctorId) => (await db.one('SELECT user_id FROM doctors WHERE id = $1', [doctorId]))?.user_id;

module.exports = { notify, notifyAdmins, userOfPatient, userOfDoctor, modeLabel, whenLabel };
