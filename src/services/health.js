const db = require('../db');

const FIELDS = ['blood', 'age', 'ageDate', 'disability', 'allergies', 'history', 'other'];

/** Ne garde que les champs attendus, en texte limité. */
const cleanHealth = (b = {}) => Object.fromEntries(FIELDS.map((f) => [f, String(b[f] ?? '').trim().slice(0, 2000)]));

async function saveHealth(userId, body) {
  const health = cleanHealth(body);
  await db.query('UPDATE patients SET health = $1 WHERE user_id = $2', [JSON.stringify(health), userId]);
  return health;
}

module.exports = { saveHealth };
