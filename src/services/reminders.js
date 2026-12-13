/**
 * RAPPELS : une notification au patient ET au médecin dans l'heure qui précède un rendez-vous confirmé.
 * Un seul rappel par personne et par rendez-vous (clé de dédoublonnage).
 * Limite : le serveur doit être éveillé. Sur l'offre gratuite de Render (mise en veille après ~15 min),
 * un rappel peut arriver en retard ; avec une instance payante il est ponctuel.
 */
const db = require('../db');
const { config } = require('../config');
const { fmtDate } = require('./slots');
const { notify, modeLabel } = require('./notify');

async function sendReminders(now = new Date(), windowMin = 60) {
  const local = new Date(now.getTime() + config.tzOffsetMin * 60000);
  const dates = [fmtDate(local), fmtDate(new Date(local.getTime() + 86400000))];
  const rows = await db.many(
    `SELECT a.id, a.appointment_date AS d, a.appointment_time AS t, a.mode,
            pu.id AS patient_user, pu.name AS patient_name, du.id AS doctor_user, du.name AS doctor_name
     FROM appointments a
     JOIN patients p ON p.id = a.patient_id JOIN users pu ON pu.id = p.user_id
     JOIN doctors d ON d.id = a.doctor_id JOIN users du ON du.id = d.user_id
     WHERE a.status = 'confirme' AND a.appointment_date IN ($1, $2)`,
    dates
  );
  let created = 0;
  for (const r of rows) {
    const [y, m, d] = r.d.split('-').map(Number);
    const [hh, mm] = r.t.split(':').map(Number);
    const diff = (Date.UTC(y, m - 1, d, hh, mm) - local.getTime()) / 60000;
    if (diff <= 0 || diff > windowMin) continue;
    const dedupeKey = `reminder:${r.id}`;
    const mins = Math.max(1, Math.round(diff));
    const common = { type: 'reminder', appointmentId: r.id, dedupeKey, data: { screen: 'AppointmentsTab', appointmentId: r.id } };
    if (await notify(r.patient_user, { ...common, title: 'Rappel de consultation', body: `Dans ${mins} min avec Dr ${r.doctor_name} (${modeLabel(r.mode)}).` })) created++;
    if (await notify(r.doctor_user, { ...common, title: 'Rappel de consultation', body: `Dans ${mins} min avec ${r.patient_name} (${modeLabel(r.mode)}).` })) created++;
  }
  return created;
}

/** Lance la vérification toutes les minutes (sans empêcher l'arrêt du processus). */
function startReminderJob() {
  const timer = setInterval(() => sendReminders().catch((e) => console.error('[rappels]', e.message)), 60000);
  timer.unref();
  return timer;
}

module.exports = { sendReminders, startReminderJob };
