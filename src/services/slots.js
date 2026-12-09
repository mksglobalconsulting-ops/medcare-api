const db = require('../db');
const { config } = require('../config');

const pad = (n) => String(n).padStart(2, '0');

/** "Maintenant" dans le fuseau des utilisateurs (décalage fixe en minutes, ex. Cameroun = +60). */
function localNow() {
  return new Date(Date.now() + config.tzOffsetMin * 60000);
}
const fmtDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const fmtTime = (mins) => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;

/** Un créneau (date + heure locales) est-il dans le futur (avec 30 min de marge) ? */
function isFuture(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) > localNow().getTime() + 30 * 60000;
}

function isWorkingSlot(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7; // 1 = lundi … 7 = dimanche
  const [hh, mm] = time.split(':').map(Number);
  const mins = hh * 60 + mm;
  return config.workDays.includes(dow) && mins >= config.workStart * 60 && mins + config.slotMinutes <= config.workEnd * 60;
}

/** Créneaux libres d'un médecin sur les prochains jours. */
async function freeSlots(doctorId, limit = 6) {
  const now = localNow();
  const taken = await db.many(
    "SELECT appointment_date AS d, appointment_time AS t FROM appointments WHERE doctor_id = $1 AND status <> 'annule' AND appointment_date >= $2",
    [doctorId, fmtDate(now)]
  );
  const busy = new Set(taken.map((r) => `${r.d} ${r.t}`));
  const out = [];
  for (let i = 0; i < 8 && out.length < limit; i++) {
    const date = fmtDate(new Date(now.getTime() + i * 86400000));
    for (let mins = config.workStart * 60; mins + config.slotMinutes <= config.workEnd * 60; mins += config.slotMinutes) {
      const time = fmtTime(mins);
      if (isWorkingSlot(date, time) && isFuture(date, time) && !busy.has(`${date} ${time}`)) {
        out.push({ date, time });
        if (out.length >= limit) break;
      }
    }
  }
  return out;
}

/**
 * ATTRIBUTION DU MÉDECIN (faite par le code, pas par l'IA) :
 * médecins vérifiés de la spécialité, triés par charge du jour croissante puis par créneau le plus proche.
 * Repli : médecine générale, puis n'importe quel médecin vérifié.
 */
async function findAvailableDoctors({ specialty, limit = 3, slotsPerDoctor = 6 }) {
  const today = fmtDate(localNow());
  const fetchBy = (spec) =>
    db.many(
      `SELECT d.id, u.name, d.specialization, d.consultation_fee,
              (SELECT COUNT(*)::int FROM appointments a WHERE a.doctor_id = d.id AND a.appointment_date = $1 AND a.status <> 'annule') AS load_today
       FROM doctors d JOIN users u ON u.id = d.user_id
       WHERE d.verified = TRUE ${spec ? 'AND d.specialization = $2' : ''}`,
      spec ? [today, spec] : [today]
    );
  let docs = await fetchBy(specialty);
  if (docs.length === 0 && specialty !== 'Médecine générale') docs = await fetchBy('Médecine générale');
  if (docs.length === 0) docs = await fetchBy(null);

  const withSlots = [];
  for (const d of docs) {
    const slots = await freeSlots(d.id, slotsPerDoctor);
    if (slots.length) withSlots.push({ id: d.id, name: d.name, specialization: d.specialization, consultation_fee: d.consultation_fee, load_today: d.load_today, slots });
  }
  withSlots.sort((a, b) => a.load_today - b.load_today || `${a.slots[0].date} ${a.slots[0].time}`.localeCompare(`${b.slots[0].date} ${b.slots[0].time}`));
  return withSlots.slice(0, limit).map(({ load_today, ...rest }) => rest);
}

module.exports = { findAvailableDoctors, freeSlots, isFuture, isWorkingSlot, localNow, fmtDate };
